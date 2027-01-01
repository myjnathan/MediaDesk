import { createHash } from 'node:crypto'
import { constants } from 'node:fs'
import { lstat, mkdir, open, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { mediaPath } from './studio-media.ts'

/** Renderer values are validated before any file or application is selected. */
export type CopyRequest = { file?: unknown; editor?: unknown; op?: unknown; scope?: unknown; ticket?: unknown }

async function snapshot(path: string) {
  const info = await lstat(path)
  if (!info.isFile() || info.nlink !== 1 || info.size > 32 * 1024 * 1024 || info.size < 45) throw Error()
  const file = await open(path,constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    const bytes = Buffer.alloc(info.size)
    const { bytesRead } = await file.read(bytes,0,info.size,0)
    const after = await file.stat()
    if (bytesRead !== info.size || after.size !== info.size || after.ino !== info.ino || after.mtimeMs !== info.mtimeMs
      || after.nlink !== 1 || !after.isFile() || (await lstat(path)).ino !== info.ino
      || bytes.subarray(0,16).toString('hex') !== '89504e470d0a1a0a0000000d49484452'
      || bytes.subarray(-12).toString('hex') !== '0000000049454e44ae426082'
      || bytes.readUInt32BE(16) * bytes.readUInt32BE(20) > 40000000) throw Error()
    return bytes
  } finally { await file.close() }
}

/**
 * Create an exclusive photo copy or read a saved change. Only the renderer can
 * decode a returned snapshot and apply it to a still-current draft.
 * @param root - Current project Studio directory.
 * @param request - Local source, editor and stable handoff identity.
 * @param resolve - Signed application resolver, unused during readback.
 * @param deliver - LaunchServices invocation.
 * @returns Observed bytes or a recoverable handoff status.
 */
export async function photoCopy(root: string, request: CopyRequest, resolve: (label: unknown) => Promise<string | undefined>,
  deliver: (application: string, file: string) => Promise<void>) {
  const { op, editor, file, scope, ticket } = request
  if ((editor !== '预览' && editor !== 'Adobe Photoshop') || typeof file !== 'string' || !file.endsWith('.png')
    || typeof scope !== 'string' || !scope || scope.length > 2048 || typeof ticket !== 'string'
    || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(ticket)) return { ok:false }
  const library = join(root,'Exports')
  const folder = join(root,'Projects')
  try {
    if (!(await lstat(library)).isDirectory()) throw Error()
    const original = await snapshot(await mediaPath(library,file))
    const binding = createHash('sha256').update(JSON.stringify([scope,ticket,editor,file])).update(original).digest('hex')
    const name = 'Alca-' + binding.slice(0,32) + '.png'
    const path = join(folder,name)
    if (op === 'photo-open') await mkdir(folder,{ recursive:true, mode:0o700 })
    if (!(await lstat(folder)).isDirectory()) throw Error()
    if (op === 'photo-read') {
      const bytes = await snapshot(path)
      if (bytes.equals(original)) return { ok:true, name, changed:false }
      return { ok:true, name, changed:true, bytes }
    }
    if (op !== 'photo-open') throw Error()
    const target = await resolve(editor)
    if (!target) return { ok:false, error:'应用未安装或签名未通过。可以选择其他修图软件。' }
    const dest = await open(path,'wx',0o600)
    try { await dest.writeFile(original) }
    catch (e) { await rm(path,{ force:true }); throw e }
    finally { await dest.close() }
    try { await deliver(target,path) }
    catch { return { ok:false, name, error:'副本已保留，请核对打开结果。' } }
    return { ok:true, name }
  } catch { return { ok:false, error:'未能核对副本。请确认原图未换，副本已保存为 PNG，且不超过 32 MiB。' } }
}
