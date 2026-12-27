/** Tool names must remain unambiguous in the shared studio catalog. */
import { expect, it } from 'vitest'
import { missing, resolveTool, withKit, type Preferences } from '../src/client/creator-tools.ts'

it('rejects a second kit that presents the same name in search', () => {
  const state: Preferences = { kits: [{ id: 'old', name: '英文 X', enabled: true, steps: ['idea'] }], pinned: [], disabled: [], examples: false }
  expect(() => withKit(state, { id: 'new', name: '英文 ｘ ', enabled: true, steps: ['proof'] })).toThrow(/重复/)
})

it('requires the source again after a kit loses access', () => {
  const state: Preferences = { kits: [{ id: 'old', name: '自查', enabled: true, steps: ['check'], source: 'examples' }], pinned: [], disabled: [], examples: true }
  expect(resolveTool(state, 'old')?.note).toContain('摄影笔记')
  state.examples = false
  expect(missing(state, state.kits[0]!)).toEqual(['示例资料库'])
  expect(resolveTool(state, 'old')).toBeUndefined()
})

it('pins a kit to the same three-entry list as built-ins, and hides it on revocation', async () => {
  const { pinnedTools, pinTool } = await import('../src/client/creator-tools.ts')
  const state: Preferences = { kits: [{ id: 'old', name: '自查', enabled: true, steps: ['check'], source: 'examples' }], pinned: ['short', 'title'], disabled: [], examples: true }
  const pinned = pinTool(state, 'old')
  expect(pinnedTools(pinned)).toEqual(['short', 'title', 'old'])
  expect(() => pinTool(pinned, 'check')).toThrow(/固定/)
  expect(pinnedTools({ ...pinned, examples: false })).toEqual(['short', 'title'])
})
