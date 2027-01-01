/** Timeline history and validation are independent of the DOM and the encoder. */
import { expect, it } from 'vitest'
import { check, reorder, timeline, transition, type Plan } from '../src/client/studio-cuts.ts'

const original = timeline(3)
const plan: Plan = { ...original.current, cuts: [{ start: '0.5', end: '1', speed: 1 }, { start: '1', end: '2', speed: 2 }] }

it('accounts for retiming, preserves source numbers and allows repeated cuts', () => {
  expect(check(plan, 3)).toEqual({ total: 1, reason: '', cuts: [{ start: 0.5, end: 1, speed: 1 }, { start: 1, end: 2, speed: 2 }] })
  const input = { ...plan, cuts: [...plan.cuts, ...plan.cuts] }
  expect(check(input, 3).total).toBe(2)
})

it('invalidates every export if even one cut is invalid or the edit exceeds ten minutes', () => {
  for (const patch of [{ start: '' }, { end: 'garbage' }, { end: '5' }, { speed: 4 }, { start: '2' }]) {
    const next = { ...plan, cuts: [...plan.cuts, { ...plan.cuts[1]!, ...patch }] }
    expect(check(next, 3).reason).toMatch(/片段 3/)
  }
  const long = timeline(600)
  expect(check({ ...plan, cuts: [...long.current.cuts, ...long.current.cuts] }, 600).reason).toMatch(/10 分钟/)
  expect(check({ ...plan, cuts: Array.from({ length: 9 }, () => ({ start: '0', end: '1', speed: 1 })) }, 3).reason).toMatch(/8/)
})

it('reorders without losing the source, supports undo, clears redo branches and bounds memory', () => {
  const changed = reorder(plan, 1, 0)
  expect(changed.cuts[0]?.speed).toBe(2)
  expect(reorder(changed, 2, 1)).toBe(changed)
  const history = transition(transition(original, plan), changed)
  const undo = transition(history, 'undo')
  expect(undo.current).toBe(plan)
  expect(transition(undo, 'redo').current).toBe(changed)
  const branch = transition(undo, { ...plan, mute: true })
  expect(transition(branch, 'redo')).toBe(branch)
  let many = history
  for (let i = 0; i < 100; i++) many = transition(many, plan)
  expect(many.undo.length).toBe(40)
})

it('keeps subtitles on the right source segment and blocks invalid lines before writing', () => {
  const caption = { text: '水面上的光', position: '顶部' as const, tone: '白色' as const }
  const cut = timeline(2).current.cuts[0]
  if (!cut) throw Error('missing cut')
  const next = reorder({ ...plan, cuts: [cut, { ...cut, caption }] }, 1, 0)
  expect(check(next, 3).cuts[0]?.caption).toEqual(caption)
  expect(check(next, 3).cuts[1]?.caption).toBeUndefined()
  for (const text of ['12345678901234567', 'a\nb\nc', 'hello\n ', '<html>']) {
    expect(check({ ...plan, cuts: [{ ...cut, caption: { ...caption, text } }] }, 3).reason).toContain('字幕')
  }
})

it('locates a rushed caption after retiming without rejecting export',()=>{
  const cuts=[...plan.cuts,{ start:'2',end:'3',speed:2,caption:{ text:'看船头的方向再决定留白',tone:'白色' as const,position:'底部' as const } }]
  const result=check({ ...plan,cuts },3)
  expect(result.reason).toBe('')
  expect(result.rushed).toEqual([3])
  expect(check({ ...plan,cuts:cuts.map(c=>({ ...c,speed:0.5 })) },3).rushed).toBeUndefined()
})
