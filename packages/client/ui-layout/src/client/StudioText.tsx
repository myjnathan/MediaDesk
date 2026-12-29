/** Inline text decisions share the mounted editor. No saved work is rewritten here. */
import { useLayoutEffect, useRef, useState } from 'react'
import { StudioTextReads, textUpdate } from './studio-actions.ts'
import type { StudioChange, StudioResult, StudioTextEditor } from './studio-contract.ts'
import { mergeText, undoText, type TextConflict, type TextUndo } from './studio-merge.ts'
import { useStudioEvent } from './useStudioEvent.ts'
import css from './StudioRequests.module.css'

type Read = (args:unknown) => StudioChange | StudioResult
type Turn = { number:number; reads:StudioTextReads; base?:StudioTextEditor['text'] }

// Text reads bind a fresh credential only to a verified active row. A media read
// sees the same editor but uses its own revision and cannot authorize text writes.
function sawEditor(args:unknown, original:StudioResult, observed:StudioResult, id:string) {
  if (!original.ok) return false
  const before = original.data
  const after = observed.data
  if (args && typeof args === 'object' && 'area' in args && args.area === 'media') {
    return 'action' in args && args.action === 'get' && !!before && typeof before === 'object'
      && 'id' in before && before.id === id
  }
  if (Array.isArray(before) && Array.isArray(after)) return after.some((row,index) => row !== before[index])
  return before !== after
}

type Pending = { requestId:string; expiresAt:number; conflicts:TextConflict[] }
const labels = { title:'标题', body:'正文', tags:'话题' }
const failed = (message:string):StudioResult => ({ ok:false, code:'conflict', message })
const stale = '稿件或会话已变化，请重新读取当前稿件。'
const unsaved = '未能暂存这次修改，请核对当前稿件后重试。'

function write(editor:StudioTextEditor, patch:Partial<StudioTextEditor['text']>) {
  const { title, body } = { ...editor.text, ...patch }
  if (!title.trim() && !body.trim()) return false
  try { return editor.apply(patch) }
  catch { return false }
}

/** Keep the latest read per area and a local undo history for this foreground owner. */
export function useStudioText(editor:StudioTextEditor | undefined, session:string | undefined,
  directory:string | undefined, blocked:boolean, report:((message:string) => void) | undefined) {
  const [legacy] = useState(() => new StudioTextReads())
  const activeTurn = useRef<Turn | undefined>(undefined)
  const [pending, compare] = useState<Pending>()
  const [history, remember] = useState<TextUndo[][]>([])
  const owner = JSON.stringify([session,directory,editor?.scope,editor?.id])
  useLayoutEffect(() => {
    legacy.clear()
    activeTurn.current = undefined
    compare(undefined)
    remember([])
  },[owner,legacy])

  // A manual replacement retires that field permanently, even if later keystrokes
  // happen to spell the old suggestion again. Preserve the chain for other fields.
  useLayoutEffect(() => {
    if (!editor || !history.length) return
    const touched = new Set<TextUndo['field']>()
    const retired = new Set<TextUndo['field']>()
    for (const step of history) {
      for (const { field,after } of step) {
        if (touched.has(field)) continue
        touched.add(field)
        if (editor.text[field] !== after) retired.add(field)
      }
    }
    if (retired.size) remember(history.map(step => step.filter(item => !retired.has(item.field))).filter(step => step.length))
  },[editor,history])

  const dismiss = useStudioEvent((id:string) => {
    compare(old => old?.requestId === id ? undefined : old)
  })
  useLayoutEffect(() => {
    if (!pending) return
    const timer = window.setTimeout(() => {
      dismiss(pending.requestId)
      report?.('文字建议已过期，已保留你的修改。')
    },Math.max(0,pending.expiresAt-Date.now()))
    return () => { window.clearTimeout(timer) }
  },[pending,dismiss,report])

  const prepareText = useStudioEvent((request:{ args:unknown;requestId:string;expiresAt:number;turn?:number },
    foreground:boolean, prepare:Read):StudioChange | StudioResult => {
    const { args,requestId,expiresAt } = request
    const update = textUpdate(args)
    if (!foreground || !editor) return update ? failed(stale) : prepare(args)
    let turn:Turn | undefined
    if (request.turn !== undefined) {
      const number = request.turn
      const prior = activeTurn.current
      if (!Number.isSafeInteger(number) || number < 0 || (prior && number < prior.number)) return failed(stale)
      if (!prior || number > prior.number) {
        legacy.clear()
        activeTurn.current = { number,reads:new StudioTextReads() }
      }
      turn = activeTurn.current
    }
    const reads = turn?.reads ?? legacy
    const read = reads.consume(args,editor)
    if (!update) {
      // A read token also works for the existing, separately reviewed non-text operations.
      const original = read && typeof args === 'object' ? { ...args,revision:read.revision } : args
      const plan = prepare(original)
      if ('commit' in plan) return plan
      const observed = reads.observe(args,plan,editor,prepare)
      if (turn && !turn.base && sawEditor(args,plan,observed,editor.id)) {
        const { title,body,tags } = editor.text
        turn.base = { title,body,tags }
      }
      return observed
    }
    if (!read || (turn && !turn.base) || blocked || expiresAt <= Date.now()) return failed(stale)
    if (pending) return failed('右侧还有一处文字修改待比较，请先由作者选择。')
    const { patch,conflicts,undo } = mergeText(turn?.base ?? read.base,editor.text,update)
    if (undo.length) {
      if (!write(editor,patch)) return failed(unsaved)
      remember(previous => [undo,...previous].slice(0,20))
    }
    const fields = undo.map(step => step.field)
    const data = { id:editor.id, fields, conflicts:conflicts.map(item => item.field) }
    if (conflicts.length) {
      compare({ requestId,expiresAt,conflicts })
      const prefix = undo.length ? '未冲突的字段已暂存。' : ''
      return { ...failed(prefix+'作者也改了同一处，已保留作者的内容并展示对比，请勿重试。'),data }
    }
    if (!undo.length) return { ok:true, message:'没有需要合入的新内容，已保留最新输入。', data }
    return { ok:true, message:'已合入当前暂存稿，可撤销。已保存版本未变，尚未发布。',data }
  })

  if (!editor) return { prepareText,dismiss,comparing:false }
  const current = editor.text
  const accept = () => {
    if (!pending || blocked) return
    if (Date.now() >= pending.expiresAt) { dismiss(pending.requestId); return }
    const selected:Partial<typeof current> = {}
    for (const change of pending.conflicts) selected[change.field] = change.proposed
    const { patch,undo } = mergeText(current,current,selected)
    if (undo.length) {
      if (!write(editor,patch)) { report?.(unsaved); return }
      remember(previous => [undo,...previous].slice(0,20))
    }
    dismiss(pending.requestId)
  }
  const last = history[0]
  const revert = () => {
    if (!last || blocked) return
    const patch = undoText(last,current)
    if (Object.keys(patch).length && !write(editor,patch)) { report?.(unsaved); return }
    remember(entries => entries.slice(1))
  }

  const panel = pending || last ? <div className={css.inline}>
    {pending && <section aria-label="文字修改对比" className={css.diff}>
      <strong role="status">你和小雀改了同一处，已保留你的内容</strong>
      {pending.conflicts.map(({ field,proposed }) => <div key={field} className={css.pair}>
        <div><b>我的{labels[field]}</b><p>{current[field] || '（空）'}</p></div>
        <div><b>小雀的建议</b><p>{proposed || '（清空）'}</p></div>
      </div>)}
      <div className={css.actions}>
        <button type="button" onClick={() => { dismiss(pending.requestId) }}>保留我的修改</button>
        <button type="button" disabled={blocked} onClick={accept}>采用小雀的建议</button>
      </div>
    </section>}
    {last && <div className={css.actions}>
      <span role="status">小雀已修改{last.map(step => labels[step.field]).join('、')}，已暂存</span>
      <button type="button" disabled={blocked} onClick={revert}>撤销小雀的文字修改</button>
    </div>}
  </div> : null
  return { prepareText,dismiss,panel,comparing:!!pending }
}
