/** PDF edits refer to original one-based pages, independent of the active view. */
export type Page = { number: number; rotation: number }
/** Current edit with bounded undo and redo snapshots. */
export type Sequence = { pages: Page[]; index: number }
/** PDF edit history with at least one retained page. */
export type Book = { current: Sequence; previous: Sequence[]; next: Sequence[] }
/** One author action on the current PDF selection or page history. */
export type Operation = 'undo' | 'redo' | 'rotate' | 'remove' | 'extract' | 'up' | 'down' | number

/**
 * Open a PDF with every original page in its initial orientation.
 * @param count - Original page count.
 * @returns Initial page selection.
 */
export function book(count: number): Book {
  return { current: { pages: Array.from({ length: count }, (_, index) => ({ number: index + 1, rotation: 0 })), index: 0 },
    previous: [], next: [] }
}

/**
 * Apply a page action while retaining at least one readable page.
 * @param state - Local history.
 * @param op - Reversible edit or view selection.
 * @returns Updated page list.
 */
export function reviseBook(state: Book, op: Operation): Book {
  const { current, previous, next } = state
  if (op === 'undo') return previous[0] ? { current: previous[0], previous: previous.slice(1), next: [current, ...next] } : state
  if (op === 'redo') return next[0] ? { current: next[0], previous: [current, ...previous], next: next.slice(1) } : state
  if (typeof op === 'number') return current.pages[op] ? { ...state, current: { ...current, index: op } } : state
  let { index } = current
  const pages = current.pages.slice()
  const active = pages[index]
  if (!active) return state
  if (op === 'rotate') pages[index] = { ...active, rotation: (active.rotation + 90) % 360 }
  else if (op === 'up' || op === 'down') {
    const dest = index + (op === 'up' ? -1 : 1)
    if (!pages[dest]) return state
    pages[index] = pages[dest]
    pages[dest] = active
    index = dest
  } else {
    if (pages.length < 2) return state
    if (op === 'extract') pages.splice(0, pages.length, active)
    else pages.splice(index, 1)
    index = Math.min(index, pages.length - 1)
  }
  return { current: { pages, index }, previous: [current, ...previous].slice(0, 32), next: [] }
}
