/** Pinned references point only to copies owned by the current desktop profile. */
import { starterImage } from './studio-gallery.ts'

/** Metadata for a private export, identified by its generated basename. */
export type MediaFile = { file: string; modified: number; size: number }
/** Text paragraph or cell and its source section and editability. */
export type OfficeRow = { section: string; label: string; text: string; locked: boolean }
type Reply = {
  ok: boolean
  count?: number
  rows?: OfficeRow[]
  error?: string
  file?: string
  bytes?: Uint8Array
  text?: string
  files?: MediaFile[]
}
type MediaWindow = Window & { mediaDeskMedia?: (request: object) => Promise<Reply> }

/**
 * Request one operation from the private desktop media service.
 * @param request - Desktop command.
 * @returns Successful result or a message for the editor.
 */
export async function media(request: object): Promise<Reply> {
  const bridge = (window as MediaWindow).mediaDeskMedia
  if (!bridge) throw Error('请在 MediaDesk 桌面客户端中处理素材。')
  const result = await bridge(request).catch(() => { throw Error('本地素材服务未响应，请重试。') })
  if (!result.ok) throw Error(result.error || '未能完成操作。')
  return result
}

/**
 * Identify supported input formats without relying on MIME hints.
 * @param name - Reference or original filename.
 * @returns Lowercase suffix.
 */
export function suffix(name: string): string { return name.split('.').pop()?.toLowerCase() || '' }

/**
 * Load a local export or a known sample for preview.
 * @param file - Opaque reference.
 * @returns File bytes for display and re-editing.
 */
export async function readCopy(file: string): Promise<File> {
  const image = starterImage(file)
  if (image) {
    const response = await fetch(image)
    if (!response.ok) throw Error('无法打开内置示例图。')
    return new File([await response.blob()], file, { type: 'image/jpeg' })
  }
  const { bytes } = await media({ op: 'read', file })
  if (!bytes) throw Error('无法读取素材。')
  return new File([new Uint8Array(bytes)], file, { type: suffix(file) === 'png' ? 'image/png' : suffix(file) === 'mp4' ? 'video/mp4' : 'application/octet-stream' })
}

/** Decoded local input retained while the workspace editor is mounted. */
export type Asset = { file: File; url: string } & (
  | { kind: 'pdf'; bytes: Uint8Array<ArrayBuffer>; count: number }
  | { kind: 'picture'; image: HTMLImageElement }
  | { kind: 'movie'; duration: number }
  | { kind: 'document'; text: string; rows?: OfficeRow[] }
)

async function durationOf(url: string) {
  const video = document.createElement('video')
  video.preload = 'metadata'
  try {
    await new Promise<void>((resolve, reject) => {
      video.onloadedmetadata = () => { resolve() }
      video.onerror = () => { reject(Error('无法预览此编码。请选用 H.264 的 MP4 或 MOV。')) }
      video.src = url
    })
    if (!video.videoWidth || !Number.isFinite(video.duration) || video.duration < 0.1 || video.duration > 600) {
      throw Error('请选择 0.1 秒到 10 分钟的有效视频。')
    }
    return video.duration
  } finally { video.removeAttribute('src'); video.load() }
}

/**
 * Inspect a selected file before replacing the current material.
 * @param file - Only files explicitly chosen by the user.
 * @returns A decoded asset ready to replace the previous one.
 */
export async function decodeMedia(file: File): Promise<Asset> {
  const ext = suffix(file.name)
  const office = ['docx', 'pptx', 'xlsx'].includes(ext)
  const limit = ['txt', 'md'].includes(ext) ? 2 : office || ext === 'pdf' ? 12 : 128
  if (!file.size || file.size > limit * 1024 * 1024) throw Error('文件为空或超过 ' + String(limit) + ' MiB。')
  if (ext === 'pdf') {
    const bytes = new Uint8Array(await file.arrayBuffer())
    const { count } = await media({ op: 'pdfInfo', bytes })
    if (!count) throw Error('PDF 没有可读页面。')
    return { kind: 'pdf', bytes, count, file, url: '' }
  }
  if (office) {
    const { rows } = await media({ op: 'outline', format: ext, bytes: new Uint8Array(await file.arrayBuffer()) })
    if (!rows?.length) throw Error('文档中没有可读内容。')
    return { kind: 'document', file, url: '', text: rows.map(row => row.text).join('\n'), rows }
  }
  if (['txt', 'md'].includes(ext)) {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer())
    if (text.includes('\0')) throw Error('请选择可读取的文档。')
    return { kind: 'document', text, file, url: '' }
  }
  const url = URL.createObjectURL(file)
  try {
    if (['mp4', 'mov', 'm4v'].includes(ext)) return { kind: 'movie', url, file, duration: await durationOf(url) }
    if (!['jpg', 'jpeg', 'webp', 'png'].includes(ext)) throw Error('暂不支持这种格式。')
    const image = new Image()
    image.src = url
    await image.decode()
    if (image.naturalWidth * image.naturalHeight > 32000000) throw Error('图片过大，请使用 3200 万像素以内的图片。')
    return { kind: 'picture', url, file, image }
  } catch (reason) { URL.revokeObjectURL(url); throw reason }
}

/**
 * Encode the visible picture in the lossless format used by the local library.
 * @param canvas - Edited preview.
 * @returns PNG bytes.
 */
export async function png(canvas: HTMLCanvasElement): Promise<Uint8Array<ArrayBuffer>> {
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((value) => {
      if (value) resolve(value)
      else reject(Error('无法生成 PNG。'))
    }, 'image/png')
  })
  return new Uint8Array(await blob.arrayBuffer())
}
