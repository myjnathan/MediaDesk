// @vitest-environment jsdom
/** Studio actions remain scoped to one retained foreground Session. */
import type { ComponentProps } from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react'
import { StudioPrompt, StudioStop } from '../src/client/StudioPrompt.tsx'

afterEach(cleanup)
function fixture() {
  const row = { id: 'a', running: true, retainedBy: { mainView: 1 } }
  const state = { byId: { a: row, b: { ...row, id: 'b', retainedBy: { mainView: 0 } } } }
  const useSessions = (select: (state: unknown) => unknown) => select(state)
  const useSessionAccess = vi.fn(() => true)
  const append = vi.fn(() => true)
  const completed = vi.fn()
  const cancel = vi.fn(async () => {})
  let turn: number | undefined = 3
  const source = { subscribe: () => () => {}, getSnapshot: () => turn }
  const stop = { useSessions, useSessionAccess, cancel, conversation: 'a', current: () => source }
  const insert = { useSessions, useSessionAccess, append, completed, prompt: '剪辑请求', label: '加入草稿' }
  return {
    state, useSessionAccess, append, completed, cancel, source, setTurn: (n: number | undefined) => { turn = n },
    command: () => <StudioPrompt {...insert as unknown as ComponentProps<typeof StudioPrompt>} />,
    stop: () => <StudioStop {...stop as unknown as ComponentProps<typeof StudioStop>} />,
  }
}

it('requires a single retained conversation and permission before appending', () => {
  const f = fixture()
  const screen = render(f.command())
  const click = () => fireEvent.click(screen.getByRole('button'))
  click()
  expect(f.append).toHaveBeenCalledWith('a', '剪辑请求')
  expect(f.completed).toHaveBeenCalledWith(true)
  f.useSessionAccess.mockReturnValue(false)
  screen.rerender(f.command())
  click()
  f.state.byId.b.retainedBy.mainView = 1
  f.useSessionAccess.mockReturnValue(true)
  screen.rerender(f.command())
  click()
  expect(f.append).toHaveBeenCalledTimes(1)
})

it('only allows stop for a live, permitted foreground session and the same turn', async () => {
  const f = fixture()
  const screen = render(f.stop())
  f.setTurn(4)
  fireEvent.click(screen.getByRole('button'))
  expect(f.cancel).not.toHaveBeenCalled()
  screen.rerender(f.stop())
  fireEvent.click(screen.getByRole('button'))
  await waitFor(() => { expect(screen.getByRole('status').textContent).toContain('已请求停止') })
  expect(f.cancel).toHaveBeenCalledWith('a', f.source, 4)
  expect(f.cancel).toHaveBeenCalledTimes(1)
  f.setTurn(5)
  f.useSessionAccess.mockReturnValue(false)
  screen.rerender(f.stop())
  expect(screen.queryByRole('button')).toBeNull()
  f.useSessionAccess.mockReturnValue(true)
  f.state.byId.a.retainedBy.mainView = 0
  f.state.byId.b.retainedBy.mainView = 1
  screen.rerender(f.stop())
  expect(screen.queryByRole('button')).toBeNull()
})

it('does not imply successful cancellation on a connection error', async () => {
  const f = fixture()
  f.cancel.mockRejectedValueOnce(Error('unavailable'))
  const screen = render(f.stop())
  fireEvent.click(screen.getByRole('button'))
  await waitFor(() => { expect(screen.getByRole('status').textContent).toContain('未确认') })
  expect(f.cancel).toHaveBeenCalledTimes(1)
})
