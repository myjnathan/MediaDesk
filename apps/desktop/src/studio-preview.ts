/** Read a local conversation result without executing it or creating an export. */
import { createHash } from 'node:crypto'
import { constants } from 'node:fs'
import { lstat, open, realpath } from 'node:fs/promises'
import { basename, dirname, extname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { MediaError, requireMedia } from './studio-timeline.ts'

/** A read through the Desktop Host's existing Session resource resolver. */
export type PreviewGrant = (address: string) => Promise<{ path: string; size: number; sha256: string } | null>

const denied = '只能直接预览本项目内已授权的文件。请从资料中手动选择。'
const missing = '找不到文件，可能已移动或改名。请重新选择，或在生成完成后重试。'
const changing = '文件仍在写入，或内容为空。请在生成完成后重试。'

function limitFor(path: string) {
  const suffix = extname(path).slice(1).toLowerCase()
  if (['md', 'txt', 'srt', 'vtt', 'htm', 'html'].includes(suffix)) return 2
  if (suffix === 'zip') return 64
  if (['pdf', 'docx', 'xlsx', 'pptx'].includes(suffix)) return 12
  if (['jpg', 'jpeg', 'png', 'webp', 'mov', 'mp4', 'm4v'].includes(suffix)) return 128
  throw new MediaError('暂不支持预览这种格式。请从项目文件夹中找到原件，用可信应用查看。')
}

function segments(base: string, path: string) {
  const parts = relative(base, path).split(sep)
  requireMedia(!parts.some(part => part.startsWith('.')), denied)
  return parts
}

/**
 * Use a relative resource so the Host independently supplies the Session root, including for pre-Studio projects.
 * @param exportsRoot - Exports folder assigned to the current window by Electron.
 * @param directory - Local working directory of the active conversation.
 * @param input - Authored absolute or conversation-relative path.
 * @param sessionId - Conversation that supplied this resource.
 * @param authorize - Host authorization, path and byte identity for that conversation.
 * @returns A single stable, bounded read with an unqualified filename.
 */
export async function previewFile(
  exportsRoot: string, directory: unknown, input: unknown, sessionId: unknown, authorize: PreviewGrant | undefined,
) {
  requireMedia(authorize && typeof sessionId === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(sessionId)
    && sessionId !== 'pending' && sessionId !== 'new', '请先打开对应的项目对话，再预览文件。')
  const studio = dirname(exportsRoot)
  requireMedia(basename(studio) === 'Studio' && basename(exportsRoot) === 'Exports'
    && typeof directory === 'string' && isAbsolute(directory)
    && typeof input === 'string' && input.length > 0 && input.length <= 4096
    && !/[\\:\u0000-\u001f\u202a-\u202e\u2066-\u2069]/u.test(input) && !input.split(sep).includes('..'), denied)
  const root = resolve(directory)
  const file = resolve(root, input)
  const parts = segments(root, file)
  requireMedia(parts.length > 0 && parts[0] && root !== sep, denied)
  const limit = limitFor(file)
  // Only Electron's own Studio is an authority for absolute addresses. All older
  // locations must resolve relative to the workspace of the live or persisted Session.
  const owned = root === studio || root.startsWith(studio + sep)
  const base = owned ? studio : root
  const pathParts = segments(base,file)
  const resource = owned ? file.split(sep) : parts
  const address = 'dsh-resource://file/session/' + encodeURIComponent(sessionId) + '/' + resource.map(encodeURIComponent).join('/')
  try {
    const external = owned ? undefined : await authorize(address)
    if (!owned) requireMedia(external && (external.path === file || (process.platform === 'darwin' &&
      /^\/(tmp|var)\//.test(file) && external.path === '/private' + file)), denied)
    requireMedia((await lstat(base)).isDirectory(), denied)
    const canonical = await realpath(base)
    if (!owned && canonical !== base) requireMedia(process.platform === 'darwin' &&
      /^\/(tmp|var)\//.test(base) && canonical === '/private' + base, denied)
    let parent = base
    for (const part of pathParts.slice(0, -1)) {
      parent = join(parent, part)
      requireMedia((await lstat(parent)).isDirectory(), denied)
    }
    const expected = join(canonical, ...pathParts)
    const initial = await lstat(file)
    requireMedia(initial.isFile() && initial.nlink === 1 && await realpath(file) === expected, denied)
    requireMedia(initial.size > 0, changing)
    requireMedia(initial.size <= limit * 1024 * 1024, '文件超过 ' + String(limit) + ' MiB，请在项目文件夹中查看原件。')
    const grant = owned ? await authorize(address) : external
    requireMedia(grant && (grant.path === file || grant.path === expected), denied)
    requireMedia(grant.size === initial.size, changing)
    const handle = await open(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
    try {
      const verify = async () => {
        const stat = await handle.stat()
        requireMedia(stat.isFile() && stat.nlink === 1 && stat.dev === initial.dev && stat.ino === initial.ino
          && stat.size === initial.size && stat.ctimeMs === initial.ctimeMs && await realpath(file) === expected, changing)
      }
      await verify()
      const bytes = Buffer.alloc(initial.size)
      let offset = 0
      while (offset < bytes.byteLength) {
        const { bytesRead } = await handle.read(bytes, offset, bytes.length - offset, offset)
        requireMedia(bytesRead > 0, changing)
        offset += bytesRead
      }
      await verify()
      requireMedia(createHash('sha256').update(bytes).digest('hex') === grant.sha256, changing)
      return { file: basename(file), bytes }
    } finally { await handle.close() }
  } catch (error) {
    if (error instanceof MediaError) throw error
    const code = error instanceof Error && 'code' in error ? error.code : ''
    if (code === 'ENOENT' || code === 'ENOTDIR') throw new MediaError(missing)
    throw new MediaError(denied)
  }
}
