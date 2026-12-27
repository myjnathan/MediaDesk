// @vitest-environment jsdom
/** An inventory read must never open a native page or check a shared account. */
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render } from '@testing-library/react'
import { StudioExtensions } from '../src/client/StudioExtensions.tsx'

afterEach(cleanup)

it('reports component availability independently from authorization, and retries a refused read', async () => {
  const navigate = vi.fn()
  const inventory = vi.fn()
    .mockResolvedValueOnce(undefined)
    .mockResolvedValueOnce([
      { name: '@deepseek-ai/dsh-feishu', availability: 'profile', installed: true, enabled: true },
      { name: '@deepseek-ai/dsh-wecom', availability: 'missing', installed: false, enabled: false },
      { name: '@deepseek-ai/dsh-dingtalk', availability: 'profile', installed: true, enabled: false },
      { name: '@deepseek-ai/dsh-linear', availability: 'installation', installed: false, enabled: true, failed: true },
      { name: 'unrelated-package', availability: 'installation', enabled: true },
    ])
  const fixture = { page: 'connectors' as const, close: navigate, openList: navigate, openBundle: navigate, inventory }
  const view = render(<StudioExtensions {...fixture} />)
  expect(view.queryByText('管理已安装插件')).toBeNull()
  expect(inventory).not.toHaveBeenCalled()
  fireEvent.click(view.getByRole('button', { name: '检查本机组件' }))
  expect((await view.findByRole('alert')).textContent).toContain('未知')
  fireEvent.click(view.getByRole('button', { name: '重试检查' }))
  expect(await view.findByText('组件已启用')).toBeTruthy()
  expect(view.getByText('组件未安装')).toBeTruthy()
  expect(view.getByText('已安装，未启用')).toBeTruthy()
  expect(view.getByText('组件异常')).toBeTruthy()
  expect(view.getAllByRole('listitem')).toHaveLength(7)
  expect(view.container.textContent).toContain('未检查账号')
  expect(view.container.textContent).not.toMatch(/已连接|已授权|unrelated-package|@deepseek-ai/)
  expect(navigate).not.toHaveBeenCalled()
  expect(inventory.mock.calls[0]?.[0]).toEqual([
    '@deepseek-ai/dsh-feishu', '@deepseek-ai/dsh-wecom', '@deepseek-ai/dsh-dingtalk',
    '@deepseek-ai/dsh-tencent-meeting', '@deepseek-ai/dsh-notion', '@deepseek-ai/dsh-tencent-docs', '@deepseek-ai/dsh-linear',
  ])
})
