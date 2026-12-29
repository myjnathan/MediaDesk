// @vitest-environment jsdom
/** Return from the media editor only to the exact work, revision and page selected. */
import { afterEach, expect, it } from 'vitest'
import { examples, pagesOf, persist, readShelf, replaceAt, reviseWork, selectWork, workTarget } from '../src/client/studio-store.ts'

afterEach(() => { localStorage.clear() })
const png = 'MediaDesk-ff177dbf-c161-4455-b435-d7a190335a87.png'
it('retains adjacent pages, invalidates review and restores the starter only on explicit restore', () => {
  const start = examples()
  const work = start.works[0]!
  work.revisions[0]!.reviewed = true
  const selection = workTarget(start, 1)!
  expect(selection.source).toEqual('Sample-zh-1.jpg')
  const next = replaceAt(start, selection, png)!
  expect(next.revisions[0]!.media).toEqual(['Sample-zh-0.jpg', png, 'Sample-zh-2.jpg', 'Sample-zh-3.jpg', 'Sample-zh-4.jpg'])
  expect(next.revisions[0]!.reviewed).toBe(false)
  expect(next.revisions[1]!.reviewed).toBe(true)
  const restored = reviseWork(next, next.revisions[1]!)
  expect(pagesOf(restored)).toEqual(pagesOf(work))
  expect(pagesOf(reviseWork(restored, { ...restored.revisions[0]!, media: [] }))).toEqual([])
  persist(start, selectWork(start, next))
  expect(readShelf().works[0]).toEqual(next)
  expect(replaceAt(readShelf(), selection, png)).toBeUndefined()
})
it('cannot replace a foreign work, old revision, different source or invalid page', () => {
  const start = examples()
  const sel = workTarget(start, 0)!
  for (const patch of [{ id: 'sample-1' }, { position: -1 }, { position: 3 }, { version: 0 }, { stamp: 'old' }, { source: 'else' }]) {
    expect(replaceAt(start, { ...sel, ...patch }, png)).toBeUndefined()
  }
  expect(replaceAt(start, sel, '../' + png)).toBeUndefined()
  expect(replaceAt(start, sel, png.replace('.png', '.mp4'))).toBeUndefined()
  const en = selectWork(start, start.works[1]!)
  expect(workTarget(en, 3)!.source).toEqual('Sample-en-3.jpg')
  expect(workTarget(en, 4)).toBeUndefined()
})
it('does not accept URLs or missing starter images in the saved shelf', () => {
  const start = examples()
  persist(start, start)
  const key = 'mediadesk.shelf.v1'
  const saved = JSON.parse(localStorage.getItem(key) ?? '{}') as { works: [{ revisions: [{ media: string[] }] }] }
  for (const value of ['Sample-en-4.jpg', 'http://invalid.test/', '../Sample-zh-0.jpg', 'Sample-zh-5.jpg']) {
    saved.works[0].revisions[0].media = [value]
    localStorage.setItem(key, JSON.stringify(saved))
    expect(() => readShelf()).toThrow()
  }
})
