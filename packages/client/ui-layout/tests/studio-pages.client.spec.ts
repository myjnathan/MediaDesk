/** Operations keep a stable identity even when visible page numbers change. */
import { expect, it } from 'vitest'
import { book, reviseBook } from '../src/client/studio-pages.ts'

it('maintains source numbering and rotation when moving, extracting and undoing', () => {
  const start = book(3)
  const middle = reviseBook(start, 1)
  const first = reviseBook(reviseBook(middle, 'rotate'), 'up')
  expect(first.current.pages.map(p => p.number)).toEqual([2, 1, 3])
  const justOne = reviseBook(first, 'extract')
  expect(justOne.current.pages).toEqual([{ number: 2, rotation: 90 }])
  expect(reviseBook(justOne, 'remove')).toBe(justOne)
  expect(reviseBook(justOne, 'undo').current).toEqual(first.current)
  expect(reviseBook(reviseBook(justOne, 'undo'), 'redo')).toEqual(justOne)
  expect(start.current.pages[1]!.rotation).toBe(0)
})

it('refuses invalid selection and trims page history', () => {
  let b = book(10)
  expect(reviseBook(b, 15)).toBe(b)
  expect(reviseBook(b, 'up')).toBe(b)
  for (let i = 0; i < 36; i++) b = reviseBook(b, 'rotate')
  expect(b.previous.length).toBe(32)
  expect(b.current.pages[0]!.rotation).toBe(0)
})
