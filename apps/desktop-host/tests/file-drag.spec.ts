import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Context } from '@deepseek-ai/cordis'
import { LocalFileSystem } from '@deepseek-ai/dsh-fs-local'
import SessionStore from '@deepseek-ai/dsh-session-store'
import { createLiveSession, MemorySessionDataService } from '@deepseek-ai/dsh-agent-loop-testkit'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import { sessionFileAddress } from '@deepseek-ai/dsh-util-workspace-path'
import { expect, it, onTestFinished, vi } from 'vitest'
import { localDragResource } from '../src/file-drag.ts'
import { brandString } from '@deepseek-ai/dsh-brand'

async function fixture() {
  const base = await mkdtemp(join(tmpdir(), 'dsh-host-drag-'))
  const root = join(base, 'workspace')
  const outside = join(base, 'outside')
  await mkdir(root, { recursive: true })
  await mkdir(outside, { recursive: true })
  const ctx = new Context()
  onTestFinished(async () => { await ctx.fiber.dispose(); await rm(base, { recursive: true, force: true }) })
  await ctx.plugin(LocalFileSystem, { cwd: root })
  await ctx.plugin(SessionStore)
  await ctx.plugin(MemorySessionDataService)
  const id = brandString<SessionId>('file-drag-test')
  await createLiveSession(ctx, { id, meta: { cwd: root, origin: 'subagent' } })
  // The workspace file service resolves a live Session's root; its own tests cover that resolution.
  ctx.provide('workspaceFiles', {
    scopeOf: (sessionId: SessionId) => {
      if (ctx.sessions.get(sessionId) === undefined) return Promise.resolve(undefined)
      return Promise.resolve({ sessionId, roots: [{ host: { kind: 'local' as const }, rootDir: root }] })
    },
  } as never)
  const path = join(root, '报告.pdf')
  const bytes = Buffer.from('%PDF-1.4\n原始内容\n%%EOF')
  await writeFile(path, bytes)
  return { ctx, root, outside, id, path, bytes, address: sessionFileAddress(id, path) }
}

it('authorizes local Session file reads and returns their original digest privately to main', async () => {
  const f = await fixture()
  expect(await localDragResource(f.ctx, f.address)).toEqual({
    path: await realpath(f.path), size: f.bytes.length, sha256: createHash('sha256').update(f.bytes).digest('hex'),
  })
})

it('resolves relative Alca preview addresses inside the unique local Session root', async () => {
  const f = await fixture()
  expect(await localDragResource(f.ctx, sessionFileAddress(f.id, '报告.pdf'))).toEqual({
    path: await realpath(f.path), size: f.bytes.length, sha256: createHash('sha256').update(f.bytes).digest('hex'),
  })
  const cards = join(f.root, 'cards')
  await mkdir(cards)
  const nested = join(cards, '01.png')
  const bytes = Buffer.from('nested-image')
  await writeFile(nested, bytes)
  expect(await localDragResource(f.ctx, sessionFileAddress(f.id, 'cards/01.png'))).toEqual({
    path: await realpath(nested), size: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex'),
  })
})

it('rejects unscoped references, missing Sessions, directories, and remote hostId', async () => {
  const f = await fixture()
  await expect(localDragResource(f.ctx, f.path)).rejects.toThrow('Session resource')
  await expect(localDragResource(f.ctx, sessionFileAddress('missing', f.path))).rejects.toThrow('Session unavailable')
  await expect(localDragResource(f.ctx, sessionFileAddress(f.id, f.root))).resolves.toBeNull()
  await expect(localDragResource(f.ctx, sessionFileAddress(f.id, f.path, 'dev-01'))).resolves.toBeNull()
  vi.spyOn(f.ctx.workspaceFiles, 'scopeOf').mockResolvedValueOnce({
    sessionId: f.id,
    roots: [{ host: { kind: 'exec-host', id: 'dev-01' }, rootDir: '/remote' }],
  })
  await expect(localDragResource(f.ctx, f.address)).resolves.toBeNull()
})

it('rejects unsafe relative paths and resolves only a single unambiguous local root', async () => {
  const f = await fixture()
  for (const path of [
    '', '.', '..', '../报告.pdf', 'cards/../../报告.pdf', 'cards//报告.pdf', 'cards/./报告.pdf',
    'C:报告.pdf', '报告.pdf\0',
  ]) {
    await expect(localDragResource(f.ctx, sessionFileAddress(f.id, path))).resolves.toBeNull()
  }
  await expect(localDragResource(f.ctx, `dsh-resource://file/session/${f.id}/%2E%2E/报告.pdf`)).resolves.toBeNull()
  await expect(localDragResource(f.ctx, `dsh-resource://file/session/${f.id}/cards%5C..%5C报告.pdf`)).resolves.toBeNull()
  const scopeOf = vi.spyOn(f.ctx.workspaceFiles, 'scopeOf')
  for (const roots of [
    [{ host: { kind: 'local' as const }, rootDir: f.root }, { host: { kind: 'local' as const }, rootDir: f.outside }],
    [{ host: { kind: 'local' as const }, rootDir: f.root }, { host: { kind: 'exec-host' as const, id: 'dev-01' }, rootDir: '/remote' }],
    [{ host: { kind: 'exec-host' as const, id: 'dev-01' }, rootDir: '/remote' }],
    [{ host: { kind: 'local' as const }, rootDir: 'relative/root' }],
  ]) {
    scopeOf.mockResolvedValueOnce({ sessionId: f.id, roots })
    await expect(localDragResource(f.ctx, sessionFileAddress(f.id, '报告.pdf'))).resolves.toBeNull()
  }
})

it.skipIf(process.platform === 'win32')('rejects relative paths that leave the Session root through a symlink', async () => {
  const f = await fixture()
  await writeFile(join(f.outside, 'secret.txt'), 'outside')
  await symlink(f.outside, join(f.root, 'outside-link'))
  await expect(localDragResource(f.ctx, sessionFileAddress(f.id, 'outside-link/secret.txt'))).resolves.toBeNull()
  const linked = join(f.root, 'linked.pdf')
  await symlink(f.path, linked)
  await expect(localDragResource(f.ctx, sessionFileAddress(f.id, 'linked.pdf'))).resolves.toBeNull()
})

it('does not authorize borrowing when the filesystem has no Host mapping', async () => {
  const f = await fixture()
  vi.spyOn(f.ctx.fs, 'processPathFromHostPath').mockReturnValue(undefined)
  expect(await localDragResource(f.ctx, f.address)).toBeNull()
  expect(await localDragResource(f.ctx, sessionFileAddress(f.id, '报告.pdf'))).toBeNull()
})

it('honors filesystem read denial without returning a path', async () => {
  const f = await fixture()
  vi.spyOn(f.ctx.fs, 'readByteRange').mockRejectedValue(new Error('read denied'))
  await expect(localDragResource(f.ctx, f.address)).rejects.toThrow('read denied')
})

it.skipIf(process.platform === 'win32')('declines symlink borrowing so the authorized byte reader can copy it', async () => {
  const f = await fixture()
  const linked = join(f.root, 'linked.pdf')
  await symlink(f.path, linked)
  expect(await localDragResource(f.ctx, sessionFileAddress(f.id, linked))).toBeNull()
})

it('stops a chunked authorization read when the caller cancels', async () => {
  const f = await fixture()
  const pending = Promise.withResolvers<Uint8Array>()
  const reading = vi.spyOn(f.ctx.fs, 'readByteRange').mockReturnValue(pending.promise)
  const abort = new AbortController()
  const preparing = localDragResource(f.ctx, f.address, abort.signal)
  const rejected = expect(preparing).rejects.toThrow()
  await vi.waitFor(() => { expect(reading).toHaveBeenCalledOnce() })
  const signal = reading.mock.calls[0]![2]
  abort.abort()
  expect(signal?.aborted).toBe(true)
  pending.resolve(f.bytes)
  await rejected
})

it('authorizes empty files and detects content changes while reading', async () => {
  const f = await fixture()
  await writeFile(f.path, '')
  expect(await localDragResource(f.ctx, f.address)).toMatchObject({ size: 0, sha256: createHash('sha256').digest('hex') })
  await writeFile(f.path, f.bytes)
  vi.spyOn(f.ctx.fs, 'readByteRange').mockResolvedValueOnce(new Uint8Array())
  await expect(localDragResource(f.ctx, f.address)).resolves.toBeNull()
})
