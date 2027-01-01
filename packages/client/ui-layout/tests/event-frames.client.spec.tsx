// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { EventDesk } from '../src/client/EventDesk.tsx'
import type { ChannelHint, SpeakerHint } from '../src/client/event-bridge.ts'

const bridge = vi.hoisted(() => ({
  inspect: vi.fn(async () => ({ duration: 45, audio: true, video: true, silences: [] })),
  transcribe: vi.fn(async (file: File) => '1\n00:00:31,000 --> 00:00:33,000\n湖面' + file.name + '\n'),
  render: vi.fn(async () => ({ name: '采访.wav', url: 'blob:out' })),
  scenes: vi.fn(async () => [2, 4]),
  visual: vi.fn(async () => []),
  frame: vi.fn(async (_file: unknown, _time: number) => new Uint8Array([0xff, 0xd8, 0xff, 0xd9])),
  frameAvailable: vi.fn(() => false),
  align: vi.fn(async (): Promise<SpeakerHint[]> => []),
  channels: vi.fn(async (): Promise<ChannelHint[]> => []),
  cancel: vi.fn(async () => true),
}))
vi.mock('../src/client/event-bridge.ts', () => bridge)

const capture = vi.hoisted(() => vi.fn<(url: string, time: number, name: string, options?: { signal?: AbortSignal }) => Promise<File>>())
vi.mock('../src/client/event-frame.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/client/event-frame.ts')>()
  return { ...actual, captureFrame: capture }
})

const revoke = vi.fn()
let play: { mock: { calls: unknown[] } }
const draft = vi.fn<(channel: '小红书' | '抖音' | '公众号', title: string, body: string, photos: File[], movie?: File) => void>()
const desk = (scope = 'frames') => <EventDesk scope={scope} onClose={vi.fn()} onDraft={draft} />
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
const upload = (label: string, ...files: File[]) =>
  fireEvent.change(screen.getByLabelText(label), { target: { files } })
const a = new File(['a'], '岸边.mp4', { type: 'video/mp4' })
const b = new File(['b'], '船上.mp4', { type: 'video/mp4' })
const photo = new File(['c'], '日出.jpg', { type: 'image/jpeg' })
const frameFile = (name: string) => new File(['frame'], name, { type: 'image/jpeg' })

beforeEach(() => {
  URL.createObjectURL = vi.fn(() => 'blob:in')
  URL.revokeObjectURL = revoke
  HTMLElement.prototype.scrollIntoView = vi.fn()
  play = vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue()
  capture.mockReset()
  capture.mockImplementation(async (_url: string, _time: number, name: string) => frameFile(name))
  bridge.frameAvailable.mockReturnValue(false)
  bridge.frame.mockReset()
  bridge.frame.mockImplementation(async (_file: unknown, time: number) =>
    new Uint8Array([0xff, 0xd8, 0xff, time & 0xff, 0xff, 0xd9]))
})

afterEach(() => {
  cleanup()
  localStorage.clear()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  vi.clearAllMocks()
})

async function prepare() {
  upload('添加素材', a, b, photo)
  for (const file of [a, b]) {
    fireEvent.click(await screen.findByRole('button', { name: '本机转写 ' + file.name }))
    await screen.findByDisplayValue('湖面' + file.name)
  }
  click('全选')
}

it('extracts original frames in cut order with source, time and thumbnail, then hands them off after photos', async () => {
  render(desk('extract'))
  await prepare()
  fireEvent.change(screen.getByLabelText('小红书稿'), { target: { value: '作者手改' } })
  click('跳播 船上.mp4 00:31')
  const player = screen.getByLabelText('船上.mp4')
  const plays = play.mock.calls.length
  expect(player).toHaveProperty('currentTime', 31)
  const saved = localStorage.getItem('alca.event.1.extract')

  click('从选段取图')
  const captions = await screen.findAllByText(/^原片 · /)
  expect(captions.map(el => el.textContent)).toEqual([
    '原片 · 岸边.mp4 · 00:32.0',
    '原片 · 船上.mp4 · 00:32.0',
  ])
  expect(capture).toHaveBeenCalledTimes(2)
  expect(capture.mock.calls[0]?.slice(0, 3)).toEqual(['blob:in', 32, '原片选帧-01.jpg'])
  expect(capture.mock.calls[1]?.slice(0, 3)).toEqual(['blob:in', 32, '原片选帧-02.jpg'])
  expect(capture.mock.calls[0]?.[3]?.signal).toBeInstanceOf(AbortSignal)
  expect(screen.getByRole('img', { name: '原片选帧 岸边.mp4 00:32.0' })).toBeTruthy()
  expect(screen.getByRole('img', { name: '原片选帧 船上.mp4 00:32.0' })).toBeTruthy()
  expect(screen.getByText(/来自原片选段（非配画画面）/)).toBeTruthy()
  expect(player).toHaveProperty('currentTime', 31)
  expect(play.mock.calls.length).toBe(plays)
  expect(screen.getByDisplayValue('作者手改')).toBeTruthy()
  expect(localStorage.getItem('alca.event.1.extract')).toBe(saved)

  click('转入小红书')
  await waitFor(() => { expect(draft).toHaveBeenCalledTimes(1) })
  const call = draft.mock.calls[0]!
  expect(call[0]).toBe('小红书')
  expect(call[2]).toBe('作者手改')
  expect(call[3].map(file => file.name)).toEqual(['日出.jpg', '原片选帧-01.jpg', '原片选帧-02.jpg'])
  expect(call[3][1]?.type).toBe('image/jpeg')
  expect(call[4]).toBeUndefined()
})

it('skips audio-only selections and explains why no frame can be taken', async () => {
  render(desk('audio-only'))
  bridge.inspect.mockResolvedValueOnce({ video: false, audio: true, duration: 45, silences: [] })
  const wav = new File(['w'], '采访.wav', { type: 'audio/wav' })
  upload('添加素材', wav)
  await screen.findByLabelText('采访.wav')
  upload('导入 SRT · 采访.wav', Object.assign(new File([], '采访.srt'), { text: async () => '1\n00:00:31,000 --> 00:00:33,000\n湖面\n' }))
  await screen.findByLabelText('原话 采访.wav 00:31')
  click('全选')
  click('从选段取图')
  expect(await screen.findByText('选段都是纯音频，没有可取的原片画面。')).toBeTruthy()
  expect(capture).not.toHaveBeenCalled()
  expect(screen.getByRole('button', { name: '转入小红书' })).toHaveProperty('disabled', false)
})

it('combines eight existing photos with one frame under the nine image cap', async () => {
  render(desk('nine-cap'))
  const photos = Array.from({ length: 8 }, (_, i) => new File(['p' + String(i)], '照片' + String(i + 1) + '.jpg', { type: 'image/jpeg' }))
  upload('添加素材', ...photos, a)
  await screen.findByLabelText('岸边.mp4')
  fireEvent.click(await screen.findByRole('button', { name: '本机转写 岸边.mp4' }))
  await screen.findByDisplayValue('湖面岸边.mp4')
  click('全选')
  click('从选段取图')
  await screen.findByText(/来自原片选段（非配画画面）/)
  expect(capture).toHaveBeenCalledTimes(1)
  expect(capture.mock.calls[0]?.slice(0, 3)).toEqual(['blob:in', 32, '原片选帧-01.jpg'])
  click('转入小红书')
  await waitFor(() => { expect(draft).toHaveBeenCalledTimes(1) })
  expect(draft.mock.calls[0]?.[3].map(file => file.name)).toEqual([
    ...photos.map(file => file.name),
    '原片选帧-01.jpg',
  ])
})

it('does not truncate manual photo-only transfers', async () => {
  render(desk('manual-photos'))
  const photos = Array.from({ length: 10 }, (_, i) => new File(['p' + String(i)], '图' + String(i + 1) + '.jpg', { type: 'image/jpeg' }))
  upload('添加素材', ...photos, a)
  await screen.findByLabelText('岸边.mp4')
  fireEvent.click(await screen.findByRole('button', { name: '本机转写 岸边.mp4' }))
  await screen.findByDisplayValue('湖面岸边.mp4')
  click('全选')
  click('转入小红书')
  await waitFor(() => { expect(draft).toHaveBeenCalledTimes(1) })
  expect(draft.mock.calls[0]?.[3].map(file => file.name)).toEqual(photos.map(file => file.name))
  expect(capture).not.toHaveBeenCalled()
})

it('keeps extracted frames out of Douyin and WeChat handoffs', async () => {
  render(desk('isolation'))
  await prepare()
  click('从选段取图')
  await screen.findAllByText(/^原片 · /)
  click('转入抖音')
  await waitFor(() => { expect(draft).toHaveBeenCalledTimes(1) })
  expect(draft.mock.calls[0]?.[0]).toBe('抖音')
  expect(draft.mock.calls[0]?.[3].map(file => file.name)).toEqual(['日出.jpg'])
  await waitFor(() => { expect(screen.getByRole('button', { name: '转入公众号' })).toHaveProperty('disabled', false) })
  click('转入公众号')
  await waitFor(() => { expect(draft).toHaveBeenCalledTimes(2) })
  expect(draft.mock.calls[1]?.[0]).toBe('公众号')
  expect(draft.mock.calls[1]?.[3].map(file => file.name)).toEqual(['日出.jpg'])
})

it('shows a retryable failure and never transfers a partial frame set', async () => {
  render(desk('frame-fail'))
  await prepare()
  let call = 0
  capture.mockImplementation(async (_url: string, _time: number, name: string) => {
    call += 1
    if (call === 2) throw Error('无法解码原片画面。')
    return frameFile(name)
  })
  click('从选段取图')
  const alert = await screen.findByRole('alert')
  expect(alert.textContent).toMatch(/取帧失败/)
  expect(alert.textContent).toMatch(/可重试/)
  expect(screen.queryByText(/^原片 · /)).toBeNull()
  expect(screen.getByRole('button', { name: '转入小红书' })).toHaveProperty('disabled', true)
  expect(capture).toHaveBeenCalledTimes(2)

  capture.mockImplementation(async (_url: string, _time: number, name: string) => frameFile(name))
  click('从选段取图')
  await screen.findByText('原片 · 岸边.mp4 · 00:32.0')
  expect(screen.queryByRole('alert')).toBeNull()
  expect(screen.getByRole('button', { name: '转入小红书' })).toHaveProperty('disabled', false)
  click('转入小红书')
  await waitFor(() => { expect(draft).toHaveBeenCalledTimes(1) })
  expect(draft.mock.calls[0]?.[3].map(file => file.name)).toEqual(['日出.jpg', '原片选帧-01.jpg', '原片选帧-02.jpg'])
})

it('drops stale frames on order or selection changes, aborts late results and protects list edits and hand edits', async () => {
  let nextUrl = 0
  URL.createObjectURL = vi.fn(() => 'blob:test-' + String(++nextUrl))
  render(desk('frame-race'))
  await prepare()
  let resolveFirst: (file: File) => void = () => {}
  const first = new Promise<File>((resolve) => { resolveFirst = resolve })
  capture.mockImplementationOnce(() => first)
  click('从选段取图')
  await screen.findByText('正在从原片取图…')
  expect(screen.getByRole('button', { name: '从选段取图' })).toHaveProperty('disabled', true)
  const signal = capture.mock.calls[0]?.[3]?.signal
  expect(signal?.aborted).toBe(false)
  fireEvent.change(screen.getByLabelText('原话 岸边.mp4 00:31'), { target: { value: '手改保留' } })
  expect(signal?.aborted).toBe(false)
  click('上移第 2 段')
  expect(signal?.aborted).toBe(true)
  expect(await screen.findByText('选段、顺序或素材已变化，已丢弃旧选帧，请重新从选段取图。')).toBeTruthy()
  expect(screen.queryByText('正在从原片取图…')).toBeNull()

  let resolveSecond: (file: File) => void = () => {}
  const second = new Promise<File>((resolve) => { resolveSecond = resolve })
  capture.mockImplementationOnce(() => second)
  click('从选段取图')
  await screen.findByText('正在从原片取图…')
  resolveFirst(frameFile('原片选帧-01.jpg'))
  await waitFor(() => { expect(capture).toHaveBeenCalledTimes(2) })
  expect(screen.queryByText(/^原片 · /)).toBeNull()
  resolveSecond(frameFile('原片选帧-01.jpg'))
  await screen.findByText('原片 · 船上.mp4 · 00:32.0')
  expect(screen.getAllByText(/^原片 · /).map(el => el.textContent)).toEqual([
    '原片 · 船上.mp4 · 00:32.0',
    '原片 · 岸边.mp4 · 00:32.0',
  ])
  expect(capture).toHaveBeenCalledTimes(3)
  expect(screen.getByDisplayValue('手改保留')).toBeTruthy()
  expect(localStorage.getItem('alca.event.1.frame-race') ?? '').not.toContain('原片选帧')

  fireEvent.change(screen.getByLabelText('原话 岸边.mp4 00:31'), { target: { value: '再次手改' } })
  expect(screen.getAllByText(/^原片 · /)).toHaveLength(2)
  expect(capture).toHaveBeenCalledTimes(3)

  const preview = screen.getByRole('img', { name: '原片选帧 船上.mp4 00:32.0' }).getAttribute('src') ?? ''
  expect(preview).toMatch(/^blob:test-/)
  expect(localStorage.getItem('alca.event.1.frame-race') ?? '').not.toContain(preview)
  click('移除选帧 1 船上.mp4 00:32.0')
  expect(revoke).toHaveBeenCalledWith(preview)
  expect(screen.queryByText('原片 · 船上.mp4 · 00:32.0')).toBeNull()
  expect(screen.getByText('原片 · 岸边.mp4 · 00:32.0')).toBeTruthy()
  click('移除选帧 1 岸边.mp4 00:32.0')
  expect(screen.queryByText(/^原片 · /)).toBeNull()
  click('转入小红书')
  await waitFor(() => { expect(draft).toHaveBeenCalledTimes(1) })
  expect(draft.mock.calls[0]?.[3].map(file => file.name)).toEqual(['日出.jpg'])
})

it('discards ready frames on selection changes with a re-extract prompt and revokes previews', async () => {
  let nextUrl = 0
  URL.createObjectURL = vi.fn(() => 'blob:ready-' + String(++nextUrl))
  render(desk('frame-stale-ready'))
  await prepare()
  click('从选段取图')
  await screen.findAllByText(/^原片 · /)
  const preview = screen.getByRole('img', { name: '原片选帧 岸边.mp4 00:32.0' }).getAttribute('src') ?? ''
  expect(preview).toMatch(/^blob:ready-/)
  fireEvent.click(screen.getByLabelText('选入 岸边.mp4 00:31'))
  expect(await screen.findByText('选段、顺序或素材已变化，已丢弃旧选帧，请重新从选段取图。')).toBeTruthy()
  expect(screen.queryByText(/^原片 · /)).toBeNull()
  expect(revoke).toHaveBeenCalledWith(preview)
  click('转入小红书')
  await waitFor(() => { expect(draft).toHaveBeenCalledTimes(1) })
  expect(draft.mock.calls[0]?.[3].map(file => file.name)).toEqual(['日出.jpg'])
})

it('extracts restored authorized ticket frames through the desktop API and drops frame state on leave', async () => {
  const key = 'alca.event.1.frame-cold'
  const cueId = JSON.stringify(['采访.mp4', 0])
  const source = {
    binding: 'cold', name: '采访.mp4', size: 10, modified: 10, grant: 'only-here',
    media: { duration: 45, audio: true, video: true, silences: [] },
    cues: [{ id: cueId, source: '采访.mp4', start: 31, end: 33, text: '你好', speaker: '' }],
  }
  localStorage.setItem(key, JSON.stringify({ title: '湖畔', sources: [source], edits: {}, order: [cueId] }))
  const url = '/_event/12345678-1234-1234-1234-123456789012'
  const resume = vi.fn(async () => ({ ...source, url }))
  vi.stubGlobal('alcaEvent', { resume })
  bridge.frameAvailable.mockReturnValue(true)
  let nextUrl = 0
  URL.createObjectURL = vi.fn(() => 'blob:cold-' + String(++nextUrl))
  const { rerender } = render(desk('frame-cold'))
  await screen.findByLabelText('采访.mp4')
  await waitFor(() => { expect(screen.queryByText('正在恢复素材…')).toBeNull() })
  click('从选段取图')
  await screen.findByText('原片 · 采访.mp4 · 00:32.0')
  expect(bridge.frame).toHaveBeenCalledTimes(1)
  expect(bridge.frame).toHaveBeenCalledWith({ ticket: source.grant, scope: key }, 32)
  expect(capture).not.toHaveBeenCalled()
  const preview = screen.getByRole('img', { name: '原片选帧 采访.mp4 00:32.0' }).getAttribute('src') ?? ''
  expect(preview).toMatch(/^blob:cold-/)
  expect(localStorage.getItem(key) ?? '').not.toContain('原片选帧')
  expect(localStorage.getItem(key) ?? '').not.toContain(preview)

  click('转入小红书')
  await waitFor(() => { expect(draft).toHaveBeenCalledTimes(1) })
  const handed = draft.mock.calls[0]?.[3] ?? []
  expect(handed.map(file => file.name)).toEqual(['原片选帧-01.jpg'])
  expect(handed[0]?.type).toBe('image/jpeg')
  expect(new Uint8Array(await handed[0]!.arrayBuffer())).toEqual(new Uint8Array([0xff, 0xd8, 0xff, 32, 0xff, 0xd9]))

  rerender(desk('frame-cold-other'))
  expect(revoke).toHaveBeenCalledWith(preview)
  rerender(desk('frame-cold'))
  await screen.findByLabelText('采访.mp4')
  expect(screen.queryByText(/^原片 · /)).toBeNull()
})

it('prefers the desktop frame API for fresh Files with captured names and distinct bytes', async () => {
  render(desk('fresh-api'))
  await prepare()
  bridge.frameAvailable.mockReturnValue(true)
  bridge.frame.mockImplementation(async (file: unknown, time: number) =>
    new Uint8Array([0xff, 0xd8, 0xff, file === a ? 1 : 2, time & 0xff, 0xff, 0xd9]))
  click('从选段取图')
  const captions = await screen.findAllByText(/^原片 · /)
  expect(captions).toHaveLength(2)
  expect(bridge.frame).toHaveBeenNthCalledWith(1, a, 32)
  expect(bridge.frame).toHaveBeenNthCalledWith(2, b, 32)
  expect(capture).not.toHaveBeenCalled()
  click('转入小红书')
  await waitFor(() => { expect(draft).toHaveBeenCalledTimes(1) })
  const handed = draft.mock.calls[0]?.[3] ?? []
  expect(handed.map(file => file.name)).toEqual(['日出.jpg', '原片选帧-01.jpg', '原片选帧-02.jpg'])
  expect(new Uint8Array(await handed[1]!.arrayBuffer())).toEqual(new Uint8Array([0xff, 0xd8, 0xff, 1, 32, 0xff, 0xd9]))
  expect(new Uint8Array(await handed[2]!.arrayBuffer())).toEqual(new Uint8Array([0xff, 0xd8, 0xff, 2, 32, 0xff, 0xd9]))
})

it('never seeks a restored event URL when the desktop frame API is unavailable', async () => {
  const key = 'alca.event.1.frame-cold-missing-api'
  const cueId = JSON.stringify(['采访.mp4', 0])
  const source = {
    binding: 'cold', name: '采访.mp4', size: 10, modified: 10, grant: 'only-here',
    media: { duration: 45, audio: true, video: true, silences: [] },
    cues: [{ id: cueId, source: '采访.mp4', start: 31, end: 33, text: '你好', speaker: '' }],
  }
  localStorage.setItem(key, JSON.stringify({ title: '湖畔', sources: [source], edits: {}, order: [cueId] }))
  const url = '/_event/12345678-1234-1234-1234-123456789012'
  vi.stubGlobal('alcaEvent', { resume: vi.fn(async () => ({ ...source, url })) })
  render(desk('frame-cold-missing-api'))
  await screen.findByLabelText('采访.mp4')
  await waitFor(() => { expect(screen.queryByText('正在恢复素材…')).toBeNull() })
  click('从选段取图')
  const alert = await screen.findByRole('alert')
  expect(alert.textContent).toMatch(/取帧失败/)
  expect(alert.textContent).toMatch(/无法从恢复的原片取帧/)
  expect(capture).not.toHaveBeenCalled()
  expect(bridge.frame).not.toHaveBeenCalled()
  expect(screen.queryByText(/^原片 · /)).toBeNull()
  expect(screen.getByRole('button', { name: '转入小红书' })).toHaveProperty('disabled', true)
})
