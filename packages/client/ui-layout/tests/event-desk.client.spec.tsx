// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { EventDesk } from '../src/client/EventDesk.tsx'
import type { ChannelHint, SpeakerHint } from '../src/client/event-bridge.ts'

const bridge = vi.hoisted(() => ({
  inspect: vi.fn(async () => ({ duration: 45, audio: true, video: true, silences: [] })),
  transcribe: vi.fn(async (file: File, _requestId?: string) => '1\n00:00:31,000 --> 00:00:33,000\n湖面' + file.name + '\n'),
  render: vi.fn(async (_clips: unknown, _format: 'mp4' | 'wav' | 'mp3', _requestId?: string) => ({ name: '采访.wav', url: 'blob:out' })),
  scenes: vi.fn(async (_file: File, _requestId?: string) => [2, 4]),
  visual: vi.fn(async () => []),
  frame: vi.fn(async (_file: unknown, _time: number) => new Uint8Array([0xff, 0xd8, 0xff, 0xd9])),
  frameAvailable: vi.fn(() => false),
  align: vi.fn(async (): Promise<SpeakerHint[]> => []),
  channels: vi.fn(async (): Promise<ChannelHint[]> => []),
  cancel: vi.fn(async () => true),
}))
vi.mock('../src/client/event-bridge.ts', () => bridge)
const revoke = vi.fn()
const draft = vi.fn()
const desk = (scope = 'lake') => <EventDesk scope={scope} onClose={vi.fn()} onDraft={draft} />
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
const upload = (label: string, ...files: File[]) =>
  fireEvent.change(screen.getByLabelText(label), { target: { files } })
const a = new File(['a'], '岸边.mp4', { type: 'video/mp4' })
const b = new File(['b'], '船上.mp4', { type: 'video/mp4' })
const photo = new File(['c'], '日出.jpg', { type: 'image/jpeg' })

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

async function prepare() {
  upload('添加素材', a, b, photo)
  for (const file of [a, b]) {
    fireEvent.click(await screen.findByRole('button', { name: '本机转写 ' + file.name }))
    await screen.findByDisplayValue('湖面' + file.name)
  }
  click('全选')
}

it('plays the second source at 31 s, reorders and undoes removal, retries a failed export', async () => {
  render(desk())
  await prepare()
  click('跳播 船上.mp4 00:31')
  expect(document.querySelectorAll('video')[1]?.currentTime).toBe(31)
  click('上移第 2 段')
  click('移除第 1 段')
  click('撤销')
  bridge.render.mockRejectedValueOnce(Error('磁盘不足'))
  click('导出 WAV')
  await screen.findByText(/磁盘不足/)
  click('导出 WAV')
  await screen.findByRole('link', { name: /采访.wav/ })
  expect(bridge.render).toHaveBeenLastCalledWith([b, a].map(file => ({ file, start: 31, end: 33 })), 'wav', expect.any(String))
})

it('keeps separate edits, scopes and links only matching originals on reopen', async () => {
  const { rerender } = render(desk())
  await prepare()
  fireEvent.change(screen.getByLabelText('小红书稿'), { target: { value: '作者手改' } })
  expect(screen.getByLabelText('抖音稿')).not.toHaveProperty('value','作者手改')
  rerender(desk('other'))
  expect(screen.queryByDisplayValue('作者手改')).toBeNull()
  rerender(desk())
  expect(screen.getByDisplayValue('作者手改')).toBeTruthy()
  expect(screen.getByRole('button', { name: '导出 WAV' })).toHaveProperty('disabled', true)
  await screen.findByLabelText(a.name)
  await waitFor(() =>{  expect(screen.getByRole('button', { name: '导出 WAV' })).toHaveProperty('disabled', false) })
  click('转入小红书')
  expect(draft).toHaveBeenCalledWith('小红书', expect.any(String), '作者手改', [photo])
})

it('retains corrections on invalid subtitles, searches speakers and recovers from a failed handoff', async () => {
  render(desk())
  await prepare()
  fireEvent.change(screen.getByLabelText('说话人 岸边.mp4 00:31'), { target: { value: '主持人' } })
  fireEvent.change(screen.getByLabelText('原话 岸边.mp4 00:31'), { target: { value: '留一点水' } })
  upload('导入 SRT · 岸边.mp4', Object.assign(new File([], 'bad.srt'), { text: async () => 'bad' }))
  await screen.findByText(/时间码/)
  fireEvent.change(screen.getByLabelText('搜索全文'), { target: { value: '主持人' } })
  expect(screen.getByDisplayValue('留一点水')).toBeTruthy()
  expect(screen.queryByDisplayValue('湖面船上.mp4')).toBeNull()
  draft.mockRejectedValueOnce(Error('无法保存稿件'))
  click('转入小红书')
  await screen.findByText(/无法保存稿件/)
  click('转入小红书')
  await waitFor(() =>{  expect(screen.queryByText(/无法保存稿件/)).toBeNull() })
  expect(draft).toHaveBeenCalledTimes(2)
})

it('transfers only the rendered movie to Douyin and drops stale previews when correcting captions', async () => {
  render(desk())
  await prepare()
  bridge.render.mockResolvedValueOnce({ name: '采访.mp4', url: 'blob:movie' })
  vi.stubGlobal('fetch', vi.fn(async () => new Response('movie')))
  click('导出 MP4')
  await screen.findByRole('link', { name: /采访.mp4/ })
  click('转入抖音（含粗剪）')
  await waitFor(() =>{  expect(draft).toHaveBeenCalledWith('抖音', expect.any(String), expect.any(String), [],
    expect.objectContaining({ name: '采访.mp4', type: 'video/mp4' })) })
  fireEvent.change(screen.getByLabelText('原话 岸边.mp4 00:31'), { target: { value: '新字幕' } })
  expect(screen.queryByRole('link', { name: /采访.mp4/ })).toBeNull()
  expect(revoke).toHaveBeenCalledWith('blob:movie')
})

it('adds all suggested highlights once and keeps mixed audio and video available for export', async () => {
  render(desk())
  bridge.inspect.mockResolvedValueOnce({ video: false, audio: true, duration: 45, silences: [] })
  const wav = new File(['wave'], '问答.wav', { type: 'audio/wav' })
  upload('添加素材', wav, b)
  await screen.findByLabelText('问答.wav')
  const scripts: Record<string, string> = {
    [wav.name]: '1\n00:00:01,000 --> 00:00:02,000\n欢迎大家来到活动现场\n\n2\n00:00:31,000 --> 00:00:33,000\n先沿山脊走三百米再回头拍雾',
    [b.name]: '1\n00:00:01,000 --> 00:00:02,000\n喂喂，麦克风测试\n\n2\n00:00:31,000 --> 00:00:33,000\n把相机贴近水面拍倒影',
  }
  for (const file of [wav, b]) {
    upload('导入 SRT · ' + file.name, Object.assign(new File([], '采访.srt'), { text: async () => scripts[file.name] }))
    await screen.findByLabelText('原话 ' + file.name + ' 00:31')
  }
  click('选入推荐重点')
  click('选入推荐重点')
  expect(screen.getAllByRole('checkbox', { checked: true })).toHaveLength(2)
  click('导出 MP4')
  await waitFor(() => {
    expect(bridge.render).toHaveBeenCalledWith([wav, b].map(file => ({ file, start: 31, end: 33 })), 'mp4', expect.any(String))
  })
})

it('recovers readable originals on return, preserving the order and only asking for missing files', async () => {
  const { rerender } = render(desk('shore'))
  const readable = new File(['x'], '拍摄.mp4', { type: 'video/mp4' })
  const unavailable = new File(['y'], '遗失.mp4', { type: 'video/mp4' })
  Object.assign(readable, { slice: () => ({ arrayBuffer: async () => new ArrayBuffer(1) }) })
  Object.assign(unavailable, { slice: () => ({ arrayBuffer: async () => { throw Error('moved') } }) })
  upload('添加素材', readable, unavailable)
  for (const file of [readable, unavailable]) {
    fireEvent.click(await screen.findByRole('button', { name: '本机转写 ' + file.name }))
    await screen.findByDisplayValue('湖面' + file.name)
  }
  click('全选')
  click('上移第 2 段')
  fireEvent.change(screen.getByLabelText('公众号稿'), { target: { value: '人工修改' } })
  rerender(desk('elsewhere'))
  expect(screen.queryByDisplayValue('人工修改')).toBeNull()
  rerender(desk('shore'))
  await screen.findByLabelText(readable.name)
  expect(screen.queryByLabelText(unavailable.name)).toBeNull()
  expect(screen.getByDisplayValue('人工修改')).toBeTruthy()
  upload('重新关联原件', new File(['bad'], unavailable.name))
  await screen.findByText(/不匹配/)
  upload('重新关联原件', unavailable)
  await screen.findByLabelText(unavailable.name)
  click('导出 WAV')
  await waitFor(() => { expect(bridge.render).toHaveBeenCalledWith(
    [unavailable, readable].map(file => ({ file, start: 31, end: 33 })), 'wav', expect.any(String)) })
})

it('resumes a desktop media grant after a cold mount without reading the original into memory', async () => {
  const key = 'alca.event.1.cold'
  const url = '/_event/12345678-1234-1234-1234-123456789012'
  const source = { name: '采访.wav', size: 230400078, modified: 10, grant: 'only-here',
    media: { duration: 7200, audio: true, video: false, silences: [] }, cues: [] }
  localStorage.setItem(key, JSON.stringify({ title: '湖畔', sources: [source], edits: {}, order: [] }))
  const resume = vi.fn(async () => ({ ...source, url }))
  vi.stubGlobal('alcaEvent', { resume })
  render(desk('cold'))
  expect((await screen.findByLabelText(source.name)).getAttribute('src')).toBe(url)
  expect(resume).toHaveBeenCalledWith({ ticket: source.grant, scope: key })
})

it('does not substitute an identically named replacement after undo and return', async () => {
  const { rerender } = render(desk('undo-photo'))
  const pic = (text: string) => new File([text], '现场.jpg', { type: 'image/jpeg', lastModified: 10 })
  const first = pic('a')
  const second = pic('b')
  URL.createObjectURL = vi.fn(file => file === first ? 'blob:first' : 'blob:second')
  upload('添加素材', first)
  await screen.findByAltText(first.name)
  click('移除照片')
  upload('添加素材', second)
  await screen.findByAltText(second.name)
  click('撤销')
  click('撤销')
  expect(screen.getByAltText(first.name).getAttribute('src')).toBe('blob:first')
  rerender(desk('other-photo'))
  rerender(desk('undo-photo'))
  expect((await screen.findByAltText(first.name)).getAttribute('src')).toBe('blob:first')
})

function deferred() {
  let resolve: (value: number[]) => void = () => {}
  const promise = new Promise<number[]>((r) => { resolve = r })
  return { promise, resolve }
}

it('finds shot cuts on request, sorts unique timestamps and keeps manual edits', async () => {
  const play = vi.spyOn(HTMLMediaElement.prototype, 'play')
  render(desk())
  await prepare()
  fireEvent.change(screen.getByLabelText('小红书稿'), { target: { value: '作者手改' } })
  fireEvent.change(screen.getByLabelText('原话 岸边.mp4 00:31'), { target: { value: '保留手改' } })
  expect(bridge.scenes).not.toHaveBeenCalled()
  bridge.scenes.mockResolvedValueOnce([4, 2, 4, 2])
  click('找镜头 岸边.mp4')
  const jumps = await screen.findAllByRole('button', { name: /^跳转镜头 岸边\.mp4 / })
  expect(jumps.map(b => b.getAttribute('aria-label'))).toEqual([
    '跳转镜头 岸边.mp4 00:02.0',
    '跳转镜头 岸边.mp4 00:04.0',
  ])
  expect(bridge.scenes).toHaveBeenCalledWith(a, expect.any(String))
  click('跳转镜头 岸边.mp4 00:04.0')
  expect(screen.getByLabelText('岸边.mp4')).toHaveProperty('currentTime', 4)
  expect(play).toHaveBeenCalled()
  expect(screen.getByDisplayValue('作者手改')).toBeTruthy()
  expect(screen.getByDisplayValue('保留手改')).toBeTruthy()
  bridge.scenes.mockResolvedValueOnce([2])
  click('找镜头 船上.mp4')
  await screen.findByRole('button', { name: '跳转镜头 船上.mp4 00:02.0' })
  expect(bridge.scenes).toHaveBeenLastCalledWith(b, expect.any(String))
  expect(screen.getByRole('button', { name: '跳转镜头 岸边.mp4 00:02.0' })).toBeTruthy()
})

it('offers no shot search for audio-only sources', async () => {
  render(desk())
  bridge.inspect.mockResolvedValueOnce({ video: false, audio: true, duration: 45, silences: [] })
  const wav = new File(['wave'], '问答.wav', { type: 'audio/wav' })
  upload('添加素材', wav, b)
  await screen.findByLabelText('问答.wav')
  await screen.findByLabelText('船上.mp4')
  expect(screen.queryByRole('button', { name: '找镜头 问答.wav' })).toBeNull()
  expect(screen.getByRole('button', { name: '找镜头 船上.mp4' })).toBeTruthy()
  expect(bridge.scenes).not.toHaveBeenCalled()
})

it('shows empty and error states and retries a shot search', async () => {
  render(desk('states'))
  upload('添加素材', a)
  await screen.findByLabelText('岸边.mp4')
  bridge.scenes.mockResolvedValueOnce([])
  click('找镜头 岸边.mp4')
  await screen.findByText('未找到明显切换。')
  bridge.scenes.mockRejectedValueOnce(Error('分析失败'))
  click('找镜头 岸边.mp4')
  await waitFor(() => { expect(screen.getByRole('alert').textContent).toMatch(/分析失败/) })
  expect(screen.queryByText('未找到明显切换。')).toBeNull()
  expect(screen.getByRole('button', { name: '找镜头 岸边.mp4' })).toHaveProperty('disabled', false)
  bridge.scenes.mockResolvedValueOnce([2])
  click('找镜头 岸边.mp4')
  await screen.findByRole('button', { name: '跳转镜头 岸边.mp4 00:02.0' })
  expect(screen.queryByRole('alert')).toBeNull()
  expect(screen.queryByText(/分析失败/)).toBeNull()
})

it('disables shot search for a missing linked source', async () => {
  const key = 'alca.event.1.missing-video'
  const source = { binding: 'gone', name: '遗失.mp4', size: 10, modified: 10,
    media: { duration: 45, audio: true, video: true, silences: [] }, cues: [] }
  localStorage.setItem(key, JSON.stringify({ title: '现场', sources: [source], order: [], edits: {} }))
  render(desk('missing-video'))
  await screen.findByLabelText('重新关联原件')
  const button = screen.getByRole('button', { name: '找镜头 遗失.mp4' })
  expect(button).toHaveProperty('disabled', true)
  expect(bridge.scenes).not.toHaveBeenCalled()
})

it('blocks overlapping searches and drops late results for replaced or switched sources', async () => {
  const first = deferred()
  bridge.scenes.mockReturnValueOnce(first.promise)
  const { rerender } = render(desk('race'))
  upload('添加素材', a, b)
  await screen.findByLabelText('岸边.mp4')
  await screen.findByLabelText('船上.mp4')
  click('找镜头 岸边.mp4')
  const button = screen.getByRole('button', { name: '找镜头 岸边.mp4' })
  await waitFor(() => { expect(button).toHaveProperty('disabled', true) })
  expect(screen.getByText('正在找镜头…')).toBeTruthy()
  fireEvent.click(button)
  expect(bridge.scenes).toHaveBeenCalledTimes(1)
  click('移除素材 岸边.mp4')
  upload('添加素材', new File(['z'], '岸边.mp4', { type: 'video/mp4' }))
  await screen.findByLabelText('岸边.mp4')
  first.resolve([2, 4])
  await waitFor(() => { expect(screen.queryByText('正在找镜头…')).toBeNull() })
  expect(screen.queryByRole('button', { name: /^跳转镜头 岸边/ })).toBeNull()
  expect(screen.getByRole('button', { name: '找镜头 岸边.mp4' })).toHaveProperty('disabled', false)
  const second = deferred()
  bridge.scenes.mockReturnValueOnce(second.promise)
  click('找镜头 船上.mp4')
  await waitFor(() => { expect(screen.getByRole('button', { name: '找镜头 船上.mp4' })).toHaveProperty('disabled', true) })
  rerender(desk('other-race'))
  second.resolve([5])
  await waitFor(() => { expect(bridge.scenes).toHaveBeenCalledTimes(2) })
  rerender(desk('race'))
  await screen.findByLabelText('船上.mp4')
  expect(screen.queryByRole('button', { name: /^跳转镜头 船上/ })).toBeNull()
  expect(screen.getByRole('button', { name: '找镜头 船上.mp4' })).toHaveProperty('disabled', false)
})

it('rounds scene timestamps to tenths without float truncation', async () => {
  render(desk('round'))
  upload('添加素材', a)
  await screen.findByLabelText('岸边.mp4')
  bridge.scenes.mockResolvedValueOnce([1.4])
  click('找镜头 岸边.mp4')
  await screen.findByRole('button', { name: '跳转镜头 岸边.mp4 00:01.4' })
})

it('clears stale loading state when a source is removed mid-search and restored by undo', async () => {
  const pending = deferred()
  bridge.scenes.mockReturnValueOnce(pending.promise)
  render(desk('undo-scan'))
  upload('添加素材', a)
  await screen.findByLabelText('岸边.mp4')
  click('找镜头 岸边.mp4')
  await screen.findByText('正在找镜头…')
  click('移除素材 岸边.mp4')
  pending.resolve([2])
  await waitFor(() => { expect(bridge.scenes).toHaveBeenCalledTimes(1) })
  click('撤销')
  await screen.findByLabelText('岸边.mp4')
  expect(screen.queryByText('正在找镜头…')).toBeNull()
  expect(screen.getByRole('button', { name: '找镜头 岸边.mp4' })).toHaveProperty('disabled', false)
  bridge.scenes.mockResolvedValueOnce([3])
  click('找镜头 岸边.mp4')
  await screen.findByRole('button', { name: '跳转镜头 岸边.mp4 00:03.0' })
})

it('finds shots for a restored desktop ticket without loading the file', async () => {
  const key = 'alca.event.1.cold-video'
  const url = '/_event/12345678-1234-1234-1234-123456789012'
  const source = { binding: 'cold', name: '采访.mp4', size: 230400078, modified: 10, grant: 'only-here',
    media: { duration: 7200, audio: true, video: true, silences: [] }, cues: [] }
  localStorage.setItem(key, JSON.stringify({ title: '湖畔', sources: [source], edits: {}, order: [] }))
  const resume = vi.fn(async () => ({ ...source, url }))
  vi.stubGlobal('alcaEvent', { resume })
  render(desk('cold-video'))
  await screen.findByLabelText(source.name)
  bridge.scenes.mockResolvedValueOnce([120])
  click('找镜头 采访.mp4')
  await screen.findByRole('button', { name: '跳转镜头 采访.mp4 02:00.0' })
  expect(bridge.scenes).toHaveBeenCalledWith({ ticket: source.grant, scope: key }, expect.any(String))
})

function deferredHints<T>() {
  let resolve: (value: T) => void = () => {}
  const promise = new Promise<T>((r) => { resolve = r })
  return { promise, resolve }
}

const cueId = (source: string, index = 0) => JSON.stringify([source, index])
const rttmText = (name: string, start = 31, duration = 2, speaker = 'A') =>
  `SPEAKER ${name} 1 ${start} ${duration} <NA> <NA> ${speaker} <NA> <NA>`
const rttmFile = (text: string) =>
  Object.assign(new File([text], '标注.rttm', { type: 'text/plain' }), { text: async () => text })

it('aligns RTTM, adopts the anonymous suggestion into a blank speaker and undoes once', async () => {
  render(desk('rttm'))
  await prepare()
  const id = cueId(a.name)
  const text = rttmText(a.name)
  bridge.align.mockResolvedValueOnce([{ cueId: id, speaker: '发言人 1' }])
  upload('导入 RTTM · ' + a.name, rttmFile(text))
  await screen.findByRole('button', { name: '采用建议 岸边.mp4 00:31' })
  expect(bridge.align).toHaveBeenCalledWith(a, text, [{ id, start: 31, end: 33 }], expect.any(String))
  expect(screen.getByText('建议：发言人 1')).toBeTruthy()
  click('采用建议 岸边.mp4 00:31')
  expect(screen.getByLabelText('说话人 岸边.mp4 00:31')).toHaveProperty('value', '发言人 1')
  expect(screen.queryByRole('button', { name: '采用建议 岸边.mp4 00:31' })).toBeNull()
  click('撤销')
  expect(screen.getByLabelText('说话人 岸边.mp4 00:31')).toHaveProperty('value', '')
  expect(await screen.findByRole('button', { name: '采用建议 岸边.mp4 00:31' })).toBeTruthy()
})

it('does not block manual edits during RTTM analysis and protects manual input or clearing', async () => {
  const pending = deferredHints<{ cueId: string; speaker: string }[]>()
  bridge.align.mockReturnValueOnce(pending.promise)
  render(desk('rttm-manual'))
  await prepare()
  const text = rttmText(a.name)
  upload('导入 RTTM · ' + a.name, rttmFile(text))
  await screen.findByText('正在对齐说话人…')
  expect(screen.getByLabelText('说话人 岸边.mp4 00:31')).toHaveProperty('disabled', false)
  expect(screen.getByLabelText('原话 岸边.mp4 00:31')).toHaveProperty('disabled', false)
  fireEvent.change(screen.getByLabelText('说话人 岸边.mp4 00:31'), { target: { value: '手写' } })
  fireEvent.change(screen.getByLabelText('说话人 岸边.mp4 00:31'), { target: { value: '' } })
  pending.resolve([{ cueId: cueId(a.name), speaker: '发言人 1' }])
  await waitFor(() => { expect(screen.queryByText('正在对齐说话人…')).toBeNull() })
  expect(screen.getByLabelText('说话人 岸边.mp4 00:31')).toHaveProperty('value', '')
  expect(screen.queryByRole('button', { name: '采用建议 岸边.mp4 00:31' })).toBeNull()
})

it('drops a suggestion after the original line is edited and keeps the manual text', async () => {
  render(desk('rttm-text'))
  await prepare()
  bridge.align.mockResolvedValueOnce([{ cueId: cueId(a.name), speaker: '发言人 1' }])
  upload('导入 RTTM · ' + a.name, rttmFile(rttmText(a.name)))
  await screen.findByRole('button', { name: '采用建议 岸边.mp4 00:31' })
  fireEvent.change(screen.getByLabelText('原话 岸边.mp4 00:31'), { target: { value: '改过的原话' } })
  expect(screen.queryByRole('button', { name: '采用建议 岸边.mp4 00:31' })).toBeNull()
  expect(screen.getByLabelText('原话 岸边.mp4 00:31')).toHaveProperty('value', '改过的原话')
})

it('bounds local RTTM reading and shows retryable desktop errors', async () => {
  render(desk('rttm-errors'))
  await prepare()
  let read = false
  const huge = Object.assign(new File([], 'huge.rttm'), {
    text: async () => { read = true; return '' },
  })
  Object.defineProperty(huge, 'size', { value: 1024 * 1024 + 1 })
  upload('导入 RTTM · ' + a.name, huge)
  await screen.findByText(/RTTM 文件过大/)
  expect(read).toBe(false)
  expect(bridge.align).not.toHaveBeenCalled()
  bridge.align.mockRejectedValueOnce(Error('RTTM 来源与原片不一致。'))
  upload('导入 RTTM · ' + a.name, rttmFile(rttmText('别的.mp4')))
  await waitFor(() => { expect(screen.getByRole('alert').textContent).toMatch(/来源/) })
  bridge.align.mockResolvedValueOnce([{ cueId: cueId(a.name), speaker: '发言人 1' }])
  upload('导入 RTTM · ' + a.name, rttmFile(rttmText(a.name)))
  await screen.findByRole('button', { name: '采用建议 岸边.mp4 00:31' })
  expect(screen.queryByRole('alert')).toBeNull()
})

it('suggests left or right mic on request, adopts and undoes, and retries a failed stereo check', async () => {
  render(desk('channels'))
  await prepare()
  bridge.channels.mockRejectedValueOnce(Error('原片不是双声道，无法辨别左右麦。'))
  click('辨别左右麦 岸边.mp4')
  await waitFor(() => { expect(screen.getByRole('alert').textContent).toMatch(/双声道/) })
  expect(bridge.channels).toHaveBeenCalledWith(a, [{ id: cueId(a.name), start: 31, end: 33 }], expect.any(String))
  bridge.channels.mockResolvedValueOnce([{ cueId: cueId(a.name), side: 'left' }])
  click('辨别左右麦 岸边.mp4')
  await screen.findByRole('button', { name: '采用建议 岸边.mp4 00:31' })
  expect(screen.getByText('建议：左麦')).toBeTruthy()
  expect(screen.queryByRole('alert')).toBeNull()
  click('采用建议 岸边.mp4 00:31')
  expect(screen.getByLabelText('说话人 岸边.mp4 00:31')).toHaveProperty('value', '左麦')
  click('撤销')
  expect(screen.getByLabelText('说话人 岸边.mp4 00:31')).toHaveProperty('value', '')
})

it('drops late speaker results after source replacement and scope switch, and restores loading', async () => {
  const pending = deferredHints<{ cueId: string; speaker: string }[]>()
  bridge.align.mockReturnValueOnce(pending.promise)
  const { rerender } = render(desk('speaker-race'))
  await prepare()
  upload('导入 RTTM · ' + a.name, rttmFile(rttmText(a.name)))
  await screen.findByText('正在对齐说话人…')
  click('移除素材 岸边.mp4')
  upload('添加素材', new File(['z'], '岸边.mp4', { type: 'video/mp4' }))
  pending.resolve([{ cueId: cueId(a.name), speaker: '发言人 1' }])
  await waitFor(() => { expect(screen.queryByText('正在对齐说话人…')).toBeNull() })
  expect(screen.queryByRole('button', { name: /^采用建议 岸边/ })).toBeNull()
  expect(screen.getByLabelText('导入 RTTM · 岸边.mp4')).toHaveProperty('disabled', false)

  const second = deferredHints<{ cueId: string; speaker: string }[]>()
  bridge.align.mockReturnValueOnce(second.promise)
  await screen.findByLabelText('船上.mp4')
  upload('导入 RTTM · ' + b.name, rttmFile(rttmText(b.name)))
  await screen.findByText('正在对齐说话人…')
  rerender(desk('speaker-race-other'))
  second.resolve([{ cueId: cueId(b.name), speaker: '发言人 1' }])
  await waitFor(() => { expect(bridge.align).toHaveBeenCalledTimes(2) })
  rerender(desk('speaker-race'))
  await screen.findByLabelText('船上.mp4')
  expect(screen.queryByRole('button', { name: /^采用建议 船上/ })).toBeNull()
  expect(screen.getByLabelText('导入 RTTM · 船上.mp4')).toHaveProperty('disabled', false)
})

it('keeps adopted speaker annotations on reopen without persisting pending suggestions', async () => {
  const key = 'alca.event.1.adopted'
  const source = { binding: 'kept', name: '采访.mp4', size: 10, modified: 10,
    media: { duration: 45, audio: true, video: true, silences: [] },
    cues: [{ id: cueId('采访.mp4'), source: '采访.mp4', start: 31, end: 33, text: '你好', speaker: '发言人 2' }] }
  localStorage.setItem(key, JSON.stringify({ title: '湖畔', sources: [source], edits: {}, order: [] }))
  render(desk('adopted'))
  const speaker = await screen.findByLabelText('说话人 采访.mp4 00:31')
  expect(speaker).toHaveProperty('value', '发言人 2')
  expect(screen.queryByRole('button', { name: /采用建议/ })).toBeNull()
  expect(bridge.align).not.toHaveBeenCalled()
})

const budgetSrt = '1\n00:00:00,000 --> 00:00:25,000\n湖面很平静\n\n2\n00:00:26,000 --> 00:00:28,000\n主持人：怎样拍雾？\n\n3\n00:00:29,000 --> 00:00:35,000\n摄影师：把相机的光圈调小，等雾散开再拍。'

async function loadBudget(scope = 'budget') {
  bridge.inspect.mockResolvedValueOnce({ video: false, audio: true, duration: 45, silences: [] })
  const wav = new File(['wave'], '预算.wav', { type: 'audio/wav' })
  render(desk(scope))
  upload('添加素材', wav)
  await screen.findByLabelText('预算.wav')
  upload('导入 SRT · 预算.wav', Object.assign(new File([], '采访.srt'), { text: async () => budgetSrt }))
  await screen.findByLabelText('原话 预算.wav 00:26')
  return wav
}

it('shows reasons, jumps to the answer, and budgets whole groups with a single undo', async () => {
  const play = vi.spyOn(HTMLMediaElement.prototype, 'play')
  await loadBudget()
  expect(screen.getAllByText(/完整问答/).length).toBeGreaterThanOrEqual(2)
  fireEvent.click(screen.getByLabelText('选入 预算.wav 00:00'))
  expect(screen.getByLabelText('选入 预算.wav 00:00')).toHaveProperty('checked', true)
  click('跳播 预算.wav 00:29')
  expect(document.querySelector('audio')?.currentTime).toBe(29)
  expect(play).toHaveBeenCalled()
  fireEvent.change(screen.getByLabelText('推荐总时长'), { target: { value: '30' } })
  click('选入推荐重点')
  expect(screen.getByLabelText('选入 预算.wav 00:26')).toHaveProperty('checked', false)
  expect(screen.getByLabelText('选入 预算.wav 00:29')).toHaveProperty('checked', false)
  expect(screen.getByText(/没有可追加的完整组/)).toBeTruthy()
  fireEvent.change(screen.getByLabelText('推荐总时长'), { target: { value: '60' } })
  click('选入推荐重点')
  expect(screen.getByLabelText('选入 预算.wav 00:26')).toHaveProperty('checked', true)
  expect(screen.getByLabelText('选入 预算.wav 00:29')).toHaveProperty('checked', true)
  expect(screen.getByText('3 段 · 00:33')).toBeTruthy()
  click('选入推荐重点')
  expect(screen.getAllByRole('checkbox', { checked: true })).toHaveLength(3)
  expect(screen.getByText('3 段 · 00:33')).toBeTruthy()
  click('撤销')
  expect(screen.getAllByRole('checkbox', { checked: true })).toHaveLength(1)
  expect(screen.getByText('1 段 · 00:25')).toBeTruthy()
})

it('keeps searched-out halves out of auto selection and allows manual selections past the budget', async () => {
  await loadBudget('budget-search')
  fireEvent.change(screen.getByLabelText('推荐总时长'), { target: { value: '30' } })
  fireEvent.change(screen.getByLabelText('搜索全文'), { target: { value: '怎样拍雾' } })
  expect(screen.getByDisplayValue('怎样拍雾？')).toBeTruthy()
  click('选入推荐重点')
  expect(screen.getByText('0 段 · 00:00')).toBeTruthy()
  fireEvent.change(screen.getByLabelText('搜索全文'), { target: { value: '' } })
  click('全选')
  expect(screen.getAllByRole('checkbox', { checked: true })).toHaveLength(3)
  expect(screen.getByText('3 段 · 00:33')).toBeTruthy()
  click('选入推荐重点')
  expect(screen.getByText(/手选已超过 30 秒，保持原状/)).toBeTruthy()
  expect(screen.getByText('3 段 · 00:33')).toBeTruthy()
})

it('re-evaluates local edits without changing selected cuts and keeps them after reopen', async () => {
  const key = 'alca.event.1.stage3-reopen'
  const source = { binding: 'kept', name: '采访.mp4', size: 10, modified: 10,
    media: { duration: 45, audio: true, video: true, silences: [] },
    cues: [
      { id: cueId('采访.mp4', 0), source: '采访.mp4', start: 31, end: 33, text: '今天雾很大', speaker: '' },
      { id: cueId('采访.mp4', 1), source: '采访.mp4', start: 34, end: 36, text: '先沿山脊走三百米再回头拍雾', speaker: '摄影师' },
    ] }
  localStorage.setItem(key, JSON.stringify({ title: '湖畔', sources: [source], edits: {}, order: [source.cues[1]!.id] }))
  render(desk('stage3-reopen'))
  expect(await screen.findByDisplayValue('先沿山脊走三百米再回头拍雾')).toBeTruthy()
  expect(screen.getAllByText(/现场行动/).length).toBeGreaterThan(0)
  expect(screen.getByLabelText('选入 采访.mp4 00:34')).toHaveProperty('checked', true)
  expect(screen.getByText('1 段 · 00:02')).toBeTruthy()
  fireEvent.change(screen.getByLabelText('原话 采访.mp4 00:34'), { target: { value: '欢迎大家来到活动现场' } })
  expect(screen.queryByText(/现场行动/)).toBeNull()
  expect(screen.getByLabelText('选入 采访.mp4 00:34')).toHaveProperty('checked', true)
  expect(screen.getByText('1 段 · 00:02')).toBeTruthy()
})

function pendingText() {
  let resolve: (value: string) => void = () => {}
  const promise = new Promise<string>((r) => { resolve = r })
  return { promise, resolve }
}

function pendingResult() {
  let resolve: (value: { name: string; url: string }) => void = () => {}
  const promise = new Promise<{ name: string; url: string }>((r) => { resolve = r })
  return { promise, resolve }
}


it('cancels transcription in flight, keeps manual edits and retries without a late overwrite', async () => {
  render(desk('cancel-transcribe'))
  upload('添加素材', a)
  await screen.findByLabelText('岸边.mp4')
  fireEvent.change(screen.getByLabelText('活动标题'), { target: { value: '保留标题' } })
  const pending = pendingText()
  bridge.transcribe.mockReturnValueOnce(pending.promise)
  click('本机转写 岸边.mp4')
  const cancelButton = await screen.findByRole('button', { name: '取消' })
  expect(cancelButton).toHaveProperty('disabled', false)
  expect(document.querySelector('fieldset')?.disabled).toBe(true)
  click('取消')
  await screen.findByText('已取消当前操作，已保留现有编辑。')
  expect(screen.queryByRole('button', { name: '取消' })).toBeNull()
  expect(document.querySelector('fieldset')?.disabled).toBe(false)
  expect(screen.getByLabelText('活动标题')).toHaveProperty('value', '保留标题')
  const requestId = vi.mocked(bridge.transcribe).mock.calls[0]?.[1]
  expect(requestId).toEqual(expect.any(String))
  expect(bridge.cancel).toHaveBeenCalledTimes(1)
  expect(bridge.cancel).toHaveBeenCalledWith(requestId)
  bridge.transcribe.mockResolvedValueOnce('1\n00:00:31,000 --> 00:00:33,000\n新字幕\n')
  click('本机转写 岸边.mp4')
  await screen.findByDisplayValue('新字幕')
  pending.resolve('1\n00:00:31,000 --> 00:00:33,000\n迟到字幕\n')
  await waitFor(() => { expect(bridge.transcribe).toHaveBeenCalledTimes(2) })
  expect(screen.queryByDisplayValue('迟到字幕')).toBeNull()
  expect(screen.getByDisplayValue('新字幕')).toBeTruthy()
})

it('cancels an export in flight, keeps the previous preview, cuts and hand edits, and retries', async () => {
  render(desk('cancel-export'))
  await prepare()
  fireEvent.change(screen.getByLabelText('小红书稿'), { target: { value: '手改保留' } })
  bridge.render.mockResolvedValueOnce({ name: '旧预览.wav', url: 'blob:old' })
  click('导出 WAV')
  await screen.findByRole('link', { name: /旧预览\.wav/ })
  const pending = pendingResult()
  bridge.render.mockReturnValueOnce(pending.promise)
  click('导出 WAV')
  await screen.findByRole('button', { name: '取消' })
  click('取消')
  await screen.findByText('已取消当前操作，已保留现有编辑。')
  expect(screen.getByRole('link', { name: /旧预览\.wav/ })).toBeTruthy()
  expect(screen.getByDisplayValue('手改保留')).toBeTruthy()
  expect(screen.getAllByRole('checkbox', { checked: true })).toHaveLength(2)
  const requestId = vi.mocked(bridge.render).mock.calls.at(-1)?.[2]
  expect(requestId).toEqual(expect.any(String))
  expect(bridge.cancel).toHaveBeenCalledWith(requestId)
  bridge.render.mockResolvedValueOnce({ name: '新预览.wav', url: 'blob:new' })
  click('导出 WAV')
  await screen.findByRole('link', { name: /新预览\.wav/ })
  pending.resolve({ name: '迟到.wav', url: 'blob:late' })
  await waitFor(() => { expect(revoke).toHaveBeenCalledWith('blob:late') })
  expect(screen.queryByRole('link', { name: /迟到\.wav/ })).toBeNull()
  expect(screen.getByRole('link', { name: /新预览\.wav/ })).toBeTruthy()
  expect(screen.getByDisplayValue('手改保留')).toBeTruthy()
})

it('cancels pending work on scope switch and unmount and ignores late results', async () => {
  const transcribing = pendingText()
  bridge.transcribe.mockReturnValueOnce(transcribing.promise)
  const { rerender } = render(desk('leave-cancel'))
  upload('添加素材', a)
  await screen.findByLabelText('岸边.mp4')
  click('本机转写 岸边.mp4')
  await screen.findByRole('button', { name: '取消' })
  const transcribeId = vi.mocked(bridge.transcribe).mock.calls.at(-1)?.[1]
  expect(transcribeId).toEqual(expect.any(String))
  rerender(desk('leave-other'))
  await waitFor(() => { expect(bridge.cancel).toHaveBeenCalledWith(transcribeId) })
  transcribing.resolve('1\n00:00:31,000 --> 00:00:33,000\n迟到字幕\n')
  await waitFor(() => { expect(bridge.transcribe).toHaveBeenCalledTimes(1) })
  rerender(desk('leave-cancel'))
  await screen.findByLabelText('岸边.mp4')
  expect(screen.queryByDisplayValue('迟到字幕')).toBeNull()

  const scanning = deferred()
  bridge.scenes.mockReturnValueOnce(scanning.promise)
  click('找镜头 岸边.mp4')
  await waitFor(() => { expect(bridge.scenes).toHaveBeenCalledTimes(1) })
  const scanId = vi.mocked(bridge.scenes).mock.calls.at(-1)?.[1]
  expect(scanId).toEqual(expect.any(String))
  cleanup()
  await waitFor(() => { expect(bridge.cancel).toHaveBeenCalledWith(scanId) })
  scanning.resolve([2, 4])
  await waitFor(() => { expect(bridge.scenes).toHaveBeenCalledTimes(1) })
})
