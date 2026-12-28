import { expect, it } from 'vitest'
import { projectDraft } from '../src/client/studio-actions.ts'

it('retains the approved card order and excludes source workspace references', () => {
  const copy = { channel: '抖音', title: '提问', body: '受众关心的话题', tags: '#科普' }
  const cards = Array.from({ length: 12 }, (_, index) => '标题' + String(index) + '\n说明')
  expect(projectDraft({ ...copy, cards })).toEqual({ ...copy, cards })
  for (const extra of [{ cards: [...cards, '超限\n说明'] }, { cards: ['标题\n说明\n意外内容'] },
    { cards: [' \n说明'] }, { cards: ['标题\n\t说明'] }, { images: ['record.png'] },
    { media: ['source.png'] }, { paths: ['source.png'] }, { sessionId: 'old' }]) {
    expect(projectDraft({ ...copy, cards, ...extra })).toBeUndefined()
  }
})
