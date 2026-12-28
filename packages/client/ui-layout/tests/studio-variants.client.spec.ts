// @vitest-environment jsdom
/** Keep legacy snapshots readable and safely branch one piece across channels. */
import { afterEach, expect, it, vi } from 'vitest'
import { derivative, examples, moreChannels, moveMedia, persist, readShelf, reviseWork, selectWork, shelfKey, variant } from '../src/client/studio-store.ts'

afterEach(() => {
  vi.restoreAllMocks()
  localStorage.clear()
})

it('leaves v1 intact while adding all seven manual destinations and reuses only siblings', () => {
  const initial = examples()
  let current = persist(initial, initial)
  const source = current.works[0]!
  const legacy = localStorage.getItem(shelfKey)
  expect(current.works).toHaveLength(3)
  for (const channel of moreChannels) {
    const { work, text } = derivative(current.works[0]!, channel)
    current = persist(current, selectWork(current, reviseWork(work, text)))
    expect(localStorage.getItem(shelfKey)).toBe(legacy)
    expect(variant(readShelf(), source, channel)?.id).toBe(work.id)
    expect(variant(readShelf(), work, source.channel)?.id).toBe(source.id)
    expect(variant(readShelf(), { ...source, id: 'unrelated' }, channel)).toBeUndefined()
  }
  expect(readShelf().works).toHaveLength(10)
})

it('does not silently fall back to an older generation on malformed newer data', () => {
  persist(examples(), examples())
  localStorage.setItem('mediadesk.shelf.v2', '{')
  expect(() => readShelf()).toThrow()
  expect(() => persist(examples(), examples())).toThrow()
  expect(localStorage.getItem('mediadesk.shelf.v2')).toBe('{')
})

it('does not lose a v1 work on a failed v2 write or overwrite a newer revision', () => {
  const old = examples()
  const shelf = persist(old, old)
  const { work, text } = derivative(shelf.works[0]!, '公众号')
  expect(() => persist(old, old)).toThrow(/更新/)
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw Error('quota') })
  expect(() => persist(shelf, selectWork(shelf, reviseWork(work, text)))).toThrow('quota')
  expect(readShelf()).toEqual(shelf)
})

it('orders media on a new revision and keeps the old arrays untouched', () => {
  const work = examples().works[0]!
  const source = reviseWork(work, { ...work.revisions[0]!, media: ['first', 'last'] })
  source.revisions[0]!.reviewed = true
  const updated = moveMedia(source, 1, -1)
  expect(updated.revisions[0]).toMatchObject({ media: ['last', 'first'], reviewed: false, version: 3 })
  expect(source.revisions[0]).toMatchObject({ media: ['first', 'last'], reviewed: true })
  expect(moveMedia(updated, 0, -1)).toBe(updated)
})

it('can reorder a saved starter album without changing its original page references', () => {
  const original = examples().works[0]!
  const moved = moveMedia(original, 1, -1)
  expect(moved.revisions[0]!.media).toEqual([
    'Sample-zh-1.jpg', 'Sample-zh-0.jpg', 'Sample-zh-2.jpg', 'Sample-zh-3.jpg', 'Sample-zh-4.jpg',
  ])
  expect(moved.revisions[1]).toEqual(original.revisions[0])
  expect(moveMedia(original, 0, -1)).toBe(original)
})
