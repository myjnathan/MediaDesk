/** A project is an Electron profile with its own Studio, host, sessions and storage. */
import { ProjectSeed, type FirstDraft } from './studio-channel.ts'
import { SeedReceipt } from './studio-seed-recovery.ts'
import { randomUUID } from 'node:crypto'
import { lstat } from 'node:fs/promises'
import { basename, dirname, join, resolve } from 'node:path'
import { lstatSync, mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs'

/** Probe before the profile manager creates anything. Unknown state must use normal renderer initialization. */
export async function absentStudioProfile(profile: string): Promise<boolean> {
  try { await lstat(profile); return false }
  catch (error) { return !!error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT' }
}

const container = 'MediaDesk Projects'
const validId = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/
function validName(value: unknown) {
  if (typeof value !== 'string') throw Error('请填写项目名称。')
  const name = value.normalize('NFC').trim()
  if (!name || name.length > 32 || /[/\\:\u0000-\u001f\u202a-\u202e\u2066-\u2069]/u.test(name) || name.startsWith('.')) {
    throw Error('请输入 1 至 32 个字符，避开路径符号。')
  }
  return name
}
function directory(path: string) {
  const st = lstatSync(path)
  if (!st.isDirectory() || st.isSymbolicLink()) throw Error('无法确认项目文件夹。')
  return path
}
/**
 * Resolve the default profile and child profiles solely from the application's own userData.
 * @param userData - Electron-assigned local profile.
 * @returns Validated registry operations. Absolute paths stay in the main process.
 */
export function projects(userData: string) {
  const path = resolve(userData)
  const nested = basename(dirname(path)) === container && validId.test(basename(path))
  const current = nested ? basename(path) : 'default'
  const main = nested ? dirname(dirname(path)) : path
  const parent = join(main, container)
  const prepare = () => {
    directory(main)
    mkdirSync(parent, { mode: 0o700, recursive: true })
    return directory(parent)
  }
  function get(id: unknown) {
    if (id === 'default') return { id: 'default', name: '我的工作室', home: main }
    if (typeof id !== 'string' || !validId.test(id)) throw Error('找不到指定项目。')
    const home = directory(join(prepare(), id))
    const file = join(home, 'project-name.txt')
    const info = lstatSync(file)
    if (!info.isFile() || info.size > 256 || info.nlink !== 1) throw Error('无法读取项目名称。')
    return { id, home, name: validName(readFileSync(file, 'utf8')) }
  }
  function list() {
    const entries = [get('default')]
    for (const id of readdirSync(prepare())) {
      if (!validId.test(id)) continue
      try { entries.push(get(id)) } catch { /* Leave unreadable projects untouched. */ }
    }
    return entries
  }
  function check(input: unknown, except?: string) {
    const name = validName(input)
    if (list().some(row => row.id !== except && row.name.toLowerCase() === name.toLowerCase())) throw Error('已有同名项目，请换个名字。')
    return name
  }
  function create(input: unknown, draft?: FirstDraft) {
    const name = check(input)
    const id = randomUUID()
    const home = join(parent, id)
    mkdirSync(home, { mode: 0o700 })
    mkdirSync(join(home, 'Studio','Exports'), { recursive: true, mode: 0o700 })
    // Publish the name last so the picker never sees a draft project without its receipt.
    if (draft) new SeedReceipt({ home, id }).start(draft)
    writeFileSync(join(home, 'project-name.txt'), name, { flag: 'wx', mode: 0o600 })
    return get(id)
  }
  function rename(id: unknown, input: unknown) {
    const project = get(id)
    if (project.id === 'default') throw Error('默认工作室不能改名。')
    const name = check(input, project.id)
    const temp = join(project.home, randomUUID() + '.tmp')
    writeFileSync(temp, name, { flag: 'wx', mode: 0o600 })
    renameSync(temp, join(project.home, 'project-name.txt'))
    return get(id)
  }
  // Nested standalone profiles always start in their own project.
  const last = join(main, 'studio-last-project')
  const recent = join(main, 'studio-recent-project')
  function restore(file = last) {
    if (nested) return current
    try {
      directory(main)
      const info = lstatSync(file)
      if (!info.isFile() || info.nlink !== 1 || info.size > 36) return current
      return get(readFileSync(file, 'utf8')).id
    } catch {
      // Missing, invalid and removed projects leave the default profile usable.
      return current
    }
  }
  function previous() {
    if (nested) return
    const id = restore(recent)
    if (id !== current) return id
  }
  // The default Host always runs. Limit background startup to two established child profiles,
  // including the one being restored. Never initialize an unopened project's Host on speculation.
  function warmProjects(lastId = restore()): string[] {
    const first = previous()
    if (!first || nested) return []
    const warm = []
    if (first !== lastId) warm.push(first)
    if (lastId !== current && warm.length) return warm
    let alternate: { id: string; time: number } | undefined
    try {
      for (const { id, home } of list()) {
        if (id === current || id === first || id === lastId) continue
        try {
          const harness = directory(join(home, 'harness'))
          const profiles = directory(join(harness, 'profiles'))
          directory(join(profiles, 'desktop'))
          const local = directory(join(home, 'Local Storage'))
          const time = lstatSync(local).mtimeMs
          if (!alternate || time > alternate.time) alternate = { id, time }
        } catch { /* No usable prior renderer and Host for this profile. */ }
      }
    } catch { return warm }
    if (alternate) warm.push(alternate.id)
    return warm
  }
  function save(file: string, id: string) {
    const temp = join(main, randomUUID() + '.tmp')
    writeFileSync(temp, id, { flag: 'wx', mode: 0o600 })
    renameSync(temp, file)
  }
  function remember(id: string) {
    if (nested) return
    directory(main)
    const project = get(id)
    save(last, project.id)
    if (project.id !== current) save(recent, project.id)
  }
  function resume(id: string) {
    if (id === 'default') return
    return ProjectSeed.resume(new SeedReceipt(get(id)))
  }
  return { current, get, list, create, resume, rename, restore: () => restore(), previous, warmProjects, remember }
}
