import { expect, it } from 'vitest'
import { cardLayout } from '../src/client/render-card.ts'

function fixture() {
  return {
    font: '',
    measureText(this: { font: string }, text: string) {
      return { width: [...text].length * parseInt(this.font.split(' ')[1] ?? '0',10) }
    },
  } as unknown as CanvasRenderingContext2D
}

it('balances a knowledge card without leaving a two-character line or starting a line with punctuation',()=>{
  const text = '沿着河面向北走，记得看清转弯的标志。'
  const { rows } = cardLayout(fixture(), text, false)
  expect(rows.join('')).toBe(text)
  expect(rows.every(row=>row.length >= 5 && !/^[，。]/.test(row))).toBe(true)
})
it('keeps the complete title and 120-character body inside their vertical budgets',()=>{
  for (const heading of [true, false]) {
    const text = '字'.repeat(heading ? 24 : 120)
    const { rows, step } = cardLayout(fixture(), text, heading)
    expect(rows.join('')).toBe(text)
    expect(rows.length * step).toBeLessThanOrEqual(heading ? 400 : 612)
  }
})
