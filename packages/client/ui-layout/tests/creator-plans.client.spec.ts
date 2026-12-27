// @vitest-environment jsdom
/** Author-owned memory, valid plan bindings and recovery after storage errors. */
import { afterEach, expect, it, vi } from 'vitest'
import { act, cleanup, renderHook } from '@testing-library/react'
import { blank, matches, reference, today, useAgenda } from '../src/client/creator-plans.ts'
import { examples, reviseWork } from '../src/client/studio-store.ts'

const at = new Date(2026, 11, 26, 11, 30).getTime()
const one = { id: 'first', work: 'sample-0', title: '核对素材', version: 1, at, done: false }
const key = 'mediadesk.agenda.v1'
const author = { ...blank, name: '小北', subject: '摄影' }

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  localStorage.removeItem(key)
})

it('sorts through the end of the local day and excludes future days and finished tasks', () => {
  const prior = { ...one, id: 'prior', at: at - 100000000 }
  const next = { ...one, id: 'next', at: new Date(2026, 11, 27).getTime() }
  expect(today([next, one, prior, { ...one, done: true }], at)).toEqual([prior, one])
})

it('requires both the work and the pinned revision', () => {
  const work = examples().works[0]!
  expect(matches(one, work)).toBe(true)
  expect(matches(one, examples().works[1])).toBe(false)
  expect(matches(one, reviseWork(work, { ...work.revisions[0]!, title: '新标题' }))).toBe(false)
  expect(matches(one)).toBe(false)
})

it('stores only explicit fields for reference and preserves the plan on erasure', () => {
  const { result } = renderHook(useAgenda)
  const other = renderHook(useAgenda)
  act(() => { result.current.save({ memory: author, plans: [one] }) })
  expect(reference(other.result.current.state.memory)).toBe('怎么称呼你：小北\n创作方向：摄影')
  act(() => { result.current.save({ memory: null }) })
  expect(reference(other.result.current.state.memory)).toBe('')
  expect(other.result.current.state.plans).toEqual([one])
  expect(localStorage.getItem(key)).not.toContain('小北')
})

it('rejects invalid schedules, stale writes and full storage without changing visible state', () => {
  const { result } = renderHook(useAgenda)
  const old = result.current
  expect(() => { old.save({ plans: [{ ...one, at: Number.NaN }] }) }).toThrow()
  expect(() => { old.save({ plans: [one, one] }) }).toThrow()
  expect(() => { old.save({ memory: blank }) }).toThrow()
  act(() => { old.save({ plans: [one] }) })
  expect(() => { old.save({ plans: [] }) }).toThrow(/更新/)
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('quota') })
  expect(() => { result.current.save({ memory: author }) }).toThrow(/未能保存/)
  expect(result.current.state).toEqual({ memory: null, plans: [one] })
})

it('does not replace unreadable data', () => {
  localStorage.setItem(key, '{')
  const { result } = renderHook(useAgenda)
  expect(result.current.error).toMatch(/保留/)
  expect(() => { result.current.save({ plans: [] }) }).toThrow()
  expect(localStorage.getItem(key)).toBe('{')
})
