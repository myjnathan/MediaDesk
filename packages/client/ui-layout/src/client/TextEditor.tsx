/** Source and local-only layout share the same copy buffer. */
import { useDeferredValue, useRef, useState } from 'react'
import type { AppFrameProps } from './AppFrame.tsx'
import { occurrences, replaceDraft, styleDraft } from './studio-text.ts'
import css from './TextEditor.module.css'

type Props = {
  layout: AppFrameProps
  text: string
  markdown: boolean
  change: (next: string) => void
  compose: (source: string) => void
  fail: (error: string) => void
}

/** @param props - Local buffer and explicit actions. @returns Editing, inspection and draft transfer. */
export function TextEditor({ layout, text, markdown, change, compose, fail }: Props) {
  const area = useRef<HTMLTextAreaElement>(null)
  const [mode, view] = useState<'写作' | '对照' | '预览'>('写作')
  const [query, find] = useState('')
  const [value, replace] = useState('')
  const [search, show] = useState(false)
  const [undo, remember] = useState<string>()
  const [selection, select] = useState('')
  const count = occurrences(text, query)
  const preview = useDeferredValue(text)
  const edit = (next: string) => {
    if (next === text) return
    remember(text); select(''); change(next)
  }
  const style = (key: 'heading' | 'bold' | 'quote') => {
    const field = area.current
    if (field) edit(styleDraft(text, field.selectionStart, field.selectionEnd, key))
  }
  const locate = () => {
    const field = area.current
    if (!field) return
    const offset = text.indexOf(query, field.selectionEnd)
    const start = offset === -1 ? text.indexOf(query) : offset
    field.focus()
    field.setSelectionRange(start, start + query.length)
    select(query)
  }
  return <div className={css.root}>
    <div className={css.bar}>
      {markdown && (['写作', '对照', '预览'] as const).map(label => <button key={label}
        type="button" aria-pressed={mode === label} onClick={() => { view(label); select('') }}>{label}</button>)}
      {mode !== '预览' && <>
        <button type="button" aria-pressed={search} onClick={() => { show(!search) }}>查找替换</button>
        <button type="button" disabled={undo === undefined} onClick={() => {
          if (undo !== undefined) { change(undo); remember(undefined); select('') }
        }}>撤销修改</button>
      </>}
      <button type="button" className={css.new} onClick={() => { compose(selection || text) }}>
        {selection ? '选段起稿' : '全文起稿'}</button>
    </div>
    {markdown && mode !== '预览' && <div className={css.bar}>
      <button type="button" onClick={() => { style('heading') }}>小标题</button>
      <button type="button" onClick={() => { style('bold') }}><b>加粗</b></button>
      <button type="button" onClick={() => { style('quote') }}>引用</button>
      <small>{mode === '对照' ? '预览不加载图片，链接不可点击' : '选一段文字，单独写成一篇'}</small>
    </div>}
    {search && mode !== '预览' && <div className={css.bar}>
      <input type="search" aria-label="查找文字" placeholder="查找" value={query} onChange={(e) => { find(e.target.value) }} />
      <button type="button" disabled={!count} onClick={locate}>下一处 · {count}</button>
      <input aria-label="替换文字" placeholder="替换为" value={value} onChange={(e) => { replace(e.target.value) }} />
      <button type="button" disabled={!count || value === query} onClick={() => {
        try { edit(replaceDraft(text, query, value)) }
        catch (e) { fail(e instanceof Error ? e.message : '无法完成替换。') }
      }}>全部替换</button>
    </div>}
    <div className={css.canvas} data-split={mode === '对照'}>
      <textarea aria-label="文档内容" ref={area} value={text} hidden={mode === '预览'}
        onSelect={(e) => { select(text.slice(e.currentTarget.selectionStart, e.currentTarget.selectionEnd)) }}
        onChange={(e) => { select(''); remember(undefined); change(e.target.value) }} />
      {mode !== '写作' && <section className={css.preview} aria-label="排版预览" tabIndex={0}>
        {preview.length > 80000 ? <><small>超过 8 万字符，显示原文</small><pre>{preview}</pre></>
          : layout.renderSlot('shell.markdown', { text: preview, compose, pending: text !== preview }) ?? <pre>{preview}</pre>}
      </section>}
    </div>
  </div>
}
