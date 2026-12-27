/** A review sheet never opens a file, reads the clipboard or submits an operation. */
import { useState } from 'react'
import { parseRoughCut } from './rough-cut.ts'
import type { Cut, Plan } from './studio-cuts.ts'
import css from './MovieEditor.module.css'

/** @param props - Loaded export and immutable edit snapshot. @returns A local preview with one reversible application step. */
export function RoughCut({ file, duration, plan, accept }: {
  file: string
  duration: number
  plan: Plan
  accept: (cuts: Cut[]) => void
}) {
  const [open, show] = useState(false)
  const [text, write] = useState('')
  const [approved, confirm] = useState<Plan>()
  const [applied, report] = useState<Cut[]>()
  const result = parseRoughCut(file, text, duration)
  if (!open) return <div className={css.row}>
    <button type="button" onClick={() => { show(true); report(undefined) }}>导入剪辑单</button>
    <small role="status">{applied === plan.cuts ? '已应用，可撤销剪辑。导出后会得到新副本。' : '从电脑操作的粗剪建议带回片段'}</small>
  </div>
  return <section className={css.rough} aria-label="核对剪辑单">
    <strong>从粗剪建议中保留片段</strong>
    <p>粘贴 Muse 的剪辑单，或使用下方编号手动填写。每行写开始秒数和结束秒数，例如 0.5 1.2。</p>
    <code>剪辑单 {file}</code>
    <textarea aria-label="保留区间文本" rows={4} placeholder="首行写剪辑单和完整编号，之后每行一个保留区间"
      value={text} onChange={(e) => { write(e.target.value); confirm(undefined) }} />
    {text && result.error && <p role="alert">{result.error}</p>}
    {result.cuts && <>
      <div className={css.row}>{result.cuts.map((item, i) => <span key={i}>{i + 1} · {item.start} 至 {item.end} 秒</span>)}</div>
      <strong>{result.cuts.length} 段 · 预计成片 {result.total.toFixed(2)} 秒</strong>
    </>}
    <p>应用会替换当前片段、倍速与新增字幕，保留画幅和静音设置。原片不变。</p>
    <label><input type="checkbox" disabled={!result.cuts} checked={approved === plan}
      onChange={(e) => { confirm(e.target.checked ? plan : undefined) }} /> 已核对片段和副本编号</label>
    <div className={css.row}>
      <button type="button" onClick={() => { show(false); confirm(undefined) }}>收起剪辑单</button>
      <button type="button" disabled={!result.cuts || approved !== plan}
        onClick={() => {
          if (!result.cuts || approved !== plan) return
          accept(result.cuts); show(false); report(result.cuts); confirm(undefined)
        }}>应用剪辑单</button>
    </div>
  </section>
}
