import { useContext, useState } from 'react'
import { CreatorContext } from './StudioCompanion.tsx'
import css from './ExtensionCenter.module.css'

/** @param props - A single immutable quote and its origin. @returns A reversible review step before staging. */
export function ReviewReference({ text, label }: { text: string; label: string }) {
  const ctx = useContext(CreatorContext)
  const [review, show] = useState('')
  const [applied, done] = useState('')
  const [error, warn] = useState(false)
  if (!ctx || !text) return null
  if (applied === text) return <p role="status">已加入草稿，尚未发送。</p>
  if (review !== text) return <button className={css.primary} type="button" onClick={() => { show(text); warn(false) }}>{label}</button>
  return <div>
    <h3>确认加入当前对话草稿</h3>
    <small>追加下列文字，保留原有输入。发送前还可以修改。</small>
    <pre>{text}</pre>
    <div className={css.actions}>
      {ctx.layout.renderSlot('shell.prompt', { label: '确认加入草稿', prompt: text, completed: ok => {
        warn(!ok)
        if (ok) done(text)
      } })}
      <button type="button" onClick={() => { show(''); warn(false) }}>返回修改</button>
    </div>
    {error && <p role="alert">当前草稿不可写，请稍后重试。</p>}
  </div>
}
