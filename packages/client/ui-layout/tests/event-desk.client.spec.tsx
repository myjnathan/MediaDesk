// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { EventDesk } from '../src/client/EventDesk.tsx'

const bridge = vi.hoisted(() => ({
  inspect: vi.fn(async () => ({ duration: 45, audio: true, video: true, silences: [] })),
  transcribe: vi.fn(async (file: File) => '1\n00:00:31,000 --> 00:00:33,000\n湖面' + file.name + '\n'),
  render: vi.fn(async () => ({ name: '采访.wav', url: 'blob:out' })),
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
  expect(bridge.render).toHaveBeenLastCalledWith([b, a].map(file => ({ file, start: 31, end: 33 })), 'wav')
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
  const srt = '1\n00:00:01,000 --> 00:00:02,000\n问题\n\n2\n00:00:31,000 --> 00:00:33,000\n最关键的建议'
  for (const file of [wav, b]) {
    upload('导入 SRT · ' + file.name, Object.assign(new File([], '采访.srt'), { text: async () => srt }))
    await screen.findByLabelText('原话 ' + file.name + ' 00:31')
  }
  click('选入推荐重点')
  click('选入推荐重点')
  expect(screen.getAllByRole('checkbox', { checked: true })).toHaveLength(2)
  click('导出 MP4')
  await waitFor(() => {
    expect(bridge.render).toHaveBeenCalledWith([wav, b].map(file => ({ file, start: 31, end: 33 })), 'mp4')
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
    [unavailable, readable].map(file => ({ file, start: 31, end: 33 })), 'wav') })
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
