/** Never mark missing or oversized selections as ready to send. */
import { expect, it } from 'vitest'
import { preflight } from '../src/client/studio-delivery.ts'

const files = [{ file: 'a', size: 32 * 1024 * 1024, modified: 0 }, { file: 'b', size: 1, modified: 0 }]
it('permits plain text without reading media and checks only requested attachments', () => {
  expect(preflight([], null).ready).toBe(true)
  expect(preflight(['a'], files).ready).toBe(true)
  expect(preflight(['b'], files).message).toContain('1 KiB')
  expect(preflight(['a', 'b'], files).ready).toBe(false)
  expect(preflight(['a', 'b'], files).message).toContain('超过')
  expect(preflight(['b', 'c'], files).message).toContain('未找到 1 份')
})
it('blocks stale, duplicate and faulty selections', () => {
  for (const snapshot of [null, undefined, [], [{ file: 'a', size: 0, modified: 1 }]]) {
    expect(preflight(['a'], snapshot).ready).toBe(false)
  }
  expect(preflight(['b', 'b'], files).ready).toBe(false)
})

it('accepts large albums for manual handoff while still refusing missing, invalid or duplicate copies', () => {
  const album = ['a', 'b']
  expect(preflight(album, files, 'manual').ready).toBe(true)
  expect(preflight(album, files).ready).toBe(false)
  expect(preflight(['a', 'b', 'c'], files, 'manual').message).toContain('第 3 张')
  expect(preflight(['a', 'b', 'b'], files, 'manual').ready).toBe(false)
  for (const size of [0, Number.NaN, 129 * 1024 * 1024]) {
    expect(preflight(['a'], [{ file: 'a', size, modified: 1 }], 'manual').ready).toBe(false)
  }
})

it('identifies the missing page and actual oversized selection before assisted handoff', () => {
  expect(preflight(['b', 'c'], files).message).toContain('第 2 份')
  expect(preflight(['a', 'b'], files).message).toContain('32.00 MiB')
})
