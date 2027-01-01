/** Resolve desktop-only file references through the active Host filesystem and Session. */
import { createHash } from 'node:crypto'
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-api-workspace-files'
import type { FsTarget } from '@deepseek-ai/dsh-fs'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import { isAbsoluteWorkspacePath, parseFileAddress, resolveWorkspacePath } from '@deepseek-ai/dsh-util-workspace-path'

/** Private Host-to-main answer; never exposed to renderer JavaScript. */
export interface LocalDragResource {
  readonly path: string
  readonly sha256: string
  readonly size: number
}

/** Whether an address path is a plain slash-joined path of named entries for the explicit preview compatibility case. */
function isSafeRelativeSessionPath(path: string): boolean {
  return path.length > 0 && path.length <= 4096
    && !path.includes('\\') && !path.includes(':') && !path.includes('\0')
    && path.split('/').every(segment => segment.length > 0 && segment !== '.' && segment !== '..')
}

/**
 * Authorize an unmodified local file through the composed filesystem's actual read operations.
 * Absolute Session paths keep the ordinary local-host check; a relative Session path resolves only
 * inside the Session's unique local root and only when its canonical target stays in that root.
 * @param ctx - booted Desktop Host.
 * @param address - Session-scoped resource reference.
 * @param cancellation - caller cancellation, combined with the read deadline.
 * @returns verified Host-local path and content identity, or null for nonlocal resources.
 */
export async function localDragResource(ctx: Context, address: string, cancellation?: AbortSignal): Promise<LocalDragResource | null> {
  const resource = parseFileAddress(address)
  if (resource?.scope !== 'session') throw new Error('File drag requires a Session resource')
  if (resource.hostId !== undefined) return null
  const fs = ctx.get('fs')
  const workspaceFiles = ctx.get('workspaceFiles')
  if (fs === undefined || workspaceFiles === undefined) throw new Error('File access unavailable')
  const signal = cancellation === undefined ? AbortSignal.timeout(10_000) : AbortSignal.any([cancellation, AbortSignal.timeout(10_000)])
  signal.throwIfAborted()
  const scope = await workspaceFiles.scopeOf(resource.sessionId as SessionId, signal)
  if (scope === undefined) throw new Error('File drag Session unavailable')
  let requested = resource.path
  let rootTarget: FsTarget | undefined
  if (!isAbsoluteWorkspacePath(resource.path)) {
    const root = scope.roots.length === 1 ? scope.roots[0] : undefined
    if (root?.host.kind !== 'local' || !isAbsoluteWorkspacePath(root.rootDir) || !isSafeRelativeSessionPath(resource.path)) return null
    requested = resolveWorkspacePath(root.rootDir, resource.path)
    rootTarget = await fs.resolve(root.rootDir, { signal })
  } else if (!scope.roots.some(root => root.host.kind === 'local')) return null
  const entry = await fs.lstat(requested, undefined, signal)
  if (entry?.type !== 'file') return null
  const target = await fs.resolve(requested, { signal })
  if (rootTarget !== undefined && !fs.contains(rootTarget, target)) return null
  const path = fs.processPath(target)
  const mapped = fs.processPathFromHostPath(path)
  if (mapped === undefined) return null
  const roundTrip = await fs.resolve(mapped, { signal })
  if (roundTrip.targetKey !== target.targetKey) return null
  const info = await fs.stat(target, signal)
  if (info?.type !== 'file' || info.size === undefined) return null
  const hash = createHash('sha256')
  let size = 0
  while (size < info.size) {
    signal.throwIfAborted()
    const data = await fs.readByteRange(target, { offset: size, length: Math.min(64 * 1024, info.size - size) }, signal)
    if (data.length === 0) return null
    hash.update(data)
    size += data.length
  }
  // Even empty files require a read authorization check.
  if (size === 0) await fs.readByteRange(target, { offset: 0, length: 1 }, signal)
  const after = await fs.stat(target, signal)
  signal.throwIfAborted()
  if (after?.version !== info.version || after.size !== size) return null
  return { path, size, sha256: hash.digest('hex') }
}
