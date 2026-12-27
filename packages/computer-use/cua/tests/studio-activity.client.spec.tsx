// @vitest-environment jsdom
/** The compact creator card reflects only confirmed live host observations. */
import type { ComponentProps } from 'react'
import { afterEach, expect, it } from 'vitest'
import { cleanup, render } from '@testing-library/react'
import { StudioActivity } from '../src/client/StudioActivity.tsx'

afterEach(cleanup)

it('does not infer success and suppresses stale activity on failed resources', () => {
  const value = [{ appId: 'a', appName: 'QuickTime Player', status: 'running', lastUsedAt: 420000 }]
  const ui = (status: string, expanded: boolean) => {
    const props = {
      conversation: 'test', stop: <button>接管</button>, expanded,
      useResource: (address: string) => {
        expect(address).toBe('dsh-resource://cua-session-apps/test')
        return { status, value }
      },
    }
    return <StudioActivity {...props as unknown as ComponentProps<typeof StudioActivity>} />
  }
  const screen = render(ui('live', false))
  expect(screen.getByRole('button').textContent).toBe('接管')
  expect(screen.container.textContent).toContain('QuickTime Player')
  screen.rerender(ui('failed', true))
  expect(screen.container.textContent).not.toContain('QuickTime Player')
  expect(screen.queryByRole('button')).toBeNull()
  value[0]!.status = 'done'
  screen.rerender(ui('live', true))
  expect(screen.container.textContent).toContain('当前空闲')
  expect(screen.container.textContent).not.toContain('剪辑完成')
  expect(screen.queryByRole('button')).toBeNull()
  screen.rerender(ui('live', false))
  expect(screen.container.textContent).toBe('')
})
