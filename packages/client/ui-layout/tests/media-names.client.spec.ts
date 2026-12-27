// @vitest-environment jsdom
/** Display names cannot become arbitrary paths or mutate export identifiers. */
import { afterEach, expect, it, vi } from 'vitest'
import { act, cleanup, renderHook } from '@testing-library/react'
import { copyLabel, filterCopies, useMediaNames } from '../src/client/media-names.ts'

const key = 'mediadesk.media-names.v1'
const file = 'MediaDesk-ff177dbf-c161-4455-b435-d7a190335a87.mp4'
const other = file.replace('5a87.mp4', '0000.mp4')
const files = [file, other, file.replace('mp4', 'srt')].map(file => ({ file, size: 5, modified: 1 }))
afterEach(() => { cleanup(); vi.restoreAllMocks(); localStorage.removeItem(key) })

it('supports duplicates without swapping identities, search by type, removal and remount', () => {
  const { result } = renderHook(useMediaNames)
  act(() => { result.current.save(file, '  雨天 F  ') })
  act(() => { result.current.save(other, '雨天 F') })
  const fresh = renderHook(useMediaNames)
  const names = fresh.result.current.names
  expect(copyLabel(names, file)).toEqual('雨天 F · 90335a87.mp4')
  expect(copyLabel(names, other)).toEqual('雨天 F · 90330000.mp4')
  expect(filterCopies(files, names, '视频', '雨天 ｆ')).toEqual(files.slice(0, 2))
  expect(filterCopies(files, names, '字幕', '5a87')).toEqual(files.slice(-1))
  expect(filterCopies(files, names, '文档', '')).toEqual([])
  act(() => { fresh.result.current.save(file, '') })
  expect(result.current.names.has(file)).toBe(false)
  expect(result.current.names.get(other)).toBe('雨天 F')
})

it('declines stale writes, invalid identifiers, control characters and quota failures', () => {
  const { result } = renderHook(useMediaNames)
  const old = result.current
  expect(() => { old.save('../' + file, 'a') }).toThrow()
  for (const input of ['x'.repeat(61), '   ', '<\u202E>', 'b/c', 'x\ny']) expect(() => { old.save(file, input) }).toThrow()
  act(() => { old.save(file, 'a'.repeat(60)) })
  expect(() => { old.save(file, 'b') }).toThrow(/更新/)
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw Error('quota') })
  expect(() => { result.current.save(file, 'b') }).toThrow(/空间/)
  expect(result.current.names.get(file)).toBe('a'.repeat(60))
})

it('will not write over damaged names', () => {
  localStorage.setItem(key, '[1]')
  const { result } = renderHook(useMediaNames)
  expect(result.current.error).toContain('保留')
  expect(() => { result.current.save(file, 'new') }).toThrow()
  expect(localStorage.getItem(key)).toBe('[1]')
})
