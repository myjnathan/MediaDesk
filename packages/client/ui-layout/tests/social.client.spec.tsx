// @vitest-environment jsdom
import { File } from 'node:buffer'
import { webcrypto } from 'node:crypto'
import { cleanup, fireEvent, render, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { CreatorSites, Publish } from '../src/client/Publish.tsx'
import { derivative, examples, persist, readShelf, reviseWork, selectWork, type Work } from '../src/client/studio-store.ts'

// The local account directory and bytes are checked before any creator-site request.
function prepareBridge(dispatch: (payload: object) => unknown) {
  vi.stubGlobal('crypto', webcrypto)
  vi.stubGlobal('File', File)
  vi.stubGlobal('URL', class extends URL {
    static override createObjectURL() { return 'blob:preview' }
    static override revokeObjectURL() {}
  })
  vi.stubGlobal('mediaDeskPlatforms', (payload: { op: string }) => payload.op === 'accounts'
    ? Promise.resolve({ kind:'accounts', current:'default', options:[{ id:'default', name:'默认账号' }] })
    : dispatch(payload))
}
const binding = { account:'default', digest:expect.stringMatching(/^[a-f0-9]{64}$/) }
const dock = { id: expect.any(String), x: 400, y: 115, width: 600, height: 501 }
let size = new DOMRect(399.6,114.6,600.4,501.4)
beforeEach(() => {
  size = new DOMRect(399.6,114.6,600.4,501.4)
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
  vi.spyOn(HTMLElement.prototype,'getBoundingClientRect').mockImplementation(() => size)
})

afterEach(() => {
  vi.restoreAllMocks()
  cleanup()
  vi.unstubAllGlobals()
  localStorage.clear()
})

it('preserves the last readable domestic shelf when overseas drafts are saved and reopened', () => {
  const shelf = examples()
  const source = shelf.works[0]!
  const domestic = derivative(source, '公众号')
  const saved = persist(shelf, selectWork(shelf, reviseWork(domestic.work, domestic.text)))
  const prior = localStorage.getItem('mediadesk.shelf.v2')
  expect(prior).toContain('公众号')
  let current = saved
  for (const channel of ['TikTok', 'Instagram', 'YouTube'] as const) {
    const { work, text } = derivative(source, channel)
    current = persist(current, selectWork(current, reviseWork(work, { ...text, title: channel })))
    expect(localStorage.getItem('mediadesk.shelf.v2')).toBe(prior)
    expect(readShelf().works[0]).toMatchObject({ channel, revisions: [{ reviewed: false, title: channel }] })
  }
  expect(readShelf().works).toHaveLength(7)
})

it('keeps ten official destinations separate and never opens the system browser on entry', async () => {
  const bridge = vi.fn().mockResolvedValue({ kind: 'opened', message: '请在官网核对' })
  vi.stubGlobal('mediaDeskPlatforms', bridge)
  const view = render(<CreatorSites works={[]} />)
  expect(view.getAllByRole('button', { name: '进入后台' })).toHaveLength(10)
  expect(view.getAllByRole('button', { name: '用浏览器打开' })).toHaveLength(3)
  expect(bridge).not.toHaveBeenCalled()
  const target = within(view.getByRole('region', { name: 'YouTube后台' }))
  fireEvent.click(target.getByRole('button', { name: '进入后台' }))
  await target.findByText('请在官网核对')
  fireEvent.click(target.getByRole('button', { name: '用浏览器打开' }))
  await waitFor(() => expect(bridge.mock.calls).toEqual([[{ op: 'dashboard', platform: 'youtube' }], [{ op: 'browser', platform: 'youtube' }]]))
})

it('checks only on request and lets the author read recent H5 work after access is confirmed', async () => {
  const bridge = vi.fn()
    .mockResolvedValueOnce({ kind: 'station', state: 'missing' })
    .mockResolvedValueOnce({ kind: 'station', state: 'denied' })
    .mockResolvedValueOnce({ kind: 'station', state: 'ready', version: '1.2.3' })
    .mockResolvedValueOnce({ kind: 'station', state: 'works', version: '1.2.3', tasks: [{ title: '海边日出', status: '处理中' }] })
  vi.stubGlobal('mediaDeskPlatforms', bridge)
  const view = render(<CreatorSites works={[]} />)
  const station = within(view.getByRole('region', { name: '抖音小站' }))
  expect(bridge).not.toHaveBeenCalled()
  const check = station.getByRole('button', { name: '检测小站连接' })
  fireEvent.click(check)
  await station.findByText(/未找到抖音小站 CLI/)
  fireEvent.click(check)
  await station.findByText(/尚未开通/)
  expect(station.queryByRole('button', { name: '读取近期作品' })).toBeNull()
  fireEvent.click(check)
  const list = await station.findByRole('button', { name: '读取近期作品' })
  expect(bridge.mock.calls).toEqual(Array(3).fill([{ op: 'station-check', platform: 'douyin' }]))
  fireEvent.click(list)
  await station.findByText('海边日出')
  expect(bridge).toHaveBeenLastCalledWith({ op: 'station-list', platform: 'douyin' })
  expect(localStorage.length).toBe(0)
  view.unmount()
  const next = render(<CreatorSites works={[]} />)
  expect(next.queryByText('海边日出')).toBeNull()
  expect(bridge).toHaveBeenCalledTimes(4)
})

it('hands off ordered Douyin images only after rechecking a recovered page', async () => {
  const files = Array.from({ length: 8 }, (_, index) => 'MediaDesk-11111111-1111-4111-8111-11111111111' + String(index) + '.png')
  const work: Work = { channel: '抖音', id: 'post', revisions: [
    { title: '八幅风景', body: '北风', tags: '#初冬', version: 1, reviewed: true, media: files },
  ] }
  const { stamp } = persist(examples(), { works: [work], current: work.id, stamp: '' })
  const bridge = vi.fn().mockResolvedValue({ kind: 'opened', message: '以官网为准' })
  let complete = false
  const media = vi.fn(async ({ op }: { op: string }) => {
    if (op === 'list') return { ok: true, files: files.slice(0, complete ? 8 : 7).map(file => ({ file, size: 100 })) }
    return op === 'read' ? { ok:true, bytes:new Uint8Array([42]) } : { ok: op === 'reveal' }
  })
  prepareBridge(bridge)
  vi.stubGlobal('mediaDeskMedia', media)
  const exit = vi.fn()
  const view = render(<Publish work={work} stamp={stamp} exit={exit} materials={vi.fn()} />)
  expect(view.queryByText(/请选择一份 MP4/)).toBeNull()
  await view.findByText(/未找到 1 份副本/)
  const begin = view.getByRole('button', { name: '打开并填稿' }) as HTMLButtonElement
  expect(begin.disabled).toBe(true)
  expect(bridge).not.toHaveBeenCalled()
  complete = true
  fireEvent.click(view.getByRole('button', { name: '重新核对附件' }))
  await waitFor(() => expect(begin.disabled).toBe(false))
  const pictures = view.getAllByRole('button', { name: /定位第 .* 张配图/ })
  expect(pictures).toHaveLength(8)
  fireEvent.click(pictures[7]!)
  expect(media).toHaveBeenCalledWith({ op: 'reveal', file: files[7] })
  complete = false
  fireEvent.click(begin)
  await view.findByText(/未找到 1 份副本.*第 8 张/)
  expect(bridge).not.toHaveBeenCalled()
  complete = true
  fireEvent.click(view.getByRole('button', { name: '重新核对附件' }))
  await waitFor(() => expect(begin.disabled).toBe(false))
  fireEvent.click(begin)
  await view.findByText('以官网为准')
  expect(bridge.mock.calls).toEqual([[{ op: 'compose', platform: 'douyin', dock, binding, workId: 'post', version: 1,
    title: '八幅风景', body: '北风\n\n#初冬', files }]])
  fireEvent.click(view.getByRole('button', { name: '返回文案' }))
  expect(exit).toHaveBeenCalledOnce()
  expect(readShelf().works[0]).toEqual(work)
})

it('preserves the order of oversized albums without requesting all original bytes for thumbnails', async () => {
  const files = Array.from({ length: 8 }, (_, index) => 'MediaDesk-11111111-1111-4111-8111-11111111111' + String(index) + '.png')
  const work: Work = { channel: '抖音', id: 'post', revisions: [
    { title: '山水', body: '群山', tags: '', version: 1, reviewed: true, media: files },
  ] }
  const base = persist(examples(), { works: [work], current: work.id, stamp: '' })
  const bridge = vi.fn()
  const media = vi.fn(async () => ({ ok: true, files: files.map(file => ({ file, size: 12 * 1024 * 1024 })) }))
  vi.stubGlobal('mediaDeskPlatforms', bridge)
  vi.stubGlobal('mediaDeskMedia', media)
  const view = render(<Publish work={work} stamp={base.stamp} exit={vi.fn()} materials={vi.fn()} />)
  await view.findByText(/96.00 MiB/)
  expect((view.getByRole('button', { name: '打开并填稿' }) as HTMLButtonElement).disabled).toBe(true)
  expect(media.mock.calls).toEqual([[{ op: 'list' }]])
  expect(view.getAllByRole('button', { name: /定位第 .* 张配图/ })).toHaveLength(8)
  const begin = view.getByRole('button', { name: '进入后台' }) as HTMLButtonElement
  expect(begin.disabled).toBe(false)
  persist(base, base)
  fireEvent.click(begin)
  await view.findByText(/作品已更新/)
  expect(bridge).not.toHaveBeenCalled()
})

it.each([
  ['小红书', 'red', 'png'], ['小红书', 'red', 'mp4'], ['抖音', 'douyin', 'mp4'], ['快手', 'kuaishou', 'mp4'],
  ['视频号', 'channels', 'mp4'], ['哔哩哔哩', 'bilibili', 'mp4'], ['公众号', 'wechat', 'png'],
  ['TikTok', 'tiktok', 'mp4'], ['YouTube', 'youtube', 'mp4'], ['Instagram', 'instagram', 'png'], ['X 英文', 'x', 'png'],
] as const)('checks a saved %s draft with %s and %s before handing off, never submits', async (channel, platform, suffix) => {
  const file = 'MediaDesk-11111111-1111-4111-8111-111111111111.' + suffix
  const work: Work = { channel, id: 'post', revisions: [
    { title: '山间', body: '风景', tags: '#自然', version: 1, reviewed: false, media: [file] },
  ] }
  const { stamp } = persist(examples(), { works: [work], current: work.id, stamp: '' })
  const bridge = vi.fn().mockResolvedValueOnce({ kind: 'manual', message: '请登录后再试' })
    .mockResolvedValueOnce({ kind: 'handover', message: '请在官网核对' })
    .mockResolvedValue({ kind: 'opened', message: '' })
  prepareBridge(bridge)
  vi.stubGlobal('mediaDeskMedia', vi.fn().mockResolvedValue({ ok: true, bytes:new Uint8Array([42]), files: [{ file, size: 1000 }] }))
  const view = render(<Publish work={work} stamp={stamp} exit={vi.fn()} materials={vi.fn()} />)
  const start = view.getByRole('button', { name: '打开并填稿' }) as HTMLButtonElement
  await waitFor(() => expect(start.disabled).toBe(false))
  expect(bridge).not.toHaveBeenCalled()
  fireEvent.click(start)
  await view.findByText('请登录后再试')
  expect(bridge).toHaveBeenCalledOnce()
  fireEvent.click(view.getByRole('button', { name: ['red','douyin'].includes(platform) ? '自动填入当前稿' : '打开并填稿' }))
  await view.findByText('请在官网核对')
  expect(bridge.mock.calls).toEqual(Array(2).fill([{ op: 'compose', platform, ...(['red','douyin'].includes(platform) ? { dock, binding } : {}), files: [file], title: '山间',
    body: '风景\n\n#自然', workId: 'post', version: 1 }]))
  expect(view.queryByText(/已发布/)).toBeNull()
})

it('cannot dispatch if the revision changes during the final file check', async () => {
  const file = 'MediaDesk-11111111-1111-4111-8111-111111111111.png'
  const work: Work = { channel: '小红书', id: 'post', revisions: [
    { title: '山间', body: '风景', tags: '', version: 1, reviewed: true, media: [file] },
  ] }
  const shelf = persist(examples(), { works: [work], current: work.id, stamp: '' })
  const bridge = vi.fn()
  prepareBridge(bridge)
  const result = { ok: true, bytes:new Uint8Array([42]), files: [{ file, size: 100 }] }
  const media = vi.fn().mockResolvedValue(result)
  vi.stubGlobal('mediaDeskMedia', media)
  const view = render(<Publish work={work} stamp={shelf.stamp} exit={vi.fn()} materials={vi.fn()} />)
  const start = view.getByRole('button', { name: '打开并填稿' }) as HTMLButtonElement
  await waitFor(() => expect(start.disabled).toBe(false))
  fireEvent.click(start)
  persist(shelf, shelf)
  await view.findByText(/作品已更新/)
  expect(bridge).not.toHaveBeenCalled()
})

it.each([
  ['小红书', ''], ['抖音', ''], ['公众号', 'mp4'], ['YouTube', 'png'], ['快手', 'png'], ['视频号', 'png'],
  ['TikTok', 'png'], ['哔哩哔哩', 'png'], ['Instagram', ''],
] as const)('keeps the dashboard available without posting unsupported %s media (%s)', async (channel, suffix) => {
  const files = suffix ? ['MediaDesk-11111111-1111-4111-8111-111111111111.' + suffix] : []
  const work: Work = { channel, id: 'post', revisions: [
    { title: '日出', body: '山间', tags: '', version: 1, reviewed: true, media: files },
  ] }
  const { stamp } = persist(examples(), { works: [work], current: work.id, stamp: '' })
  const bridge = vi.fn().mockResolvedValue({ kind: 'opened', message: '核对账号' })
  vi.stubGlobal('mediaDeskPlatforms', bridge)
  vi.stubGlobal('mediaDeskMedia', vi.fn().mockResolvedValue({ ok: true, files: files.map(file => ({ file, size: 1 })) }))
  const view = render(<Publish work={work} stamp={stamp} exit={vi.fn()} materials={vi.fn()} />)
  if (files.length) await view.findByText(/1 KiB/)
  expect((view.getByRole('button', { name: '打开并填稿' }) as HTMLButtonElement).disabled).toBe(true)
  fireEvent.click(view.getByRole('button', { name: '进入后台' }))
  await view.findByText('核对账号')
  expect(bridge.mock.calls).toEqual([[{ op: 'dashboard', platform: expect.any(String), ...(['小红书','抖音'].includes(channel) ? { dock } : {}) }]])
})

it('opens a dashboard only in a measured slot, hides it under a dialog and asks before releasing the page', async () => {
  const bridge = vi.fn().mockResolvedValue({ kind: 'opened', message: '请核对账号' })
  vi.stubGlobal('mediaDeskPlatforms', bridge)
  const view = render(<CreatorSites works={[]} />)
  size = new DOMRect(20, 120, 100, 100)
  fireEvent.click(within(view.getByRole('region', { name: '小红书后台' })).getByRole('button', { name: '进入后台' }))
  expect(bridge).not.toHaveBeenCalled()
  size = new DOMRect(400,115,600,501)
  fireEvent(window, new Event('resize'))
  await view.findByText('请核对账号')
  expect(bridge).toHaveBeenCalledWith({ op: 'dashboard', platform: 'red', dock })
  const id = bridge.mock.calls[0]![0].dock.id
  const modal = document.createElement('dialog')
  modal.open = true
  document.body.append(modal)
  await waitFor(() => expect(bridge).toHaveBeenLastCalledWith({ op: 'dock-hide', platform: 'red', id }))
  modal.remove()
  await waitFor(() => expect(bridge).toHaveBeenLastCalledWith({ op: 'dock-resize', platform: 'red', dock: { ...dock, id } }))
  fireEvent.click(view.getByRole('button', { name: '关闭网页' }))
  expect(bridge).not.toHaveBeenCalledWith(expect.objectContaining({ op: 'dock-close' }))
  fireEvent.click(view.getByRole('button', { name: '确认关闭' }))
  await waitFor(() => expect(bridge).toHaveBeenCalledWith({ op: 'dock-close', platform: 'red', id }))
})

it('retains an outstanding official page across hide, focus and resize without recomposing', async () => {
  const file = 'MediaDesk-11111111-1111-4111-8111-111111111111.png'
  const work: Work = { channel: '小红书', id: 'post', revisions: [
    { title: '山间', body: '风景', tags: '', version: 1, reviewed: true, media: [file] },
  ] }
  const { stamp } = persist(examples(), { works: [work], current: work.id, stamp: '' })
  const bridge = vi.fn().mockResolvedValueOnce({ kind: 'handover', message: '已核对' })
    .mockResolvedValue({ kind: 'opened', message: '已打开' })
  prepareBridge(bridge)
  vi.stubGlobal('mediaDeskMedia', vi.fn().mockResolvedValue({ ok: true, bytes:new Uint8Array([42]), files: [{ file, size: 1000 }] }))
  const view = render(<div data-site-area=""><Publish work={work} stamp={stamp} exit={vi.fn()} materials={vi.fn()} /></div>)
  const click = (name: string) => fireEvent.click(view.getByRole('button', { name }))
  await waitFor(() => expect((view.getByRole('button', { name: '打开并填稿' }) as HTMLButtonElement).disabled).toBe(false))
  click('打开并填稿')
  await view.findByText('已核对')
  const id = bridge.mock.calls[0]![0].dock.id
  const area = view.container.firstElementChild!
  expect(area.hasAttribute('data-site-open')).toBe(true)
  size = new DOMRect(404, 115, 500, 400)
  fireEvent(window, new Event('resize'))
  expect(bridge).toHaveBeenLastCalledWith({ op:'dock-resize',platform:'red',dock:{ id,x:404,y:115,width:500,height:400 } })
  area.setAttribute('inert','')
  await waitFor(() => expect(bridge).toHaveBeenLastCalledWith({ op:'dock-hide',platform:'red',id }))
  area.removeAttribute('inert')
  await waitFor(() => expect(bridge).toHaveBeenLastCalledWith(expect.objectContaining({ op:'dock-resize' })))
  click('返回准备')
  expect(area.hasAttribute('data-site-open')).toBe(false)
  expect(bridge).toHaveBeenLastCalledWith({ op:'dock-hide',platform:'red',id })
  click('查看填稿页')
  await view.findByText('已打开')
  expect(bridge).toHaveBeenLastCalledWith({ op:'focus',platform:'red',dock:{ id:expect.any(String),x:404,y:115,width:500,height:400 } })
  expect(bridge.mock.calls.filter(([r]) => r.op === 'compose')).toHaveLength(1)
  expect(bridge.mock.calls.filter(([r]) => r.op === 'dock-close')).toHaveLength(0)
})

it('closes a loading dashboard, ignores a late result and immediately allows reopening', async () => {
  const slow = Promise.withResolvers<unknown>()
  const bridge = vi.fn().mockReturnValueOnce(slow.promise).mockResolvedValue({ kind: 'opened', message: '新页面' })
  vi.stubGlobal('mediaDeskPlatforms', bridge)
  const view = render(<CreatorSites works={[]} />)
  const red = () => within(view.getByRole('region', { name: '小红书后台' }))
  fireEvent.click(red().getByText('进入后台'))
  await waitFor(() => expect(bridge).toHaveBeenCalledOnce())
  fireEvent.click(red().getByText('关闭网页'))
  fireEvent.click(red().getByText('确认关闭'))
  fireEvent.click(await red().findByText('进入后台'))
  await red().findByText('新页面')
  slow.resolve({ kind: 'manual', message: '旧页面' })
  await slow.promise
  expect(red().queryByText('旧页面')).toBeNull()
  expect(bridge.mock.calls.map(([p]) => p.op)).toContain('dock-close')
})

it('creates and switches named accounts, then explicitly confirms the current shared account before clearing', async () => {
  const choices = [{ id: 'default', name: '默认账号' }, { id: 'project', name: '项目独立账号' }]
  const bridge = vi.fn(async ({ op, name, account }) => {
    if (op === 'account-create') choices.push({ id: 'new', name })
    if (op === 'clear') return { kind: 'cleared', message: '已清除网页数据' }
    return { kind: 'accounts', current: op === 'account-create' ? 'new' : account ?? 'default', options: choices }
  })
  vi.stubGlobal('mediaDeskPlatforms', bridge)
  const view = render(<CreatorSites works={[]} />)
  const red = within(view.getByRole('region', { name: '小红书后台' }))
  fireEvent.click(red.getByText('账号中心'))
  const field = await red.findByLabelText('账号备注')
  fireEvent.change(field, { target: { value: '山水' } })
  fireEvent.click(red.getByText('新增并使用'))
  await red.findByText(/当前.*山水/)
  fireEvent.click(red.getByRole('button', { name: '默认账号' }))
  await red.findByText(/当前.*默认账号/)
  expect(bridge).toHaveBeenCalledWith({ op: 'account-bind', platform: 'red', account: 'default', expected: 'new' })
  fireEvent.click(red.getByText('清除登录'))
  await red.findByText(/影响.*项目/)
  expect(bridge).not.toHaveBeenCalledWith(expect.objectContaining({ op: 'clear' }))
  fireEvent.click(red.getByText('确认清除'))
  await red.findByText('已清除网页数据')
  expect(bridge).toHaveBeenLastCalledWith({ op: 'clear', platform: 'red', account: 'default', confirmed: true })
})

it('shares a legacy login only after its owner names and confirms it', async () => {
  const bridge = vi.fn().mockResolvedValueOnce({
    kind: 'accounts', current: 'project', canShare: true, options: [{ id: 'project', name: '项目独立账号' }],
  }).mockResolvedValue({
    kind: 'accounts', current: 'alias', canShare: false, options: [{ id: 'alias', name: '旧账号' }],
  })
  vi.stubGlobal('mediaDeskPlatforms', bridge)
  const view = render(<CreatorSites works={[]} />)
  const red = within(view.getByRole('region', { name: '小红书后台' }))
  fireEvent.click(red.getByText('账号中心'))
  fireEvent.click(await red.findByText('将当前登录用于其他项目'))
  fireEvent.change(red.getByLabelText('共享备注'), { target: { value: '旧账号' } })
  expect(bridge).toHaveBeenCalledOnce()
  fireEvent.click(red.getByText('确认共享'))
  await red.findByText(/当前.*旧账号/)
  expect(bridge).toHaveBeenLastCalledWith({ platform: 'red', op: 'account-share', name: '旧账号', expected: 'project', confirmed: true })
  expect(red.queryByText('将当前登录用于其他项目')).toBeNull()
})

it('leaving an open editor during a retry file check never dispatches a second compose', async () => {
  const file = 'MediaDesk-11111111-1111-4111-8111-111111111111.png'
  const work: Work = { channel: '小红书', id: 'post', revisions: [
    { title: '山间', body: '风景', tags: '', version: 1, reviewed: true, media: [file] },
  ] }
  const { stamp } = persist(examples(), { works: [work], current: work.id, stamp: '' })
  const bridge = vi.fn().mockResolvedValue({ kind: 'manual', message: '请重试' })
  const files = { ok: true, bytes:new Uint8Array([42]), files: [{ file, size: 100 }] }
  const late = Promise.withResolvers<unknown>()
  let lists = 0
  const media = vi.fn(async ({ op }) => op === 'list' && ++lists === 3 ? late.promise : files)
  prepareBridge(bridge)
  vi.stubGlobal('mediaDeskMedia', media)
  const view = render(<Publish work={work} stamp={stamp} exit={vi.fn()} materials={vi.fn()} />)
  const click = (name: string) => fireEvent.click(view.getByRole('button', { name }))
  await waitFor(() => expect((view.getByRole('button', { name: '打开并填稿' }) as HTMLButtonElement).disabled).toBe(false))
  click('打开并填稿')
  await view.findByText('请重试')
  click('自动填入当前稿')
  expect(lists).toBe(3)
  click('返回准备')
  late.resolve(files)
  await waitFor(() => expect((view.getByText('打开并填稿') as HTMLButtonElement).disabled).toBe(false))
  expect(view.queryByText('关闭网页')).toBeNull()
  expect(bridge.mock.calls.filter(([r]) => r.op === 'compose')).toHaveLength(1)
})

it('M19 routes platform management back to preparation for only the matching work across ten channels', async () => {
  const { destinations } = await import('../src/client/PublishRules.ts')
  const prepare = vi.fn()
  const bridge = vi.fn().mockResolvedValue({ kind:'opened',message:'后台' })
  vi.stubGlobal('mediaDeskPlatforms',bridge)
  for (const channel of Object.keys(destinations) as Work['channel'][]) {
    const site = destinations[channel]
    const view = render(<CreatorSites works={[]} channel={channel} prepare={prepare}/>)
    const region = within(view.getByRole('region',{ name:site.name+'后台' }))
    fireEvent.click(region.getByRole('button',{ name:'进入后台' }))
    const go = await region.findByRole('button',{ name:'用当前稿准备填入' },{ timeout:550 })
    expect(view.getAllByRole('button',{ name:'用当前稿准备填入' })).toHaveLength(1)
    fireEvent.click(go)
    view.unmount()
  }
  expect(prepare).toHaveBeenCalledTimes(10)
  expect(bridge.mock.calls.every(([request])=>request.op==='dashboard'||request.op==='dock-hide')).toBe(true)
})
