/** Creator recommendations prepare a draft and do not request direct publication. */
import { expect, it } from 'vitest'
import { recommendationZh, recommendationEn } from '../src/client/recommendation-locales.ts'

it('offers eight scoped creator conversations with explicit confirmation', () => {
  expect(recommendationZh['recommend.dailyBrief.title']).toBe('今日选题')
  expect(recommendationEn['recommend.dailyBrief.title']).toBe('Today’s story ideas')
  const prompts = Object.entries(recommendationZh).filter(([id]) => id.endsWith('.prompt')).map(([, value]) => value)
  expect(prompts).toHaveLength(8)
  for (const text of prompts) {
    expect(text).toContain('确认')
    expect(text).toContain('不发布')
    expect(text).not.toMatch(/PR|GitHub|代码仓库|worktree|自动发送/)
  }
})
