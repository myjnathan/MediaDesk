import { constants } from 'node:fs'
import { lstat, open } from 'node:fs/promises'
import { basename, isAbsolute } from 'node:path'

type Vault = {
  seal: (plain: string) => string
  open: (ticket: string) => string
}

const ERROR = '原件已变化或授权不可用，请重新关联。'
const SCOPE_MAX = 4096
const TICKET_MAX = 32768
const MEDIA = new Set(['mp4', 'mov', 'm4v', 'webm', 'wav', 'mp3', 'm4a', 'aac', 'flac', 'mkv', 'jpg', 'jpeg', 'png', 'webp', 'gif', 'heic', 'heif', 'avif'])

function fail(): never {
  throw new Error(ERROR)
}

const isNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)

const isMediaPath = (path: string): boolean => {
  if (!isAbsolute(path)) return false
  const name = basename(path)
  const dot = name.lastIndexOf('.')
  return dot > 0 && MEDIA.has(name.slice(dot + 1).toLowerCase())
}

export async function issueGrant(vault: Vault, project: string,
  scope: string, file: { path: string; size: number; modified: number }): Promise<string> {
  try {
    if (typeof project !== 'string' || typeof scope !== 'string' || scope.length > SCOPE_MAX) fail()
    const { path, size, modified } = file
    if (typeof path !== 'string' || !isMediaPath(path)) fail()
    if (!Number.isSafeInteger(size) || size < 0 || !isNumber(modified)) fail()
    const stat = await readable(path)
    if (!stat.isFile() || stat.isSymbolicLink()) fail()
    if (stat.size !== size || Math.abs(stat.mtimeMs - modified) > 2) fail()
    return vault.seal(JSON.stringify([project, scope, path, size, modified, stat.dev, stat.ino, stat.mtimeMs, stat.ctimeMs]))
  } catch {
    throw new Error(ERROR)
  }
}

export async function openGrant(vault: Vault, project: string,
  scope: string, ticket: string): Promise<{ path: string; name: string; size: number; modified: number }> {
  try {
    if (typeof project !== 'string' || typeof scope !== 'string' || scope.length > SCOPE_MAX) fail()
    if (typeof ticket !== 'string' || ticket.length > TICKET_MAX) fail()
    const raw: unknown = JSON.parse(vault.open(ticket))
    if (!Array.isArray(raw) || raw.length !== 9) fail()
    const data: readonly unknown[] = raw
    const [p, s, path, size, modified, dev, ino, mtimeMs, ctimeMs] = data
    if (typeof p !== 'string' || typeof s !== 'string' || typeof path !== 'string') fail()
    if (p !== project || s !== scope || !isMediaPath(path)) fail()
    if (!isNumber(size) || !Number.isSafeInteger(size) || size < 0) fail()
    if (!isNumber(modified) || !isNumber(dev) || !isNumber(ino) || !isNumber(mtimeMs) || !isNumber(ctimeMs)) fail()
    const stat = await readable(path)
    if (!stat.isFile() || stat.isSymbolicLink()) fail()
    if (stat.dev !== dev || stat.ino !== ino || stat.size !== size) fail()
    if (stat.mtimeMs !== mtimeMs || stat.ctimeMs !== ctimeMs) fail()
    if (Math.abs(stat.mtimeMs - modified) > 2) fail()
    return { path, name: basename(path), size, modified }
  } catch {
    throw new Error(ERROR)
  }
}

async function readable(path: string) {
  const before = await lstat(path)
  if (!before.isFile()) fail()
  const flags = constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK
  const handle = await open(path, flags)
  try {
    const after = await handle.stat()
    if (after.dev !== before.dev || after.ino !== before.ino || after.ctimeMs !== before.ctimeMs) fail()
    const byte = Buffer.alloc(1)
    const { bytesRead } = await handle.read(byte, 0, 1, 0)
    if (bytesRead !== 1) fail()
  } finally {
    await handle.close()
  }
  return before
}
