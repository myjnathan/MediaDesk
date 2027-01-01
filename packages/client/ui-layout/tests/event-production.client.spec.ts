import { expect,it } from 'vitest'
import * as plan from '../src/client/event-plan.ts'
const text='1\n00:00:00,500 --> 00:00:02,500\n主持人：怎样构图？\n\n2\n00:00:36,000 --> 00:00:39,000\n摄影师：给船头留一点水。'
it('M37 preserves a late quote, speaker and source',()=>{
  const rows=plan.parseCues(text,'A',42)
  expect(rows).toHaveLength(2)
  expect(rows[1]).toMatchObject({ speaker:'摄影师',source:'A',start:36,end:39 })
  expect(plan.analyse(rows).highlights.length).toBeGreaterThan(0)
})
it('M37 rejects overrun and reverse timecodes',()=>{
  expect(()=>plan.parseCues(text,'B',33)).toThrow()
  expect(()=>plan.parseCues(text.replace('39,000','35,000'),'B',42)).toThrow()
})
it('M40 uses edit order and recalculates the subtitle clock',()=>{
  const result=plan.edition('湖面',plan.parseCues(text,'A',42).reverse())
  expect(result.srt).toContain('00:00:03,000 --> 00:00:05,000')
  expect(result.srt.indexOf('船头')).toBeLessThan(result.srt.indexOf('构图'))
  for(const key of ['radio','red','douyin','article','cover'] as const)expect(result[key].trim()).toBeTruthy()
  expect(result.radio).toContain('船头')
})
it('M41 confines filenames to the producer sheet and preserves the mix order',()=>{
  const selected=plan.parseCues(text,'private-take.wav',42).reverse()
  const draft=plan.edition('练习',selected)
  expect(draft.radio.indexOf('船头')).toBeLessThan(draft.radio.indexOf('构图'))
  expect(draft.radio).toContain('private-take.wav')
  for(const field of [draft.red,draft.article,draft.douyin,draft.cover])expect(field).not.toContain('private-take.wav')
})
