// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { ProjectStrip } from '../src/client/ProjectStrip.tsx'

afterEach(() => { cleanup(); vi.unstubAllGlobals() })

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
