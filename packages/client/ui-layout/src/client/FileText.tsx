import { useState, type ReactNode } from 'react'
import { previewCopy } from './studio-text.ts'
import { media } from './studio-media.ts'
import css from './MusePreview.module.css'

export type FileEdits = Map<string, { source: string; value: string; copy?: string }>
type Props = { edits: FileEdits; id: string; name: string; source: string; cite: (text: string) => ReactNode }

/** @param props - A freshly authorized source and this window's private edits.
 * @returns A plain text editing surface. Content is never interpreted as HTML.
 */
export function FileText({ edits, id, name, source, cite }: Props) {
  const [entry, set] = useState<{ source:string;value:string;copy?:string }>(() => edits.get(id) ?? { source, value:source })
  const [busy, saving] = useState(false)
  const [error, report] = useState('')
  const conflict = source !== entry.source
  const change = (value: string) => {
    const next = { source:entry.source, value }
    if (source === value) edits.delete(id)
    else edits.set(id, next)
    set(source === value ? { source,value } : next)
    report('')
  }
  const save = async () => {
    if (busy) return
    saving(true)
    report('')
    try {
      const result = await media(previewCopy(name,entry.value))
      if (!result.file) throw Error('未能确认保存结果。')
      const next = { ...entry, copy:result.file }
      if (edits.get(id) === entry) edits.set(id,next)
      set(next)
    } catch (reason) {
      report(reason instanceof Error ? reason.message : '保存失败，请重试。')
    } finally { saving(false) }
  }
  return <div className={css.fileText}>
    {conflict && <p role="alert">原文件已变化。当前保留上次编辑，可保存副本或恢复原文。</p>}
    <textarea aria-label="文件内容" value={entry.value} readOnly={busy} spellCheck={false}
      onChange={(event) => { change(event.currentTarget.value) }}
      onKeyDown={(event) => {
        if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's' && !event.nativeEvent.isComposing) {
          event.preventDefault()
          if (!entry.copy) void save()
        }
      }} />
    {error && <p role="alert">{error}</p>}
    <div className={css.fileBar}>
      <small role="status">{entry.copy ? '副本已保存到资料' : entry.value === source ? '直接修改 · 保留原件' : '仅本窗口暂存'} · {/\.md$/i.test(name) ? 'MD' : 'TXT'}</small>
      <button type="button" disabled={busy || entry.value===source} onClick={()=>{change(source)}}>恢复原文</button>
      {cite(entry.value)}
      {entry.copy ? <button type="button" onClick={()=>{ void media({ op:'reveal',file:entry.copy }).catch(()=>{report('无法显示副本，请从资料中查看。')}) }}>在访达显示</button>
        : <button type="button" className={css.saveFile} disabled={busy} onClick={()=>{ void save() }}>{busy?'保存中…':'保存副本'}</button>}
    </div>
  </div>
}
