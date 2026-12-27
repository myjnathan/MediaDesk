/** Read only the installed Douyin H5 CLI. No user paths, arguments or inherited credentials. */
import { execFile } from 'node:child_process'
import { constants } from 'node:fs'
import { lstat, open } from 'node:fs/promises'
import { homedir } from 'node:os'
import { isAbsolute, join } from 'node:path'

type Issue = 'missing' | 'blocked' | 'incompatible' | 'unavailable' | 'signed-out' | 'denied'
type Summary = { title: string; status: string }
/** Only display fields go to the originating renderer. The CLI retains all authentication data. */
export type StationResult =
  | { kind: 'station'; state: Issue }
  | { kind: 'station'; state: 'ready'; version: string }
  | { kind: 'station'; state: 'works'; version: string; tasks: Summary[] }

const commands = {
  version: ['version', '--json'],
  access: ['auth', 'status', '--require-access', '--json'],
  list: ['list', '--json'],
} as const
type Output = Record<string, unknown>
type Outcome = { data: Output } | { issue: Issue }
const object = (value: unknown): value is Output => !!value && typeof value === 'object' && !Array.isArray(value)

async function executable(home: string) {
  if (!isAbsolute(home) || !process.getuid) return
  const uid = process.getuid()
  const bin = join(home, '.local', 'bin')
  for (const directory of [join(home, '.local'), bin]) {
    const info = await lstat(directory)
    if (!info.isDirectory() || info.uid !== uid || info.mode & 0o022) return
  }
  const file = join(bin, 'douyin-interact-bridge-cli')
  const before = await lstat(file)
  if (!before.isFile()) return
  const handle = await open(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    const info = await handle.stat()
    if (!info.isFile() || info.ino !== before.ino || info.dev !== before.dev
      || info.uid !== uid || !(info.mode & 0o100) || info.mode & 0o6022) return
    // The official macOS and Linux releases are native binaries. Reject shell wrappers.
    const { buffer } = await handle.read(Buffer.alloc(4), 0, 4, 0)
    const magic = buffer.toString('hex')
    if (process.platform === 'darwin' && ['cffaedfe', 'cafebabe', 'cafebabf'].includes(magic)) return file
    if (process.platform === 'linux' && magic === '7f454c46') return file
    return undefined
  } finally { await handle.close() }
}

function decode(code: number, stdout: string): Outcome {
  if (code === 3) return { issue: 'blocked' }
  let value: unknown
  try { value = JSON.parse(stdout) }
  catch { return { issue: code === 4 ? 'signed-out' : 'unavailable' } }
  if (!object(value)) return { issue: 'unavailable' }
  if (value.status_code === '40380' || value.status_code === 40380) return { issue: 'denied' }
  if (code === 4 || value.logged_in === false) return { issue: 'signed-out' }
  if (value.access_granted === false) return { issue: 'denied' }
  if (code !== 0 || value.ok !== undefined && value.ok !== true
    || value.status_code !== undefined && value.status_code !== 0 && value.status_code !== '0') {
    return { issue: 'unavailable' }
  }
  return { data: value }
}

async function invoke(action: keyof typeof commands, signal: AbortSignal): Promise<Outcome> {
  const home = homedir()
  const file = await executable(home)
  if (!file) return { issue: 'blocked' }
  if (signal.aborted) return { issue: 'unavailable' }
  return new Promise((resolve) => {
    const child = execFile(file, commands[action], {
      cwd: '/', shell: false, signal, timeout: 8000, killSignal: 'SIGKILL', maxBuffer: 1024 * 1024,
      encoding: 'utf8', env: { HOME: home, LANG: 'en_US.UTF-8', PATH: '/usr/bin:/bin' },
    }, (error, stdout) => {
      if (signal.aborted || error && (error.killed || typeof error.code !== 'number')) {
        resolve({ issue: 'unavailable' })
        return
      }
      resolve(decode(Number(error?.code ?? 0), stdout))
    })
    child.stdin?.end()
  })
}

function label(value: unknown, limit: number): string {
  if (typeof value !== 'string' || /https?:\/\/|bearer\s|token\s*[=:]/iu.test(value)) return ''
  return Array.from(value.replace(/[\p{Cc}\p{Cf}]/gu, ' ').trim()).slice(0, limit).join('')
}

function summary(task: Output): Summary {
  const title = label(task.title, 90) || label(task.name, 90) || '未命名'
  const progress = label(task.process_status_text ?? task.status_text ?? task.status, 24)
  const submission = label(task.submit_status_text ?? task.publish_status_text, 24)
  return { title, status: [progress, submission].filter(Boolean).join(' · ') || '状态请到小站核对' }
}

/**
 * Recheck the official release and current access before each separate user request.
 * @param action - Checking access never fetches the list.
 * @param signal - Closing or hiding the owner stops remaining reads.
 * @returns An ephemeral, bounded response without CLI logs, account IDs or authorization URLs.
 */
export async function queryStation(action: 'station-check' | 'station-list', signal: AbortSignal): Promise<StationResult> {
  const fail = (state: Issue): StationResult => ({ kind: 'station', state })
  try {
    const release = await invoke('version', signal)
    if ('issue' in release) return fail(release.issue)
    const { ok, channel, version } = release.data
    if (ok !== true || channel !== 'release' || typeof version !== 'string' || !/^v?\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(version)) {
      return fail('incompatible')
    }
    const access = await invoke('access', signal)
    if ('issue' in access) return fail(access.issue)
    if (access.data.logged_in !== true || access.data.access_granted !== true) return fail('unavailable')
    if (action === 'station-check') return { kind: 'station', state: 'ready', version }
    const list = await invoke('list', signal)
    if ('issue' in list) return fail(list.issue)
    const tasks: unknown = list.data.tasks
    if (list.data.ok !== true || !Array.isArray(tasks) || !tasks.every(object)) return fail('unavailable')
    return { kind: 'station', state: 'works', version, tasks: tasks.slice(0, 10).map(summary) }
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error) {
      if (error.code === 'ENOENT') return fail('missing')
      if (error.code === 'EACCES' || error.code === 'EPERM') return fail('blocked')
    }
    return fail('unavailable')
  }
}
