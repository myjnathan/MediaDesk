// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { EventDesk } from '../src/client/EventDesk.tsx'
import type { ChannelHint, SpeakerHint } from '../src/client/event-bridge.ts'
import type { VisualShot } from '../src/client/event-visual.ts'

const bridge = vi.hoisted(() => ({
  inspect: vi.fn(async (file: File) => file.name.endsWith('.wav')
    ? { duration: 30, audio: true, video: false, silences: [] }
    : { duration: 12, audio: !file.name.includes('无声'), video: true, silences: [] }),
  transcribe: vi.fn(async () => ''),
  render: vi.fn(async () => ({ name: '采访.mp4', url: 'blob:out' })),
  scenes: vi.fn(async () => []),
  align: vi.fn(async (): Promise<SpeakerHint[]> => []),
  channels: vi.fn(async (): Promise<ChannelHint[]> => []),
  cancel: vi.fn(async () => true),
  visual: vi.fn(async (): Promise<VisualShot[]> => []),
  frame: vi.fn(async (_file: unknown, _time: number) => new Uint8Array([0xff, 0xd8, 0xff, 0xd9])),
  frameAvailable: vi.fn(() => false),
}))
vi.mock('../src/client/event-bridge.ts', () => bridge)

const revoke = vi.fn()
const draft = vi.fn()
const desk = (scope = 'visual') => <EventDesk scope={scope} onClose={vi.fn()} onDraft={draft} />
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
const upload = (label: string, ...files: File[]) =>
  fireEvent.change(screen.getByLabelText(label), { target: { files } })
const owl: VisualShot = {
  start: 1, end: 4, quality: 0.8,
  labels: [{ id: 'owl', confidence: 0.92 }, { id: 'bird', confidence: 0.8 }],
}
const srt = '1\n00:00:05,000 --> 00:00:07,000\n我们去拍猫头鹰\n\n2\n00:00:08,000 --> 00:00:10,000\n今天天气不错'
const srtFile = () => Object.assign(new File([], '采访.srt'), { text: async () => srt })

beforeEach(() => {
  URL.createObjectURL = vi.fn(() => 'blob:in')
  URL.revokeObjectURL = revoke
  HTMLElement.prototype.scrollIntoView = vi.fn()
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue()
})
afterEach(() => {
  cleanup()
  localStorage.clear()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  vi.clearAllMocks()
})

it('analyses silent video into Chinese shot clues and jumps to the shot start', async () => {
  render(desk('silent'))
  upload('添加素材', new File(['v'], '无声画面.mp4', { type: 'video/mp4' }))
  await screen.findByLabelText('无声画面.mp4')
  bridge.visual.mockResolvedValueOnce([owl])
  click('分析画面 无声画面.mp4')
  await screen.findByText(/猫头鹰/)
  expect(screen.getByText(/画面线索/)).toBeTruthy()
  click('跳转画面 无声画面.mp4 00:01.0')
  expect(screen.getByLabelText('无声画面.mp4')).toHaveProperty('currentTime', 1)
  expect(bridge.visual).toHaveBeenCalledWith(expect.any(File), expect.any(String))
})

it('offers no visual analysis for audio-only sources and retries after failure', async () => {
  render(desk('silent-error'))
  upload('添加素材', new File(['w'], '采访.wav', { type: 'audio/wav' }))
  await screen.findByLabelText('采访.wav')
  expect(screen.queryByRole('button', { name: /^分析画面/ })).toBeNull()
  upload('添加素材', new File(['v'], '会议.mp4', { type: 'video/mp4' }))
  await screen.findByLabelText('会议.mp4')
  bridge.visual.mockRejectedValueOnce(Error('本机画面识别组件不可用，可继续原声剪辑。'))
  click('分析画面 会议.mp4')
  await waitFor(() => { expect(screen.getByRole('alert').textContent).toMatch(/组件不可用/) })
  expect(screen.getByRole('button', { name: '分析画面 会议.mp4' })).toHaveProperty('disabled', false)
  bridge.visual.mockResolvedValueOnce([owl])
  click('分析画面 会议.mp4')
  await screen.findByText(/猫头鹰/)
  expect(screen.queryByRole('alert')).toBeNull()
})

it('matches selected cues to shots, jumps to b-roll and renders an independent picture MP4', async () => {
  render(desk('picture'))
  const interview = new File(['w'], '采访.wav', { type: 'audio/wav' })
  const broll = new File(['v'], '配画.mp4', { type: 'video/mp4' })
  upload('添加素材', interview, broll)
  await screen.findByLabelText('采访.wav')
  await screen.findByLabelText('配画.mp4')
  upload('导入 SRT · 采访.wav', srtFile())
  await screen.findByLabelText('原话 采访.wav 00:05')
  click('全选')
  bridge.visual.mockResolvedValueOnce([owl])
  click('分析画面 配画.mp4')
  const jump = await screen.findByRole('button', { name: '跳播配画 采访.wav 00:05' })
  expect(screen.getAllByText(/猫头鹰/).length).toBeGreaterThan(0)
  expect(screen.getByText('未匹配可用镜头，保留原画。')).toBeTruthy()
  fireEvent.click(jump)
  expect(screen.getByLabelText('配画.mp4')).toHaveProperty('currentTime', 1.5)
  click('生成配画 MP4')
  await screen.findByRole('link', { name: /活动配画\.mp4/ })
  expect(bridge.render).toHaveBeenCalledWith([
    { file: interview, start: 5, end: 7, picture: { file: broll, start: 1.5, duration: 2 } },
    { file: interview, start: 8, end: 10 },
  ], 'mp4', expect.any(String))
})

it('drops a stale visual preview on edits and rescans, and restores matches after undo', async () => {
  render(desk('stale'))
  const interview = new File(['w'], '采访.wav', { type: 'audio/wav' })
  const broll = new File(['v'], '配画.mp4', { type: 'video/mp4' })
  upload('添加素材', interview, broll)
  await screen.findByLabelText('采访.wav')
  await screen.findByLabelText('配画.mp4')
  upload('导入 SRT · 采访.wav', srtFile())
  await screen.findByLabelText('原话 采访.wav 00:05')
  click('全选')
  bridge.visual.mockResolvedValueOnce([owl])
  click('分析画面 配画.mp4')
  await screen.findByRole('button', { name: '跳播配画 采访.wav 00:05' })
  click('生成配画 MP4')
  await screen.findByRole('link', { name: /活动配画\.mp4/ })
  fireEvent.change(screen.getByLabelText('原话 采访.wav 00:05'), { target: { value: '今天只聊海报' } })
  expect(screen.queryByRole('link', { name: /活动配画\.mp4/ })).toBeNull()
  expect(screen.queryByRole('button', { name: '跳播配画 采访.wav 00:05' })).toBeNull()
  expect(revoke).toHaveBeenCalledWith('blob:out')
  click('撤销')
  expect(screen.getByRole('button', { name: '跳播配画 采访.wav 00:05' })).toBeTruthy()
  expect(screen.queryByRole('link', { name: /活动配画\.mp4/ })).toBeNull()

  let resolveVisual: (shots: VisualShot[]) => void = () => {}
  bridge.visual.mockReturnValueOnce(new Promise<VisualShot[]>((resolve) => { resolveVisual = resolve }))
  click('分析画面 配画.mp4')
  await waitFor(() => { expect(screen.getByText('正在分析画面…')).toBeTruthy() })
  expect(screen.queryByRole('button', { name: '跳播配画 采访.wav 00:05' })).toBeNull()
  resolveVisual([owl])
  await screen.findByRole('button', { name: '跳播配画 采访.wav 00:05' })
})

it('accepts a restored desktop ticket and drops late results after replacement or scope switch', async () => {
  const key = 'alca.event.1.visual-cold'
  const source = {
    binding: 'cold', name: '采访.mp4', size: 10, modified: 10, grant: 'only-here',
    media: { duration: 12, audio: true, video: true, silences: [] }, cues: [],
  }
  localStorage.setItem(key, JSON.stringify({ title: '湖畔', sources: [source], edits: {}, order: [] }))
  const url = '/_event/12345678-1234-1234-1234-123456789012'
  vi.stubGlobal('alcaEvent', { resume: vi.fn(async () => ({ ...source, url })) })
  render(desk('visual-cold'))
  await screen.findByLabelText('采访.mp4')
  bridge.visual.mockResolvedValueOnce([owl])
  click('分析画面 采访.mp4')
  await screen.findByText(/猫头鹰/)
  expect(bridge.visual).toHaveBeenCalledWith({ ticket: 'only-here', scope: key }, expect.any(String))
  cleanup()

  let resolveVisual: (shots: VisualShot[]) => void = () => {}
  bridge.visual.mockReturnValueOnce(new Promise<VisualShot[]>((resolve) => { resolveVisual = resolve }))
  const { rerender } = render(desk('visual-race'))
  const first = new File(['v'], '镜头.mp4', { type: 'video/mp4' })
  upload('添加素材', first)
  await screen.findByLabelText('镜头.mp4')
  click('分析画面 镜头.mp4')
  await screen.findByText('正在分析画面…')
  click('移除素材 镜头.mp4')
  upload('添加素材', new File(['z'], '镜头.mp4', { type: 'video/mp4' }))
  await screen.findByLabelText('镜头.mp4')
  resolveVisual([owl])
  await waitFor(() => { expect(screen.queryByText('正在分析画面…')).toBeNull() })
  expect(screen.queryByRole('button', { name: /^跳转画面 镜头/ })).toBeNull()
  expect(screen.getByRole('button', { name: '分析画面 镜头.mp4' })).toHaveProperty('disabled', false)

  let resolveScope: (shots: VisualShot[]) => void = () => {}
  bridge.visual.mockReturnValueOnce(new Promise<VisualShot[]>((resolve) => { resolveScope = resolve }))
  click('分析画面 镜头.mp4')
  await screen.findByText('正在分析画面…')
  rerender(desk('visual-other'))
  resolveScope([owl])
  await waitFor(() => { expect(bridge.visual).toHaveBeenCalledTimes(3) })
  rerender(desk('visual-race'))
  await screen.findByLabelText('镜头.mp4')
  expect(screen.queryByRole('button', { name: /^跳转画面 镜头/ })).toBeNull()
  expect(screen.getByRole('button', { name: '分析画面 镜头.mp4' })).toHaveProperty('disabled', false)
})

it('drops the jump when a cue becomes a piano with only guitar footage and restores it on undo', async () => {
  render(desk('picture-specific'))
  const interview = new File(['w'], '采访.wav', { type: 'audio/wav' })
  const broll = new File(['v'], '配画.mp4', { type: 'video/mp4' })
  upload('添加素材', interview, broll)
  await screen.findByLabelText('采访.wav')
  await screen.findByLabelText('配画.mp4')
  const text = '1\n00:00:05,000 --> 00:00:07,000\n这朵向日葵真好看\n\n2\n00:00:08,000 --> 00:00:10,000\n今天天气不错'
  upload('导入 SRT · 采访.wav', Object.assign(new File([], '采访2.srt'), { text: async () => text }))
  await screen.findByLabelText('原话 采访.wav 00:05')
  click('全选')
  const shots: VisualShot[] = [
    { start: 1, end: 4, quality: 0.85, labels: [{ id: 'sunflower', confidence: 0.92 }, { id: 'flower', confidence: 0.8 }] },
    { start: 5, end: 8, quality: 0.85, labels: [{ id: 'guitar', confidence: 0.94 }, { id: 'musical_instrument', confidence: 0.8 }] },
  ]
  bridge.visual.mockResolvedValueOnce(shots)
  click('分析画面 配画.mp4')
  await screen.findByRole('button', { name: '跳播配画 采访.wav 00:05' })
  expect(screen.getAllByText(/向日葵/).length).toBeGreaterThan(0)
  fireEvent.change(screen.getByLabelText('原话 采访.wav 00:05'), { target: { value: '现在我们听一段钢琴。' } })
  expect(screen.queryByRole('button', { name: '跳播配画 采访.wav 00:05' })).toBeNull()
  expect(screen.getByText('没有匹配到可用镜头，无法生成配画 MP4。')).toBeTruthy()
  expect(screen.getByRole('button', { name: '生成配画 MP4' })).toHaveProperty('disabled', true)
  expect(screen.getByRole('button', { name: '导出 MP4' })).toHaveProperty('disabled', false)
  click('撤销')
  expect(screen.getByRole('button', { name: '跳播配画 采访.wav 00:05' })).toBeTruthy()
  expect(screen.getByRole('button', { name: '生成配画 MP4' })).toHaveProperty('disabled', false)
})

it('disables 生成配画 MP4 while matches are zero or a visual scan is pending without blocking normal export', async () => {
  render(desk('picture-gate'))
  const interview = new File(['w'], '采访.wav', { type: 'audio/wav' })
  const first = new File(['a'], '配画A.mp4', { type: 'video/mp4' })
  const second = new File(['b'], '配画B.mp4', { type: 'video/mp4' })
  upload('添加素材', interview, first, second)
  await screen.findByLabelText('采访.wav')
  await screen.findByLabelText('配画A.mp4')
  await screen.findByLabelText('配画B.mp4')
  upload('导入 SRT · 采访.wav', srtFile())
  await screen.findByLabelText('原话 采访.wav 00:05')
  click('全选')
  const guitar: VisualShot = {
    start: 1, end: 4, quality: 0.85,
    labels: [{ id: 'guitar', confidence: 0.94 }, { id: 'musical_instrument', confidence: 0.8 }],
  }
  bridge.visual.mockResolvedValueOnce([guitar])
  click('分析画面 配画A.mp4')
  await screen.findByRole('button', { name: '跳转画面 配画A.mp4 00:01.0' })
  expect(screen.getByText('没有匹配到可用镜头，无法生成配画 MP4。')).toBeTruthy()
  expect(screen.getByRole('button', { name: '生成配画 MP4' })).toHaveProperty('disabled', true)
  expect(screen.getByRole('button', { name: '导出 MP4' })).toHaveProperty('disabled', false)

  let resolveSecond: (shots: VisualShot[]) => void = () => {}
  bridge.visual.mockReturnValueOnce(new Promise<VisualShot[]>((resolve) => { resolveSecond = resolve }))
  click('分析画面 配画B.mp4')
  await screen.findByText('正在分析画面…')
  expect(screen.getByRole('button', { name: '生成配画 MP4' })).toHaveProperty('disabled', true)
  expect(screen.getByRole('button', { name: '导出 MP4' })).toHaveProperty('disabled', false)
  resolveSecond([owl])
  await screen.findByRole('button', { name: '跳播配画 采访.wav 00:05' })
  expect(screen.queryByText('没有匹配到可用镜头，无法生成配画 MP4。')).toBeNull()
  expect(screen.getByRole('button', { name: '生成配画 MP4' })).toHaveProperty('disabled', false)

  let resolveFirst: (shots: VisualShot[]) => void = () => {}
  bridge.visual.mockReturnValueOnce(new Promise<VisualShot[]>((resolve) => { resolveFirst = resolve }))
  click('分析画面 配画A.mp4')
  await screen.findByText('正在分析画面…')
  expect(screen.getByRole('button', { name: '跳播配画 采访.wav 00:05' })).toBeTruthy()
  expect(screen.getByRole('button', { name: '生成配画 MP4' })).toHaveProperty('disabled', true)
  expect(screen.getByRole('button', { name: '导出 MP4' })).toHaveProperty('disabled', false)
  resolveFirst([guitar])
  await waitFor(() => { expect(screen.queryByText('正在分析画面…')).toBeNull() })
  expect(screen.getByRole('button', { name: '生成配画 MP4' })).toHaveProperty('disabled', false)
})

it('rejects out-of-range or malformed visual shots from the desktop channel', async () => {
  render(desk('visual-malformed'))
  const video = new File(['v'], '现场.mp4', { type: 'video/mp4' })
  upload('添加素材', video)
  await screen.findByLabelText('现场.mp4')
  bridge.visual.mockResolvedValueOnce([
    { start: 1, end: 30, quality: 0.9, labels: [{ id: 'guitar', confidence: 0.95 }] },
    { start: 2, end: 4, quality: 0.8, labels: [{ id: 'owl', confidence: 0.92 }] },
  ])
  click('分析画面 现场.mp4')
  await screen.findByText(/猫头鹰/)
  expect(screen.queryByText(/吉他/)).toBeNull()
  expect(screen.getByRole('button', { name: '跳转画面 现场.mp4 00:02.0' })).toBeTruthy()
})
