/** Reversible frame editing uses source pixels, including when the source is tiny. */
import { expect, it } from 'vitest'
import { adjustPicture, blankPicture, clamp, crop, original, wrap, type PictureState } from '../src/client/studio-picture.ts'

it('centres a rotated cover and reports available travel after zoom', () => {
  const file = { naturalWidth: 1920, naturalHeight: 1080 }
  expect(crop(file, original)).toEqual({ width: 1920, height: 1080, dx: 0, dy: 0 })
  expect(crop(file, { ...original, shape: '9:16', turns: 1, zoom: 2 }))
    .toEqual({ width: 540, height: 960, dx: 540, dy: 960 })
  expect(crop({ naturalWidth: 1, naturalHeight: 1 }, { ...original, shape: '9:16', zoom: 3 }))
    .toEqual({ width: 1, height: 1, dx: 0, dy: 0 })
  expect([-100, 3.9, 150].map(clamp)).toEqual([0, 4, 100])
})

it('keeps all title characters across lines including astral code points', () => {
  expect(wrap('  晚安🌙夜空  ', t => Array.from(t).length <= 2)).toEqual(['晚安', '🌙夜', '空'])
  expect(wrap('  ', () => true)).toEqual([])
})

it('stores at most 48 edits and invalidates redo after a new change', () => {
  let state: PictureState = blankPicture
  for (let i = 0; i < 75; i++) state = adjustPicture(state, { x: i })
  expect(state.undo).toHaveLength(48)
  const back = adjustPicture(state, 'undo')
  expect(back.current.x).toBe(73)
  expect(adjustPicture(back, 'redo')).toEqual(state)
  expect(adjustPicture(back, { y: 40 }).redo).toEqual([])
  expect(adjustPicture(blankPicture, 'undo')).toBe(blankPicture)
})
