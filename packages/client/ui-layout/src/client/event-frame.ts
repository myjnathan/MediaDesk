/** Plans frame captures from selected cuts and decodes JPEG stills in the browser. */
import type { Cue } from './event-plan.ts'

export const MAX_FRAME_PHOTOS = 9
export const MAX_FRAME_EDGE = 1280
export const FRAME_TIMEOUT_MS = 12000
export const FRAME_JPEG_QUALITY = 0.85

export type FrameCue = Pick<Cue, 'id' | 'source' | 'start' | 'end'>
export type FrameSource = {
  name: string
  size: number
  modified: number
  binding?: string
  grant?: string
  media?: { video: boolean } | undefined
}
export type FramePlanItem = { cueId: string; source: string; start: number; end: number; time: number }
export type FrameCaptureOptions = {
  maxEdge?: number
  timeoutMs?: number
  quality?: number
  signal?: AbortSignal
}

/** @param photoCount - Existing imported photos in this desk. @returns Frame slots left under the nine-image limit. */
export function frameLimit(photoCount: number): number {
  return Math.max(0, MAX_FRAME_PHOTOS - Math.max(0, Math.floor(photoCount)))
}

/** @param cuts - Selected cuts in output order. @param videos - Source names that carry picture. @param photoCount - Existing imported photos. @returns The first usable video cut midpoints within the remaining slots. */
export function planFrames(cuts: FrameCue[], videos: ReadonlySet<string>, photoCount: number): FramePlanItem[] {
  const limit = frameLimit(photoCount)
  const items: FramePlanItem[] = []
  if (!limit) return items
  for (const cut of cuts) {
    if (!videos.has(cut.source)) continue
    if (!Number.isFinite(cut.start) || !Number.isFinite(cut.end) || cut.start < 0 || cut.end <= cut.start) continue
    const time = (cut.start + cut.end) / 2
    if (!Number.isFinite(time)) continue
    items.push({ cueId: cut.id, source: cut.source, start: cut.start, end: cut.end, time })
    if (items.length >= limit) break
  }
  return items
}

/** @param sources - Current desk sources. @param cuts - Selected cuts in output order. @returns A signature that changes only when source identity, selection, order or cut range changes. */
export function frameSignature(sources: FrameSource[], cuts: FrameCue[]): string {
  return JSON.stringify([
    sources.map(s => [s.name, s.size, s.modified, s.binding ?? '', s.grant ?? '', Boolean(s.media?.video)]),
    cuts.map(c => [c.id, c.source, c.start, c.end]),
  ])
}

/** @param index - Zero-based frame position. @returns The deterministic JPEG file name. */
export function frameFileName(index: number): string {
  return '原片选帧-' + String(index + 1).padStart(2, '0') + '.jpg'
}

/**
 * Decodes one JPEG frame through a detached video element using the linked blob URL.
 * @param url - Existing authorized blob video URL.
 * @param time - Source time in seconds.
 * @param name - Output file name.
 * @param options - Edge limit, timeout, quality and cancellation signal.
 * @returns A JPEG File sized within the longest-edge limit.
 */
export async function captureFrame(url: string, time: number, name: string, options: FrameCaptureOptions = {}): Promise<File> {
  if (!Number.isFinite(time) || time < 0) throw Error('取帧时间无效。')
  const signal = options.signal
  if (signal?.aborted) throw Error('取帧已取消。')
  if (!url) throw Error('缺少原片地址，请重新关联原片。')
  if (!url.startsWith('blob:')) {
    throw Error(url.startsWith('/_event/')
      ? '无法从恢复的原片取帧，请更新桌面端或重新关联原片。'
      : '缺少原片地址，请重新关联原片。')
  }
  const maxEdge = Math.max(1, Math.min(4096, Math.floor(options.maxEdge ?? MAX_FRAME_EDGE)))
  const timeoutMs = Math.max(1, Math.floor(options.timeoutMs ?? FRAME_TIMEOUT_MS))
  const quality = Math.max(0.1, Math.min(1, options.quality ?? FRAME_JPEG_QUALITY))
  const video = document.createElement('video')
  video.preload = 'auto'
  video.muted = true
  video.playsInline = true

  return await new Promise<File>((resolve, reject) => {
    let settled = false
    let timer: ReturnType<typeof setTimeout> | undefined

    const cleanup = () => {
      if (timer !== undefined) clearTimeout(timer)
      video.removeEventListener('loadedmetadata', onMeta)
      video.removeEventListener('seeked', onSeek)
      video.removeEventListener('error', onError)
      signal?.removeEventListener('abort', onAbort)
      video.removeAttribute('src')
      video.load()
    }
    const finish = (error?: Error, file?: File) => {
      if (settled) return
      settled = true
      cleanup()
      if (error) reject(error)
      else if (file) resolve(file)
    }
    const fail = (message: string) => { finish(Error(message)) }
    const onAbort = () => { fail('取帧已取消。') }
    const onError = () => { fail('无法解码原片画面。') }
    const draw = () => {
      if (settled) return
      const width = video.videoWidth
      const height = video.videoHeight
      if (!(width > 0 && height > 0)) {
        fail('原片没有可用画面。')
        return
      }
      const scale = Math.min(1, maxEdge / Math.max(width, height))
      const outWidth = Math.max(1, Math.round(width * scale))
      const outHeight = Math.max(1, Math.round(height * scale))
      const canvas = document.createElement('canvas')
      canvas.width = outWidth
      canvas.height = outHeight
      const context = canvas.getContext('2d')
      if (!context) {
        fail('当前无法从原片取图。')
        return
      }
      try {
        context.drawImage(video, 0, 0, outWidth, outHeight)
        canvas.toBlob((value) => {
          canvas.width = 0
          canvas.height = 0
          if (settled) return
          if (!value) {
            fail('取帧失败，未生成图片。')
            return
          }
          finish(undefined, new File([value], name, { type: 'image/jpeg' }))
        }, 'image/jpeg', quality)
      } catch (cause) {
        canvas.width = 0
        canvas.height = 0
        fail(cause instanceof Error ? cause.message : '无法从原片取图。')
      }
    }
    const onSeek = () => { draw() }
    const onMeta = () => {
      const duration = video.duration
      const target = Number.isFinite(duration) && duration > 0 ? Math.min(time, duration) : time
      try {
        video.currentTime = target
      } catch (cause) {
        fail(cause instanceof Error ? cause.message : '无法定位原片画面。')
      }
    }
    signal?.addEventListener('abort', onAbort, { once: true })
    timer = setTimeout(() => { fail('取帧超时，请重试。') }, timeoutMs)
    video.addEventListener('loadedmetadata', onMeta)
    video.addEventListener('seeked', onSeek)
    video.addEventListener('error', onError)
    video.src = url
  })
}
