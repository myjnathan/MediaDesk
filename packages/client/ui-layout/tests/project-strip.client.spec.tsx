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
  fireEvent.click(button('我的工作室'))
  await act(async () => { await vi.advanceTimersByTimeAsync(6500) })
  expect(target.hasAttribute('disabled')).toBe(true)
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
