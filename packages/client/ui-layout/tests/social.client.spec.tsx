// @vitest-environment jsdom
import { cleanup, fireEvent, render, waitFor, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { CreatorSites, Publish } from '../src/client/Publish.tsx'
import { derivative, examples, persist, readShelf, reviseWork, selectWork, type Work } from '../src/client/studio-store.ts'

afterEach(() => {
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

it('keeps ordered Douyin images out of the video form and recovers a missing page before handoff', async () => {
  const files = Array.from({ length: 8 }, (_, index) => 'MediaDesk-11111111-1111-4111-8111-11111111111' + String(index) + '.png')
  const work: Work = { channel: '抖音', id: 'post', revisions: [
    { title: '八幅风景', body: '北风', tags: '#初冬', version: 1, reviewed: true, media: files },
  ] }
  const { stamp } = persist(examples(), { works: [work], current: work.id, stamp: '' })
  const bridge = vi.fn().mockResolvedValue({ kind: 'opened', message: '以官网为准' })
  let complete = false
  const media = vi.fn(async ({ op }: { op: string }) => {
    if (op === 'list') return { ok: true, files: files.slice(0, complete ? 8 : 7).map(file => ({ file, size: 100 })) }
    return { ok: op === 'reveal' }
  })
  vi.stubGlobal('mediaDeskPlatforms', bridge)
  vi.stubGlobal('mediaDeskMedia', media)
  const exit = vi.fn()
  const view = render(<Publish work={work} stamp={stamp} exit={exit} review={vi.fn()} materials={vi.fn()} />)
  expect(view.queryByText(/请选择一份 MP4/)).toBeNull()
  expect(view.queryByRole('button', { name: '打开并填稿' })).toBeNull()
  await view.findByText(/未找到 1 份副本/)
  const begin = view.getByRole('button', { name: '进入后台' }) as HTMLButtonElement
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
  expect(bridge.mock.calls).toEqual([[{ op: 'dashboard', platform: 'douyin' }]])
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
  const view = render(<Publish work={work} stamp={base.stamp} exit={vi.fn()} review={vi.fn()} materials={vi.fn()} />)
  await view.findByText(/96.00 MiB/)
  expect(media.mock.calls).toEqual([[{ op: 'list' }]])
  expect(view.getAllByRole('button', { name: /定位第 .* 张配图/ })).toHaveLength(8)
  const begin = view.getByRole('button', { name: '进入后台' }) as HTMLButtonElement
  expect(begin.disabled).toBe(false)
  persist(base, base)
  fireEvent.click(begin)
  await view.findByText(/作品已更新/)
  expect(bridge).not.toHaveBeenCalled()
})
