/** Pasted ranges are data. Selecting the file remains an explicit action. */
import { expect, it } from 'vitest'
import { parseRoughCut, roughInstructions } from '../src/client/rough-cut.ts'
import { timeline, transition } from '../src/client/studio-cuts.ts'

const file = 'MediaDesk-8bfc38cb-0ef2-4c2a-8fba-c2cf0139f97c.mp4'
const header = '剪辑单 ' + file + '\n'
it('keeps adjacent intervals, handles CRLF and gives the editor one undo step', () => {
  const result = parseRoughCut(file, header + '0 0.105\r\n0.105 0.980\n1.15 1.95', 2)
  expect(result.error).toBeUndefined()
  if (!result.cuts) throw Error('未识别有效剪辑单')
  expect(result.total).toBeCloseTo(1.78)
  const initial = timeline(2)
  const after = transition(initial, { ...initial.current, cuts: result.cuts })
  const undo = transition(after, 'undo')
  expect(undo.current).toEqual(initial.current)
  expect(transition(undo, 'redo').current).toEqual(after.current)
})
it.each(['', '0', '-1 1', '1 2.001', '0 0.09', '0.5 0', '0 1.0001', '0 1; move', '1e0 2', '1 2\n0 1',
  '0 1\n0.99 2', '0 1\n\n1 2', '0 1\nexport', '1 2\u0000', '0 1' + ' '.repeat(513), '0 1\n'.repeat(9)])(
  'rejects the entire list for %s', (source) => {
    const result = parseRoughCut(file, header + source, 2)
    expect(result.error).toBeTruthy()
    expect(result.cuts).toBeUndefined()
  })
it('isolates the host export, names the reference and ignores other paths', () => {
  expect(parseRoughCut(file, header.replace('8bfc', '8bfa') + '0 1', 2).error).toContain('编号')
  expect(parseRoughCut(file, header + '0 1', Infinity).error).toBeTruthy()
  expect(roughInstructions('../' + file)).toBe('')
  expect(roughInstructions(file)).toContain(header.trim())
  expect(roughInstructions(file)).toContain('只读')
})
