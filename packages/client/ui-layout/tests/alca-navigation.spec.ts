// @vitest-environment node
/** Confirm the desktop workflow can visit drafts and stable versions independently. */
import { expect, it } from 'vitest'
import { draftCount, pages, workspaceView } from '../src/client/alca-navigation.ts'

it('M12-W routes each work area separately in creation order', () => {
  expect(pages).toEqual(['创作', '资料', '暂存作品', '作品', '运营日历', '任务'])
})

it('suspends media commands while another surface covers a retained draft', () => {
  const view = { operations: false, wide: false, native: false, preview: false }
  for (const owner of ['operations', 'wide', 'native', 'preview'] as const) {
    view[owner] = true
    expect(workspaceView('暂存作品', view)).toMatchObject({ page: undefined, mediaHidden: true })
    view[owner] = false
    expect(workspaceView('暂存作品', view)).toEqual({ page: '暂存作品', title: '暂存作品', mediaHidden: false })
  }
})

it('counts both sources of local drafts and withholds incomplete totals', () => {
  expect(draftCount(2, 1)).toBe(3)
  expect(draftCount(0, 0)).toBe(0)
  expect(draftCount(undefined, 1)).toBeUndefined()
  expect(draftCount(2, undefined)).toBeUndefined()
})
