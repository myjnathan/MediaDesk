import { expect,it } from 'vitest'
import { assess,route } from '../src/client/mission-plan.ts'
import { nextCaption } from '../src/client/finish-photo.ts'
import { weigh } from '../src/client/weigh-sources.ts'
import { subtitles } from '../src/client/lesson-film.ts'
import { evidenceFor,questions,metricText } from '../src/client/account-report.ts'
import { emptyBook } from '../src/client/edition-book.ts'
it('M31 runs local checks with explicit routing',()=>{
  expect(route('请给我剪一条视频')).toContain('剪映')
  expect(assess({ title:'湖',body:'',tags:'' },['a','a'])).toEqual(['缺正文','存在重复素材'])
})
it('M32 re-reads before continuation, blocks an empty caption',()=>{
  expect(nextCaption('')).toBe('')
  expect(nextCaption('靠右留白')).toMatch(/inspect.*caption/s)
})
it('M33 prevents duplicate sources inflating a lead and surfaces contrary evidence',()=>{
  const first={ name:'样本甲',note:'水鸟',vote:'A' as const }
  expect(weigh([first,first]).a).toBe(1)
  expect(weigh([first,{ ...first,vote:'B' }])).toMatchObject({ a:0,b:0,conflicts:['样本甲'] })
  expect(weigh([]).decision).toContain('不足')
})
it('M34 exports readable timed captions',()=>{
  expect(subtitles(['向左','向右'])).toContain('00:00:03,000 --> 00:00:06,000\n向右')
})
it('M35 does not manufacture feedback or count duplicate questions',()=>{
  expect(evidenceFor(emptyBook(),{ id:'p',channel:'抖音',revisions:[{ version:1,title:'',body:'',tags:'',reviewed:false }] },'learn')).toBeUndefined()
  expect(questions('真好\n如何拍照？\n如何拍照？')).toEqual(['如何拍照？'])
})

it('M35 keeps positive rates distinct from zero and partial completion distinct from all',()=>{
  expect(metricText(2/800*100)).toBe('0.25%')
  expect(metricText(0.0001)).toBe('<0.01%')
  expect(metricText(99.999)).toBe('>99.99%')
  expect(metricText(0)).toBe('0%')
  expect(metricText(100)).toBe('100%')
})
