/** A small text navigator for selected parts of a local OOXML document. */
import { useMemo, useState } from 'react'
import type { OfficeRow } from './studio-media.ts'
import css from './OfficeEditor.module.css'

export type Changes = Record<number, string>

/** @param rows - Original paragraph or cell contents. @param changes - Sparse replacements.
 * @returns Changes anchored to their original text, never to the visible search results.
 */
export function replacements(rows: OfficeRow[], changes: Changes) {
  return rows.flatMap((row, index) => {
    const text = changes[index]
    return text === undefined || text === row.text ? [] : [{ index, before: row.text, text }]
  })
}

/** @param props - Changes live in the editor, across navigation and unsuccessful exports.
 * @returns Visible text and the original of each changed paragraph.
 */
export function OfficeEditor({ compose, rows, changes, apply, spreadsheet }: {
  compose: (source: string) => void
  rows: OfficeRow[]
  changes: Changes
  apply: (updates: Changes) => void
  spreadsheet: boolean
}) {
  const [search, find] = useState('')
  const [modified, limit] = useState(false)
  const [page, turn] = useState(0)
  const [section, select] = useState('')
  const parts = useMemo(() => [...new Set(rows.map(row => row.section))], [rows])
  const count = Object.keys(changes).length
  const text = search.trim().toLocaleLowerCase()
  const matching = rows.flatMap((row, index) => {
    if (section && row.section !== section || modified && changes[index] === undefined) return []
    if (text && ![row.section, row.label, row.text, changes[index]].some(value => value?.toLocaleLowerCase().includes(text))) return []
    return [{ ...row, index }]
  })
  const size = 24
  const end = Math.max(0, Math.ceil(matching.length / size) - 1)
  const now = Math.min(end, page)
  const update = (index: number, value: string) => {
    const next = { ...changes }
    if (value === rows[index]?.text) Reflect.deleteProperty(next, String(index))
    else next[index] = value
    apply(next)
  }
  return <div className={css.root}>
    <div className={css.bar}>
      <input type="search" aria-label="查找文档内容" placeholder="查找原文或改动" value={search} onChange={(e) => {
        find(e.target.value); turn(0)
      }} />
      {parts.length > 1 && <select aria-label="文档章节" value={section} onChange={(e) => { select(e.target.value); turn(0) }}>
        <option value="">全部</option>
        {parts.map(s => <option key={s}>{s}</option>)}
      </select>}
      <button type="button" aria-pressed={modified} onClick={() => { limit(!modified); turn(0) }}>只看修改 · {count}</button>
      <button type="button" disabled={!matching.length} onClick={() => { compose(matching.map(row => changes[row.index] ?? row.text).join('\n')) }}>
        {matching.length === rows.length ? '全文起稿' : '用筛选结果起稿'}</button>
      <small>{matching.length} 项</small>
    </div>
    <section className={css.sheet} aria-label="Office 正文" key={String(now) + ':' + section + ':' + String(modified)}>
      {!matching.length && <p>没有符合条件的内容。试试清空查找或关闭「只看修改」。</p>}
      {matching.slice(now * size, (now + 1) * size).map(({ index, section: part, label, text, locked }) => {
        const value = changes[index] ?? text
        const different = text !== value
        const name = part + ' · ' + label
        return <div key={index} className={css.item} data-edited={different || undefined}>
          <div className={css.bar}>
            <small>{name}{locked ? '　只读' : ''}</small>
            <button type="button" onClick={() => { compose(value) }}>本段起稿</button>
            {different && <button type="button" onClick={() => { update(index, text) }}>还原这处</button>}
          </div>
          {locked ? <div className={css.read}>{text}</div>
            : <textarea rows={Math.min(8, Math.max(1, Math.ceil(value.length / 36)))} maxLength={32767}
              aria-label={name} aria-invalid={!value.trim()} value={value}
              onChange={(e) => { update(index, spreadsheet ? e.target.value : e.target.value.replace(/[\r\n\t]+/g, ' ')) }} />}
          {different && <div className={css.was}>原文　{text}</div>}
          {!value.trim() && <small role="alert">请保留文字，或还原这一处。</small>}
        </div>
      })}
    </section>
    {end > 0 && <div className={css.bar}>
      <button type="button" disabled={!now} onClick={() => { turn(now - 1) }}>前一组</button>
      <small>{now + 1} / {end + 1}</small>
      <button type="button" disabled={now === end} onClick={() => { turn(now + 1) }}>后一组</button>
    </div>}
    <small>{spreadsheet ? '只改文字单元格，数字与公式只读。' : '这里只预览正文。修改同一段里的不同字形会合并为第一种样式。'}
      副本保留原图和版式结构，打开后请复核换行。</small>
  </div>
}
