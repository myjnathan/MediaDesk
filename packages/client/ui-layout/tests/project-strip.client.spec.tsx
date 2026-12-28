// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { ProjectStrip } from '../src/client/ProjectStrip.tsx'

afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.useRealTimers() })

const source = {
  ok: true, current: 'one', rows: [
    { id: 'default', name: '我的工作室' }, { id: 'one', name: '旧项目' }, { id: 'two', name: '远方的公园' },
  ],
}
const button = (name: string) => screen.getByRole('button', { name })

it('waits for this renderer’s own project identity before marking a row current', async () => {
  const reply = Promise.withResolvers<typeof source>()
  vi.stubGlobal('mediaDeskProjects', vi.fn().mockReturnValue(reply.promise))
  render(<ProjectStrip />)
  expect(screen.queryByRole('button', { current: true })).toBeNull()
  await act(async () => { reply.resolve(source) })
  expect(screen.getByRole('button', { current: true })).toBe(button('旧项目'))
})

it('keeps progress on the requested row until open settles and permits retry after failure', async () => {
  vi.useFakeTimers()
  const wait = Promise.withResolvers<{ ok: false; error: string }>()
  const projects = vi.fn().mockResolvedValueOnce(source).mockReturnValueOnce(wait.promise).mockResolvedValueOnce(source)
  vi.stubGlobal('mediaDeskProjects', projects)
  await act(async () => { render(<ProjectStrip />) })
  const target = button('远方的公园')
  fireEvent.click(target)
  expect(target.getAttribute('aria-busy')).toBe('true')
  expect(screen.getByRole('status').textContent).toContain('远方的公园')
  expect(screen.queryByRole('button', { name: /正在切换/ })).toBeNull()
  expect(button('旧项目').getAttribute('aria-current')).toBe('true')
  fireEvent.click(target)
  await act(async () => { await vi.advanceTimersByTimeAsync(6500) })
  expect(target.hasAttribute('disabled')).toBe(false)
  expect(screen.getByRole('status').textContent).toContain('远方的公园')
  expect(projects.mock.calls).toEqual([[{ op: 'list' }], [{ op: 'open', id: 'two' }]])
  await act(async () => { wait.resolve({ ok: false, error: '未能打开项目' }) })
  expect(screen.getByRole('button', { name: /未能打开项目/ })).toBeTruthy()
  expect(target.hasAttribute('disabled')).toBe(false)
  expect(target.hasAttribute('aria-busy')).toBe(false)
  await act(async () => { fireEvent.click(target) })
  expect(projects).toHaveBeenCalledTimes(3)
  expect(screen.queryByText(/未能打开项目/)).toBeNull()
})

it('keeps a retained page scoped to itself after a fast open, even if the reply describes the destination', async () => {
  const projects = vi.fn().mockResolvedValueOnce(source).mockResolvedValueOnce({ ...source, current: 'two' })
  vi.stubGlobal('mediaDeskProjects', projects)
  await act(async () => { render(<ProjectStrip session="原对话" />) })
  await act(async () => { fireEvent.click(button('远方的公园')) })
  expect(screen.getByRole('button', { current: true })).toBe(button('旧项目'))
  expect(button('原对话')).toBeTruthy()
  expect(screen.queryByText(/正在切换|正在打开|未能核实/)).toBeNull()
  expect(button('远方的公园').hasAttribute('disabled')).toBe(false)
})

it('refreshes a retained project when the assistant creates another without a window focus event', async () => {
  const reply = (name: string) => ({ ok: true, current:'default', rows:[{ id:'default',name:'我的工作室' },{ id:'two',name }] })
  const stale = Promise.withResolvers<ReturnType<typeof reply>>()
  const list = vi.fn().mockReturnValueOnce(stale.promise).mockResolvedValueOnce(reply('公园光影手记')).mockResolvedValueOnce(reply('光影新稿'))
  vi.stubGlobal('mediaDeskProjects',list)
  const view = render(<ProjectStrip />)
  const change = () => { window.dispatchEvent(new Event('mediadesk:projects-changed')) }
  await act(async () => { change() })
  expect(screen.getByRole('button',{ name:'公园光影手记' })).toBeTruthy()
  await act(async () => { change(); stale.resolve(reply('过时的项目名称')) })
  expect(screen.getByRole('button',{ name:'光影新稿' })).toBeTruthy()
  expect(screen.queryByRole('button',{ name:'过时的项目名称' })).toBeNull()
  view.unmount()
  change()
  expect(list).toHaveBeenCalledTimes(3)
})

it('moves feedback immediately, ignores stale failures and cancels a pending switch when clicking the active project', async () => {
  const first = Promise.withResolvers<{ ok: false; error: string }>()
  const next = Promise.withResolvers<typeof source>()
  const projects = vi.fn().mockResolvedValueOnce(source).mockReturnValueOnce(first.promise)
    .mockReturnValueOnce(next.promise).mockResolvedValue(source)
  vi.stubGlobal('mediaDeskProjects', projects)
  await act(async () => { render(<ProjectStrip />) })
  fireEvent.click(button('远方的公园'))
  fireEvent.click(button('我的工作室'))
  expect(screen.getByRole('status').textContent).toContain('我的工作室')
  expect(button('远方的公园').hasAttribute('aria-busy')).toBe(false)
  await act(async () => { first.resolve({ ok: false, error: '已过时' }) })
  expect(screen.queryByText(/已过时/)).toBeNull()
  expect(button('我的工作室').getAttribute('aria-busy')).toBe('true')
  await act(async () => { fireEvent.click(button('旧项目')) })
  expect(projects).toHaveBeenLastCalledWith({ op: 'open', id: 'one' })
  expect(screen.getByRole('status').textContent).toBe('')
  await act(async () => { next.resolve(source); fireEvent.click(button('旧项目')) })
  expect(projects).not.toHaveBeenCalledWith(expect.objectContaining({ op: 'show' }))
  expect(screen.getByRole('button', { current: true })).toBe(button('旧项目'))
})

it('allows a recent conversation to keep the source project during a background first draft', async () => {
  const projects = vi.fn().mockResolvedValueOnce({ ...source, opening: 'two' }).mockResolvedValue(source)
  vi.stubGlobal('mediaDeskProjects', projects)
  const recent = { renderSlot: () => <button type="button">最近的草稿</button> }
  await act(async () => { render(<ProjectStrip recent={recent} />) })
  expect(button('远方的公园').getAttribute('aria-busy')).toBe('true')
  await act(async () => { fireEvent.click(button('最近的草稿')) })
  expect(projects).toHaveBeenLastCalledWith({ op: 'open', id: 'one' })
  expect(screen.getByRole('status').textContent).toBe('')
  expect(button('最近的草稿')).toBeTruthy()
})

it('keeps progress for an approved project when an older manual selection fails', async () => {
  const first = Promise.withResolvers<{ ok: false; error: string }>()
  const projects = vi.fn().mockResolvedValueOnce(source).mockReturnValueOnce(first.promise)
    .mockResolvedValueOnce({ ...source, opening: 'default' })
  vi.stubGlobal('mediaDeskProjects', projects)
  await act(async () => { render(<ProjectStrip />) })
  fireEvent.click(button('远方的公园'))
  await act(async () => { window.dispatchEvent(new Event('mediadesk:projects-changed')) })
  await act(async () => { first.resolve({ ok: false, error: '较早请求失败' }) })
  expect(screen.queryByText(/较早请求失败/)).toBeNull()
  expect(screen.getByRole('status').textContent).toContain('我的工作室')
})

it('M12-W scopes the new conversation action to the retained project, even during a switch', async () => {
  const next = Promise.withResolvers<typeof source>()
  const projects = vi.fn().mockResolvedValueOnce(source).mockReturnValueOnce(next.promise).mockResolvedValue(source)
  vi.stubGlobal('mediaDeskProjects', projects)
  await act(async () => { render(<ProjectStrip session="当前笔记" />) })
  const current = screen.getByRole('group', { name: '旧项目' })
  fireEvent.click(button('远方的公园'))
  const start = button('新建对话')
  expect(current.contains(start)).toBe(true)
  await act(async () => { fireEvent.click(start) })
  expect(projects).toHaveBeenLastCalledWith({ op: 'open', id: 'one' })
  await act(async () => { next.resolve(source) })
  expect(screen.getByRole('group', { name: '旧项目' }).contains(button('当前笔记'))).toBe(true)
})
