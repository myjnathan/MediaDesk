// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { captureFrame, frameFileName, frameLimit, frameSignature, planFrames, MAX_FRAME_PHOTOS } from '../src/client/event-frame.ts'

const cut = (id: string, source: string, start: number, end: number) => ({ id, source, start, end })
const videos = (...names: string[]) => new Set(names)

describe('planFrames', () => {
  const cuts = [
    cut('b1', '船上.mp4', 31, 33),
    cut('w1', '采访.wav', 10, 12),
    cut('a1', '岸边.mp4', 4, 9),
    cut('a2', '岸边.mp4', 12, 20),
  ]

  it('uses cut order, segment midpoints and skips audio-only cuts', () => {
    const plan = planFrames(cuts, videos('船上.mp4', '岸边.mp4'), 0)
    expect(plan).toEqual([
      { cueId: 'b1', source: '船上.mp4', start: 31, end: 33, time: 32 },
      { cueId: 'a1', source: '岸边.mp4', start: 4, end: 9, time: 6.5 },
      { cueId: 'a2', source: '岸边.mp4', start: 12, end: 20, time: 16 },
    ])
  })

  it('caps frames at the remaining slots under nine total photos', () => {
    const many = Array.from({ length: 12 }, (_, i) => cut('c' + i, '岸边.mp4', i * 2, i * 2 + 1))
    expect(MAX_FRAME_PHOTOS).toBe(9)
    expect(frameLimit(0)).toBe(9)
    expect(frameLimit(3)).toBe(6)
    expect(frameLimit(9)).toBe(0)
    expect(frameLimit(15)).toBe(0)
    expect(planFrames(many, videos('岸边.mp4'), 0)).toHaveLength(9)
    expect(planFrames(many, videos('岸边.mp4'), 0).at(-1)?.cueId).toBe('c8')
    expect(planFrames(many, videos('岸边.mp4'), 3)).toHaveLength(6)
    expect(planFrames(many, videos('岸边.mp4'), 8)).toHaveLength(1)
    expect(planFrames(many, videos('岸边.mp4'), 9)).toEqual([])
    expect(planFrames(many, videos('岸边.mp4'), 15)).toEqual([])
  })

  it('skips cuts without a valid time range or finite numbers', () => {
    const odd = [
      cut('neg', '岸边.mp4', -2, 2),
      cut('flat', '岸边.mp4', 5, 5),
      cut('reverse', '岸边.mp4', 9, 4),
      cut('nan', '岸边.mp4', Number.NaN, 4),
      cut('inf', '岸边.mp4', 0, Number.POSITIVE_INFINITY),
      cut('audio', '采访.wav', 3, 4),
      cut('ok', '岸边.mp4', 0, 2),
    ]
    expect(planFrames(odd, videos('岸边.mp4'), 0)).toEqual([
      { cueId: 'ok', source: '岸边.mp4', start: 0, end: 2, time: 1 },
    ])
  })
})

describe('frameSignature', () => {
  const base = [
    { name: '岸边.mp4', size: 10, modified: 5, binding: 'b1', media: { video: true } },
    { name: '照片.jpg', size: 4, modified: 3, binding: 'p1' },
  ]
  const cuts = [cut('a0', '岸边.mp4', 31, 33), cut('a1', '岸边.mp4', 40, 44)]

  it('stays stable across text, speaker and script edits while cuts and sources keep identity', () => {
    const original = frameSignature(base, cuts)
    const edited = cuts.map(c => ({ ...c, text: '改过的词', speaker: '主持人' }))
    expect(frameSignature(base, edited)).toBe(original)
  })

  it('changes on cut order, selection, time range or source identity changes', () => {
    const original = frameSignature(base, cuts)
    expect(frameSignature(base, [...cuts].reverse())).not.toBe(original)
    expect(frameSignature(base, [cuts[0]!])).not.toBe(original)
    expect(frameSignature(base, [cuts[0]!, { ...cuts[1]!, start: 41 }])).not.toBe(original)
    expect(frameSignature(base, [cuts[0]!, { ...cuts[1]!, end: 45 }])).not.toBe(original)
    expect(frameSignature([{ ...base[0]!, binding: 'b2' }, base[1]!], cuts)).not.toBe(original)
    expect(frameSignature([base[0]!, { ...base[1]!, name: '另一张.jpg' }], cuts)).not.toBe(original)
    expect(frameSignature([{ ...base[0]!, media: { video: false } }, base[1]!], cuts)).not.toBe(original)
    expect(frameSignature([base[1]!, base[0]!], cuts)).not.toBe(original)
  })
})

it('names extracted frames as numbered JPEG files', () => {
  expect(frameFileName(0)).toBe('原片选帧-01.jpg')
  expect(frameFileName(9)).toBe('原片选帧-10.jpg')
})

type DecodeSetup = {
  width?: number
  height?: number
  duration?: number
  auto?: boolean
  error?: boolean
  blob?: Blob | null
  context?: boolean
}

let restoreCreate: (() => void) | undefined

function resetDecoder() {
  restoreCreate?.()
  restoreCreate = undefined
  vi.restoreAllMocks()
}

function installDecoder(setup: DecodeSetup = {}) {
  const width = setup.width ?? 1920
  const height = setup.height ?? 1080
  const duration = setup.duration ?? 45
  const auto = setup.auto ?? true
  const videos: HTMLVideoElement[] = []
  const sizes: [number, number][] = []
  const drawImage = vi.fn()
  let canvas: HTMLCanvasElement | undefined
  const createElement = document.createElement.bind(document)
  const descriptor = Object.getOwnPropertyDescriptor(document, 'createElement')
  Object.defineProperty(document, 'createElement', {
    configurable: true,
    value: (tag: string, options?: ElementCreationOptions) => {
      if (tag === 'video') {
        const video = createElement('video', options) as HTMLVideoElement
        videos.push(video)
        let source = ''
        let current = 0
        Object.defineProperty(video, 'videoWidth', { configurable: true, get: () => width })
        Object.defineProperty(video, 'videoHeight', { configurable: true, get: () => height })
        Object.defineProperty(video, 'duration', { configurable: true, get: () => duration })
        Object.defineProperty(video, 'currentTime', {
          configurable: true,
          get: () => current,
          set: (value: number) => {
            current = value
            if (auto) queueMicrotask(() => { video.dispatchEvent(new Event('seeked')) })
          },
        })
        Object.defineProperty(video, 'src', {
          configurable: true,
          get: () => source,
          set: (value: string) => {
            source = value
            if (setup.error) queueMicrotask(() => { video.dispatchEvent(new Event('error')) })
            else if (auto) queueMicrotask(() => { video.dispatchEvent(new Event('loadedmetadata')) })
          },
        })
        return video
      }
      if (tag === 'canvas') {
        const element = createElement('canvas', options) as HTMLCanvasElement
        canvas = element
        Object.defineProperty(element, 'getContext', {
          configurable: true,
          value: () => setup.context === false ? null : {
            drawImage: (...args: unknown[]) => {
              sizes.push([element.width, element.height])
              drawImage(...args)
            },
          },
        })
        Object.defineProperty(element, 'toBlob', {
          configurable: true,
          value: (callback: BlobCallback) => {
            const blob = setup.blob === undefined ? new Blob(['jpg'], { type: 'image/jpeg' }) : setup.blob
            callback(blob)
          },
        })
        return element
      }
      return createElement(tag, options)
    },
  })
  const load = vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => {})
  restoreCreate = () => {
    if (descriptor) Object.defineProperty(document, 'createElement', descriptor)
    else Reflect.deleteProperty(document, 'createElement')
  }
  return { videos, sizes, drawImage, load, get canvas() { return canvas } }
}

afterEach(() => {
  resetDecoder()
  vi.unstubAllGlobals()
})

describe('captureFrame source guards', () => {
  it('rejects invalid time before creating a decoder', async () => {
    const tools = installDecoder({ width: 640, height: 360, duration: 10 })
    for (const time of [Number.NaN, Number.POSITIVE_INFINITY, -0.1]) {
      await expect(captureFrame('blob:original', time, 'x.jpg')).rejects.toThrow(/时间无效/)
    }
    expect(tools.videos).toHaveLength(0)
  })

  it('never seeks restored event URLs in the browser and requires blob URLs', async () => {
    const tools = installDecoder({ width: 640, height: 360, duration: 10 })
    await expect(captureFrame('/_event/12345678-1234-1234-1234-123456789012', 32, '原片选帧-01.jpg', { timeoutMs: 50 }))
      .rejects.toThrow(/取帧/)
    await expect(captureFrame('', 32, '原片选帧-01.jpg')).rejects.toThrow(/地址/)
    expect(tools.videos).toHaveLength(0)
  })
})

describe('captureFrame', () => {
  it('decodes a scaled JPEG on its own detached video and releases the decoder', async () => {
    const tools = installDecoder({ width: 1920, height: 1080, duration: 45 })
    const pending = captureFrame('blob:original', 12, '原片选帧-01.jpg', { maxEdge: 640, timeoutMs: 500 })
    const video = tools.videos[0]
    expect(video).toBeTruthy()
    const removed = vi.spyOn(video!, 'removeAttribute')
    const file = await pending
    expect(file.name).toBe('原片选帧-01.jpg')
    expect(file.type).toBe('image/jpeg')
    expect(video?.isConnected).toBe(false)
    expect(video?.currentTime).toBe(12)
    expect(tools.sizes).toEqual([[640, 360]])
    expect(tools.drawImage).toHaveBeenCalledWith(video, 0, 0, 640, 360)
    expect(tools.canvas?.width).toBe(0)
    expect(tools.canvas?.height).toBe(0)
    expect(removed).toHaveBeenCalledWith('src')
    expect(tools.load).toHaveBeenCalled()
  })

  it('keeps portrait aspect and never upscales small video', async () => {
    const portrait = installDecoder({ width: 1080, height: 1920, duration: 45 })
    const first = captureFrame('blob:portrait', 5, 'p.jpg', { maxEdge: 640 })
    const file = await first
    expect(file).toBeInstanceOf(File)
    expect(portrait.drawImage).toHaveBeenCalledWith(portrait.videos[0], 0, 0, 360, 640)
    resetDecoder()

    const small = installDecoder({ width: 320, height: 240, duration: 20 })
    const pending = captureFrame('blob:small', 99, 's.jpg', { maxEdge: 1280 })
    expect(await pending).toBeInstanceOf(File)
    expect(small.videos[0]?.currentTime).toBe(20)
    expect(small.drawImage).toHaveBeenCalledWith(small.videos[0], 0, 0, 320, 240)
  })

  it('rejects on timeout, decode error, abort, missing context, null blob and empty dimensions', async () => {
    const timed = installDecoder({ auto: false })
    const pending = captureFrame('blob:timeout', 5, 't.jpg', { timeoutMs: 15 })
    const video = timed.videos[0]!
    const removed = vi.spyOn(video, 'removeAttribute')
    await expect(pending).rejects.toThrow(/超时/)
    expect(removed).toHaveBeenCalledWith('src')
    expect(timed.load).toHaveBeenCalled()
    resetDecoder()

    installDecoder({ error: true })
    await expect(captureFrame('blob:error', 5, 'e.jpg')).rejects.toThrow(/无法解码原片画面/)
    resetDecoder()

    const aborted = installDecoder({ auto: false })
    const controller = new AbortController()
    const active = captureFrame('blob:abort', 5, 'a.jpg', { signal: controller.signal, timeoutMs: 1000 })
    controller.abort()
    await expect(active).rejects.toThrow(/取消/)
    expect(aborted.load).toHaveBeenCalled()
    resetDecoder()

    const early = installDecoder({ auto: false })
    const before = new AbortController()
    before.abort()
    await expect(captureFrame('blob:early', 5, 'a.jpg', { signal: before.signal })).rejects.toThrow(/取消/)
    expect(early.videos).toHaveLength(0)
    resetDecoder()

    installDecoder({ context: false })
    await expect(captureFrame('blob:context', 5, 'c.jpg')).rejects.toThrow(/无法从原片取图/)
    resetDecoder()

    installDecoder({ blob: null })
    await expect(captureFrame('blob:blob', 5, 'b.jpg')).rejects.toThrow(/未生成图片/)
    resetDecoder()

    const empty = installDecoder({ width: 0, height: 0 })
    await expect(captureFrame('blob:empty', 5, 'z.jpg')).rejects.toThrow(/没有可用画面/)
    expect(empty.load).toHaveBeenCalled()
  })
})
