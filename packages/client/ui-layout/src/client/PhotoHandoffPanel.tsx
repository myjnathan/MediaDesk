import { PhotoCompare } from './PhotoCompare.tsx'
import { randomUUID } from '@deepseek-ai/dsh-util-crypto'
import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import type { AppFrameProps } from './AppFrame.tsx'
import ui from './EditorHandoff.module.css'
import { zh as t } from './locales/photo-handoff.ts'
import { media } from './studio-media.ts'

type Ticket = { ticket: string; editor: '预览' | 'Adobe Photoshop' }
type Reply = { ok: boolean; name?: string; error?: string; changed?: boolean; bytes?: Uint8Array }
type PhotoWindow = Window & { mediaDeskEditor?: (request: object) => Promise<Reply> }
type Props = {
  layout: AppFrameProps
  file: string
  binding: string
  position: number
  running: boolean
  replace: (position: number, file: string) => void
}

function restore(key: string): Ticket | undefined {
  try {
    const raw = localStorage.getItem(key)
    if (!raw) return
    const { ticket, editor } = JSON.parse(raw) as { ticket?: unknown; editor?: unknown }
    if (typeof ticket === 'string' && (editor === '预览' || editor === 'Adobe Photoshop')) return { ticket, editor }
  } catch { return }
}

/** Bind a working copy to one page. A new page must remount the panel.
 * @param props - Current Studio scope and journal writer.
 * @returns Photo controls when the desktop bridge is available.
 */
export function PhotoHandoffPanel(props: Props) {
  const { file, layout, position, running, replace } = props
  const [steps,history]=useState<{ before:string; after:string }[]>([])
  const undo=steps.at(-1)
  const [notice, report] = useState('')
  const apply = useCallback((after: string) => {
    replace(position, after)
    history(items=>[...(items.at(-1)?.after===file?items:[]),{ before:file,after }])
    report('')
  }, [position, file, replace])
  if (!(window as PhotoWindow).mediaDeskEditor) return null
  return <details className={ui.panel}>
    <summary>{t.title}</summary>
    <div className={ui.content}>
      {undo?.after === file && <div className={ui.actions}>
        <PhotoCompare key={file} before={undo.before} file={file} running={running} apply={apply}/>
        <button type="button" disabled={running} onClick={() => {
          try {
            replace(position, undo.before)
            history(items=>items.slice(0,-1))
            report('')
          } catch { report(t.failed) }
        }}>{t.undo}</button>
        {!running && layout.renderSlot('shell.prompt', {
          label: t.resume, prompt: t.prompt(position + 1), completed: (ok) => { report(ok ? t.inserted : t.retry) },
        })}
      </div>}
      {notice && <span role="status">{notice}</span>}
      <Checkout key={file} {...props} apply={apply} />
    </div>
  </details>
}

function Checkout({ file, binding, running, apply }: Props & { apply: (next: string) => void }) {
  const key = 'alca.photo.v1.' + JSON.stringify([binding, file])
  const [copy, select] = useState(() => restore(key))
  const [notice, report] = useState('')
  const [busy, setBusy] = useState(false)
  const generation = useRef(0)
  useLayoutEffect(() => () => { generation.current++ }, [binding, file, running])

  async function exchange(editor?: Ticket['editor']) {
    const bridge = (window as PhotoWindow).mediaDeskEditor
    if (!bridge || busy || running) return
    const id = ++generation.current
    setBusy(true)
    report('')
    try {
      const next = editor ? { editor, ticket: randomUUID() } : copy
      if (!next) return
      if (editor) {
        localStorage.setItem(key, JSON.stringify(next))
        select(next)
      }
      const current = () => id === generation.current && restore(key)?.ticket === next.ticket
      if (!current()) throw Error()
      const result = await bridge({ ...next, scope: binding, file, op: editor ? 'photo-open' : 'photo-read' })
      if (!current()) return
      if (!result.ok) {
        if (editor && !result.name) {
          localStorage.removeItem(key)
          select(undefined)
        }
        report(result.error || t.failed)
        return
      }
      if (editor) return
      if (result.changed === false) { report(t.unchanged); return }
      if (!result.changed || !result.bytes) throw Error()
      const bytes = new Uint8Array(result.bytes)
      const decoded = await createImageBitmap(new Blob([bytes], { type: 'image/png' }))
      decoded.close()
      if (!current()) return
      const output = await media({ op: 'image', bytes })
      if (!output.file) throw Error()
      if (current()) apply(output.file)
    } catch { report(t.failed) }
    finally { setBusy(false) }
  }

  return <>
    <span>{copy ? copy.editor + ' · ' + t.save : t.intro}</span>
    <div className={ui.actions}>
      {copy ? <>
        <button type="button" disabled={running || busy} onClick={() => { void exchange() }}>{t.read}</button>
        <button type="button" disabled={busy} onClick={() => {
          try {
            if (restore(key)?.ticket === copy.ticket) localStorage.removeItem(key)
            select(undefined)
            report('')
          } catch { report(t.failed) }
        }}>{t.forget}</button>
      </> : <>
        <button type="button" disabled={running || busy} onClick={() => { void exchange('预览') }}>{t.preview}</button>
        <button type="button" disabled={running || busy} onClick={() => { void exchange('Adobe Photoshop') }}>{t.photoshop}</button>
      </>}
    </div>
    {(busy || notice) && <span role="status">{busy ? t.pending : notice}</span>}
  </>
}
