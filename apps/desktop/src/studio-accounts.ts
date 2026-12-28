/** Local aliases and per-project choices only. Chromium retains ownership of website storage. */
import { randomUUID } from 'node:crypto'
import { lstatSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { projects } from './studio-projects.ts'

type Option = { id: string; name: string }
type Identity = Option & { owner?: string }
type Directory = { accounts: Identity[]; bindings: Record<string, string> }
export type CreatorPlatform = 'red' | 'douyin'
export type AccountList = { kind: 'accounts'; current: string; canShare: boolean; options: Option[] }
export type AccountAction =
  | { op: 'accounts'; platform: CreatorPlatform }
  | { op: 'account-bind'; platform: CreatorPlatform; expected: string; account: string }
  | { op: 'account-create' | 'account-share'; platform: CreatorPlatform; expected: string; name: string }

const builtins = [{ id: 'default', name: '默认账号' }, { id: 'project', name: '项目独立账号' }]
const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/
const safeName = (v: unknown): v is string => typeof v === 'string' && v.trim().length > 0 && v.length <= 32
  && !/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/u.test(v)

function insist(value: unknown): asserts value {
  if (!value) throw Error('无法确认账号配置，请重新打开账号中心核对。')
}

export function parseAccountAction(payload: unknown): AccountAction | undefined {
  if (!payload || typeof payload !== 'object') return
  const { op, platform, expected, account, name } = payload as Record<string, unknown>
  if (op !== 'account-share' && op !== 'accounts' && op !== 'account-bind' && op !== 'account-create') return
  insist(platform === 'red' || platform === 'douyin')
  if (op === 'accounts') return { op, platform }
  insist(typeof expected === 'string')
  if (op === 'account-bind') {
    insist(typeof account === 'string')
    return { op, platform, account, expected }
  }
  if (op === 'account-share') insist((payload as Record<string, unknown>).confirmed === true && Object.keys(payload).length === 5)
  if (!safeName(name)) throw Error('请输入 1 至 32 个字符的账号备注。')
  return { op, platform, expected, name: name.trim().normalize('NFC') }
}

function stat(path: string) {
  try { return lstatSync(path) }
  catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err
  }
}

function readDirectory(file: string): Directory {
  const info = stat(file)
  if (!info) return { accounts: [], bindings: {} }
  insist(info.isFile() && info.nlink === 1 && info.size <= 1024 * 1024)
  const data = JSON.parse(readFileSync(file, 'utf8')) as Directory
  insist(Array.isArray(data?.accounts) && data.bindings && typeof data.bindings === 'object' && !Array.isArray(data.bindings))
  const ids = new Set(builtins.map(o => o.id))
  const owners = new Set<string>()
  const accounts = data.accounts.map((item) => {
    insist(item && typeof item === 'object')
    const { id, name, owner } = item
    insist(typeof id === 'string' && uuid.test(id) && !ids.has(id) && safeName(name))
    ids.add(id)
    if (owner === undefined) return { id, name }
    insist(typeof owner === 'string' && uuid.test(owner) && !owners.has(owner))
    owners.add(owner)
    return { id, name, owner }
  })
  for (const [key, id] of Object.entries(data.bindings)) insist((key === 'default' || uuid.test(key)) && ids.has(id))
  return { accounts, bindings: data.bindings }
}

/** Synchronous read/modify/rename in the single desktop main process. No paths are accepted over IPC. */
export function creatorAccount(home: string, project: string, platform: CreatorPlatform, legacy: string) {
  const file = join(home, 'creator-accounts-' + platform + '.v1.json')
  const directory = readDirectory(file)
  const options = [...builtins, ...directory.accounts.map(({ id, name }) => ({ id, name }))]
  const shared = directory.accounts.find(o => o.owner === project)
  function exists(path: string) {
    const parent = stat(dirname(path))
    if (!parent) return false
    insist(parent.isDirectory())
    const dir = stat(path)
    if (!dir) return false
    insist(dir.isDirectory())
    return true
  }
  function sharedPath(owner: string) {
    const path = join(projects(home).get(owner).home, 'Partitions', 'mediadesk-creator-' + platform)
    insist(exists(path))
    return path
  }
  // Once an old partition is shared, its original project gets a fresh private partition on request.
  const named = project !== 'default'
  const previous = named && !shared && exists(legacy)
  const current = directory.bindings[project] ?? (previous ? 'project' : 'default')
  const list = (id: string): AccountList => ({ kind: 'accounts', options, current: id, canShare: previous && id === 'project' })
  function resolve() {
    const owner = directory.accounts.find(o => o.id === current)?.owner
    const prefix = 'persist:mediadesk-creator-' + platform
    if (owner) return { path: sharedPath(owner) }
    if (current === 'project' && named) {
      if (shared) return { partition: prefix + '-private-' + project }
      return { path: legacy }
    }
    return { partition: current === 'default' ? prefix : prefix + '-' + current }
  }
  function apply(request: AccountAction): AccountList {
    if (request.op === 'accounts') return list(current)
    insist((project === 'default' || uuid.test(project)) && request.expected === current)
    let id: string
    if (request.op === 'account-bind') {
      id = request.account
      insist(options.some(o => o.id === id))
      const owner = directory.accounts.find(o => o.id === id)?.owner
      if (owner) sharedPath(owner)
    } else {
      if (options.some(o => o.name.toLowerCase() === request.name.toLowerCase())) throw Error('已有同名账号，请换个备注。')
      id = randomUUID()
      const option: Identity = { id, name: request.name }
      if (request.op === 'account-share') {
        insist(previous && current === 'project' && sharedPath(project) === legacy)
        option.owner = project
      }
      directory.accounts.push(option)
      options.push({ id, name: option.name })
    }
    directory.bindings[project] = id
    const content = JSON.stringify(directory)
    insist(Buffer.byteLength(content) <= 1024 * 1024)
    const temp = join(home, randomUUID() + '.tmp')
    writeFileSync(temp, content, { flag: 'wx', mode: 0o600 })
    renameSync(temp, file)
    return list(id)
  }
  return { current, apply, resolve }
}
