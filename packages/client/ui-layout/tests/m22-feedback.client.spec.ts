// @vitest-environment jsdom
import { expect, it } from 'vitest'
import { loadBook, saveBook, attachPost, ingest, recordPreparation, review, revoke, emptyBook } from '../src/client/edition-book.ts'
import type { Work } from '../src/client/studio-store.ts'

const file = 'MediaDesk-00000000-0000-0000-0000-000000000001.png'
const work: Work = {
  id: 'image', channel: '小红书', edition: { source: 'parent', version: 1, account: 'default', name: '山野' },
  revisions: [{ title: '湖', body: '光', tags: '#摄影', version: 2, reviewed: false, media: [file] }],
}
const row = { work: 'image', account: 'default', platform: 'red', version: 2, post: 'photo-12', attempts: 10, successes: 8 }
const batch = { source: '测试', date: '2026-12-30', records: [row] }
const ticket = { work: work.id, version: 2, platform: 'red', account: 'default', digest: 'b'.repeat(64), files: [file], request: 'test', kind: 'handover' }

it('requires a matched, fully checked preparation, and never treats that as a public post', () => {
  const book = recordPreparation(emptyBook(), work, ticket)
  expect(recordPreparation(book, work, { ...ticket, request: 'retry' }).prepared).toHaveLength(1)
  expect(() => ingest(book, batch, true)).toThrow()
  for (const change of [{ kind: 'manual' }, { version: 1 }, { platform: 'douyin' }, { account: 'other' }, { files: [] }, { digest: '' }]) {
    expect(() => recordPreparation(emptyBook(), work, { ...ticket, ...change })).toThrow()
  }
})

it('rejects entire unauthorized, ambiguous or conflicting imports, without losing other posts', () => {
  const book = attachPost(emptyBook(), work, 2, row.post)
  expect(() => ingest(book, batch, false)).toThrow()
  for (const change of [{ account: 'other' }, { work: 'wrong' }, { version: 1 }, { platform: 'douyin' },
    { post: 'unrelated' }, { attempts: 0 }, { successes: 1.5 }, { text: '不得留存' }]) {
    expect(() => ingest(book, { ...batch, records: [row, { ...row, ...change }] }, true)).toThrow(/第 2 条/)
    expect(book.batches).toHaveLength(0)
  }
  const result = ingest(book, batch, true)
  expect(ingest(result, batch, true)).toBe(result)
  expect(() => ingest(result, { ...batch, records: [{ ...row, successes: 9 }] }, true)).toThrow()
  expect(review(result, work, 2)?.percent).toBe(80)
  expect(review(result, work, 1)).toBeUndefined()
  expect(review(revoke(result, result.batches[0]!.id), work, 2)).toBeUndefined()
  const zero = ingest(book, { ...batch, records: [{ ...row, successes: 0, attempts: 0, views: 999 }] }, true)
  expect(review(zero, work, 2)?.percent).toBeUndefined()
})

it('isolates snapshots by historical version across edits and independent withdrawals', () => {
  const next: Work = { ...work, revisions: [{ ...work.revisions[0]!, version: 3 }, ...work.revisions] }
  const first = ingest(attachPost(emptyBook(),work,2,row.post),batch,true)
  const later = attachPost(first,next,3,'photo-13')
  const combined = ingest(later, { ...batch, records: [{ ...row, version: 3, post: 'photo-13', successes: 5 }] }, true)
  expect(review(combined,next,2)?.percent).toBe(80)
  expect(review(combined,next,3)?.percent).toBe(50)
  const after = revoke(combined,first.batches[0]!.id)
  expect(review(after,next,2)).toBeUndefined()
  expect(review(after,next,3)?.percent).toBe(50)
  expect(() => attachPost(after,next,3,row.post)).toThrow()
})

it('rejects stale editors and corrupt storage instead of overwriting either', () => {
  const one = attachPost(emptyBook(),work,2,row.post)
  try {
    saveBook(emptyBook(),one)
    expect(() => saveBook(emptyBook(),emptyBook())).toThrow()
    expect(loadBook()).toEqual(one)
    localStorage.setItem('mediadesk.edition-book.v1', JSON.stringify({ ...one, posts: [{ post: 'post', version: 1 }] }))
    expect(() => loadBook()).toThrow()
  } finally { localStorage.clear() }
})
