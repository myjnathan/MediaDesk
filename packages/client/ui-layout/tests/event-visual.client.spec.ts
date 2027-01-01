import { expect, it } from 'vitest'
import type { Cue } from '../src/client/event-plan.ts'
import {
  cueThemes,
  describeShot,
  labelName,
  matchShots,
  type VisualMatch,
  type VisualShot,
  type VisualSource,
} from '../src/client/event-visual.ts'

const cue = (id: string, start: number, end: number, text: string): Cue => ({
  id, source: '采访', start, end, text, speaker: '',
})

const shot = (start: number, end: number, quality: number,
  labels: { id: string; confidence: number }[]): VisualShot => ({ start, end, quality, labels })

it('T063 maps Chinese themes and rejects homonyms and negated phrases', () => {
  expect(cueThemes('枝头的猫头鹰和飞鸟')).toEqual(['bird'])
  expect(cueThemes('向日葵和玫瑰开在花海')).toEqual(['flower'])
  expect(cueThemes('海边的水面和湖泊')).toEqual(['water'])
  expect(cueThemes('山顶和远处山脉')).toEqual(['mountain'])
  expect(cueThemes('他弹吉他和钢琴')).toEqual(['instrument'])
  expect(cueThemes('鸟瞰全场')).toEqual([])
  expect(cueThemes('发布活动海报')).toEqual([])
  expect(cueThemes('这次活动花费不少')).toEqual([])
  expect(cueThemes('没拍到猫头鹰')).toEqual([])
  expect(cueThemes('不要用吉他')).toEqual([])
  expect(cueThemes('没拍到猫头鹰，但拍到了花')).toEqual(['flower'])
  expect(cueThemes('不要用吉他，只弹钢琴')).toEqual(['instrument'])
  expect(cueThemes('画面里有花也有山')).toEqual(['flower', 'mountain'])
})

it('T063 maps concrete Vision labels to Chinese names', () => {
  expect(labelName('owl')).toEqual({ theme: 'bird', name: '猫头鹰' })
  expect(labelName('sunflower')).toEqual({ theme: 'flower', name: '向日葵' })
  expect(labelName('sea')).toEqual({ theme: 'water', name: '海' })
  expect(labelName('mountain')).toEqual({ theme: 'mountain', name: '山' })
  expect(labelName('electric guitar')).toEqual({ theme: 'instrument', name: '电吉他' })
  expect(labelName('sky')).toBeUndefined()
})

it('T064 matches cues by theme, trims longer shots at midpoint, skips short and ignores filenames', () => {
  const sources: VisualSource[] = [{
    source: '钢琴.mp4',
    shots: [
      shot(5, 12, 0.8, [{ id: 'owl', confidence: 0.9 }]),
      shot(13, 13.5, 0.9, [{ id: 'owl', confidence: 0.95 }]),
      shot(14, 18, 0.8, [{ id: 'flower', confidence: 0.9 }]),
    ],
  }]
  const long = matchShots([cue('a', 10, 12, '去拍猫头鹰')], sources)
  expect(long).toHaveLength(1)
  expect(long[0]?.source).toBe('钢琴.mp4')
  expect(long[0]?.clipStart).toBeCloseTo(7.5, 5)
  expect(long[0]?.clipEnd).toBeCloseTo(9.5, 5)
  expect(long[0]?.reason).toContain('猫头鹰')
  expect(long[0]?.reason).toContain('画面')
  const shortOnly = matchShots([cue('b', 0, 2, '去拍猫头鹰')], [{
    source: '短.mp4', shots: [shot(1, 2, 0.8, [{ id: 'owl', confidence: 0.9 }])],
  }])
  expect(shortOnly).toEqual([])
  expect(matchShots([cue('c', 0, 2, '弹钢琴')], sources)).toEqual([])
})

it('T064 never reuses a shot, ranks by quality and confidence and rejects unrelated or low confidence labels', () => {
  const sources: VisualSource[] = [{
    source: 'bird.mp4',
    shots: [
      shot(10, 14, 0.3, [{ id: 'owl', confidence: 0.8 }]),
      shot(1, 5, 0.9, [{ id: 'owl', confidence: 0.7 }]),
      shot(20, 24, 0.9, [{ id: 'owl', confidence: 0.6 }]),
    ],
  }]
  const matches = matchShots([
    cue('q1', 0, 2, '猫头鹰'),
    cue('q2', 3, 5, '去看猫头鹰'),
    cue('q3', 6, 8, '花海'),
  ], sources)
  expect(matches.map((m: VisualMatch) => m.cueId)).toEqual(['q1', 'q2'])
  expect(matches[0]?.shot.start).toBe(1)
  expect(matches[1]?.shot.start).toBe(10)
  expect(new Set(matches.map((m: VisualMatch) => String(m.shot.start))).size).toBe(2)
})

it('T064 requires explicit matching specific labels and allows generic terms, synonyms and underscores', () => {
  const sources: VisualSource[] = [{
    source: '现场.mp4',
    shots: [
      shot(1, 5, 0.9, [
        { id: 'owl', confidence: 0.84 },
        { id: 'bird', confidence: 0.97 },
        { id: 'animal', confidence: 0.9 },
      ]),
      shot(6, 10, 0.9, [
        { id: 'sunflower', confidence: 0.9 },
        { id: 'flower', confidence: 0.97 },
      ]),
      shot(11, 15, 0.9, [
        { id: 'guitar', confidence: 0.9 },
        { id: 'musical_instrument', confidence: 0.97 },
      ]),
    ],
  }]
  expect(matchShots([cue('piano', 0, 2, '现在我们听一段钢琴。')], sources)).toEqual([])
  expect(matchShots([cue('parrot', 0, 2, '枝头的鹦鹉')], sources)).toEqual([])
  expect(matchShots([cue('rose', 0, 2, '闻一闻玫瑰花')], sources)).toEqual([])

  const bird = matchShots([cue('bird', 0, 2, '树上的鸟')], sources)
  expect(bird).toHaveLength(1)
  expect(bird[0]?.shot.start).toBe(1)
  expect(bird[0]?.label).toBe('鸟')
  const owl = matchShots([cue('owl', 0, 2, '树上的猫头鹰')], sources)
  expect(owl).toHaveLength(1)
  expect(owl[0]?.label).toBe('猫头鹰')

  const flower = matchShots([cue('flower', 0, 2, '路边的小花')], sources)
  expect(flower).toHaveLength(1)
  expect(flower[0]?.label).toBe('花')
  const sunflower = matchShots([cue('sunflower', 0, 2, '看向日葵')], sources)
  expect(sunflower).toHaveLength(1)
  expect(sunflower[0]?.label).toBe('向日葵')

  const instrument = matchShots([cue('instrument', 0, 2, '介绍乐器')], sources)
  expect(instrument).toHaveLength(1)
  expect(instrument[0]?.label).toBe('乐器')
  const guitar = matchShots([cue('guitar', 0, 2, '弹吉他')], sources)
  expect(guitar).toHaveLength(1)
  expect(guitar[0]?.label).toBe('吉他')

  const rose = matchShots([cue('rose-ok', 0, 2, '一朵玫瑰')], [{
    source: '玫瑰.mp4', shots: [shot(1, 5, 0.8, [{ id: 'rose', confidence: 0.9 }])],
  }])
  expect(rose).toHaveLength(1)
  expect(rose[0]?.label).toBe('玫瑰')
  const electric = matchShots([cue('electric', 0, 2, '来一段电吉他')], [{
    source: '电声.mp4', shots: [shot(1, 5, 0.8, [{ id: 'electric_guitar', confidence: 0.9 }])],
  }])
  expect(electric).toHaveLength(1)
  expect(electric[0]?.label).toBe('电吉他')

  expect(matchShots([cue('neg', 0, 2, '没有拍到鹦鹉，只看到猫头鹰')], sources)).toHaveLength(1)
  expect(matchShots([cue('neg-only', 0, 2, '不要弹钢琴')], sources)).toEqual([])
  expect(matchShots([cue('poster', 0, 2, '发布活动海报')], sources)).toEqual([])
})

it('T063 describes a shot reason with Chinese label and quality', () => {
  const described = describeShot(shot(1, 3, 0.8, [
    { id: 'owl', confidence: 0.92 },
    { id: 'bird', confidence: 0.8 },
    { id: 'sky', confidence: 0.7 },
  ]))
  expect(described).toContain('猫头鹰')
  expect(described).toContain('92')
  expect(described).toContain('80')
  expect(describeShot(shot(1, 3, 0.8, [{ id: 'sky', confidence: 0.9 }]))).toContain('未识别')
})
