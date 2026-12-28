// @vitest-environment jsdom
/** Organization is independent of edits, publication and reminders. */
import { afterEach, expect, it, vi } from 'vitest'
import { act, cleanup, renderHook } from '@testing-library/react'
import { examples, latest, reviseWork, type Work } from '../src/client/studio-store.ts'
import { findWorks, useWorkIndex } from '../src/client/work-library.ts'

const key = 'mediadesk.work-index.v1'
const items = examples().works
const clean = { pinned: [], archived: [] }
const query = { keywords: '', channel: '', archive: false }
const ids = (works: Work[]) => works.map(w => w.id)
afterEach(() => { cleanup(); vi.restoreAllMocks(); localStorage.removeItem(key) })

it('searches the latest text only, with multiple terms, channel and tags independent of legacy review state', () => {
  const en = items[1]
  if (!en) throw Error('Missing fixture')
  const copy = reviseWork(en, { title: 'Ａ quiet morning', body: 'Moon', tags: '#Trip' })
  latest(copy).reviewed = true
  const library = [...items.filter(w => w.id !== copy.id), copy]
  const filters = { ...query, channel: 'X 英文' }
  expect(findWorks(library, clean, { ...filters, keywords: 'a   morning  #TRIP moon' })).toEqual([copy])
  expect(findWorks(library, clean, { ...filters, keywords: 'mist' })).toEqual([])
  latest(copy).reviewed = false
  expect(findWorks(library, clean, filters)).toEqual([copy])
  expect(findWorks(library, clean, { ...filters, channel: '小红书' })).toEqual([items[0]])
})

it('keeps pins on archived items, preserves ordering of other items and saves no text', () => {
  const { result, unmount } = renderHook(useWorkIndex)
  const original = JSON.stringify(items)
  act(() => { result.current.toggle('pinned', 'sample-2') })
  expect(ids(findWorks(items, result.current.index, query))).toEqual(['sample-2', 'sample-0', 'sample-1'])
  act(() => { result.current.toggle('archived', 'sample-2') })
  expect(ids(findWorks(items, result.current.index, { ...query, archive: true }))).toEqual(['sample-2'])
  expect(ids(findWorks(items, result.current.index, query))).toEqual(['sample-0', 'sample-1'])
  unmount()
  const another = renderHook(useWorkIndex)
  act(() => { another.result.current.toggle('archived', 'sample-2') })
  expect(another.result.current.index).toEqual({ pinned: ['sample-2'], archived: [] })
  expect(JSON.stringify(items)).toEqual(original)
  expect(localStorage.getItem(key)).not.toContain('小船')
})

it('retains the last snapshot on stale writes or quota failures', () => {
  const { result } = renderHook(useWorkIndex)
  const stale = result.current
  act(() => { stale.toggle('pinned', 'sample-1') })
  expect(() => { stale.toggle('archived', 'sample-2') }).toThrow(/更新/)
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw Error('quota') })
  expect(() => { result.current.toggle('archived', 'sample-0') }).toThrow(/空间/)
  expect(result.current.index.archived).toEqual([])
})

it.each(['{', '{"pinned": [],"archived":[1]}', '{"archived":[],"pinned":["a","a"]}'])(
  'leaves unreadable indexes alone %s', (raw) => {
    localStorage.setItem(key, raw)
    const { result } = renderHook(useWorkIndex)
    expect(result.current.error).toContain('保留')
    expect(() => { result.current.toggle('pinned', 'sample-0') }).toThrow()
    expect(localStorage.getItem(key)).toBe(raw)
  })
