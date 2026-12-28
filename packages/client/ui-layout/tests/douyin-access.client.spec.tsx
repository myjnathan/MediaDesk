// @vitest-environment jsdom
/** The API status is independent of website logins and never grants a publish operation. */
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach,expect,it,vi } from 'vitest'
import { DouyinAccess } from '../src/client/DouyinAccess.tsx'
afterEach(()=>{cleanup();vi.unstubAllGlobals()})
it('does not initiate an external request on mount and supports explicit recovery', async () => {
  const bridge = vi.fn().mockResolvedValueOnce({ state:'supported' }).mockRejectedValueOnce(Error('secret'))
    .mockResolvedValue({ state:'ready',name:'创作测试' })
  vi.stubGlobal('mediaDeskDouyin',bridge)
  render(<DouyinAccess />)
  fireEvent.click(await screen.findByText('抖音开放平台 · 只读授权'))
  fireEvent.click(await screen.findByRole('button',{ name:'核对抖音授权' }))
  expect(await screen.findByText(/暂时无法/)).toBeTruthy()
  expect(screen.queryByText(/secret/)).toBeNull()
  fireEvent.click(screen.getByRole('button',{ name:'核对抖音授权' }))
  expect(await screen.findByText(/创作测试/)).toBeTruthy()
  expect(bridge.mock.calls).toEqual([['status'],['verify'],['verify']])
})
