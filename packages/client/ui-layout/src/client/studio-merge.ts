import type { Copy } from './studio-store.ts'

const fields = ['title','body','tags'] as const
type Field = typeof fields[number]
export type TextUndo = { field:Field; before:string; after:string }
export type TextConflict = { field:Field; before:string; current:string; proposed:string }

/** An unchanged field echoed by the assistant carries no intent to undo the author. */
export function mergeText(base:Copy, current:Copy, change:Partial<Copy>) {
  const patch:Partial<Copy> = {}
  const conflicts:TextConflict[] = []
  const undo:TextUndo[] = []
  for (const field of fields) {
    const proposed = change[field]
    if (proposed === undefined || proposed === base[field] || proposed === current[field]) continue
    if (current[field] === base[field]) {
      patch[field] = proposed
      undo.push({ field, before:current[field], after:proposed })
    } else conflicts.push({ field, before:base[field], current:current[field], proposed })
  }
  return { patch, conflicts, undo }
}

/** Invert only fields still equal to the value this operation wrote. */
export function undoText(steps:TextUndo[], current:Copy):Partial<Copy> {
  const patch:Partial<Copy> = {}
  for (const { field, before, after } of steps) {
    if (current[field] === after) patch[field] = before
  }
  return patch
}
