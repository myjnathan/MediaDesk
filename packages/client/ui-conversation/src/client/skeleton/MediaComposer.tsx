import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import css from './MediaComposer.module.css'

interface Target {
  id: string
  assetId?: string
  label: string
  kind: 'picture' | 'movie'
  sessionId: string
}

// In-memory only, scoped by conversation and source. A dock switch retires the editor,
// but not its unsent instruction. No paths or prompts enter persistent settings.
const drafts = new Map<string, string>()

/** The regular editor remains mounted with its own draft, queue and attachments. */
export function MediaComposer({ sessionId, busy, restore, transfer }: {
  sessionId: string
  busy: boolean
  restore: () => void
  transfer?: (text: string) => boolean
}) {
  const [target, select] = useState<Target>()
  const [editing, edit] = useState<string>()
  const back = useCallback(() => { edit(undefined) }, [])
  const returning = useRef(false)
  useLayoutEffect(() => {
    if (editing || !returning.current) return
    returning.current = false
    // A target disappearing must not steal focus from the author's next control.
    if (document.activeElement === document.body) restore()
  }, [editing, restore])
  useEffect(() => {
    const receive = (event: Event) => {
      if (!(event instanceof CustomEvent)) return
      const detail = event.detail as Target | null
      const next = detail?.sessionId === sessionId && detail.id &&
        (detail.kind === 'picture' || detail.kind === 'movie') ? detail : undefined
      select(next)
      // Availability is not intent. Only a range update on the same source keeps local mode.
      edit(previous => previous === (next?.assetId ?? next?.id) ? previous : undefined)
    }
    window.addEventListener('alca:media-target', receive)
    window.dispatchEvent(new Event('alca:media-query'))
    return () => { window.removeEventListener('alca:media-target', receive) }
  }, [sessionId])
  if (!target || target.sessionId !== sessionId) return null
  const asset = target.assetId ?? target.id
  if (editing !== asset) return <div className={css.picks}>
    <button type="button" disabled={busy} onClick={() => {
      returning.current = true
      edit(asset)
    }}>{target.kind === 'movie' ? '剪视频' : '改图片'}</button>
    <span>{target.label}</span>
  </div>
  return <MediaPrompt key={asset} target={target} busy={busy} back={back} transfer={transfer}/>
}

function MediaPrompt({ target, busy, back, transfer }: {
  target: Target
  busy: boolean
  back: () => void
  transfer: ((text: string) => boolean) | undefined
}) {
  const key = JSON.stringify([target.sessionId, target.assetId ?? target.id])
  const [draft, change] = useState(() => drafts.get(key) ?? '')
  const write = (text: string) => {
    drafts.delete(key)
    if (text) {
      drafts.set(key, text)
      if (drafts.size > 80) {
        const oldest = drafts.keys().next()
        if (!oldest.done) drafts.delete(oldest.value)
      }
    }
    change(text)
  }
  const [error, report] = useState(false)
  const [transferError, rejectTransfer] = useState(false)
  const input = useRef<HTMLTextAreaElement>(null)
  const composing = useRef(false)
  useLayoutEffect(() => { input.current?.focus({ preventScroll: true }) }, [])
  const movie = target.kind === 'movie'
  const samples = movie ? ['剪掉开头 2 秒', '选段调暖一点', '加字幕「风起云涌」'] : ['调暖一点', '放大 15%', '提亮 12%']
  const submit = () => {
    const prompt = draft.trim()
    if (!prompt || busy) return
    const refused = window.dispatchEvent(new CustomEvent('alca:media-prompt', {
      cancelable: true, detail: { id: target.id, prompt },
    }))
    rejectTransfer(false)
    report(refused)
    if (!refused) write('')
    input.current?.focus()
  }
  return <div className={css.media} data-media-composer>
    <div className={css.picks}>{samples.map(text =>
      <button key={text} type="button" onClick={() => { write(text); rejectTransfer(false); report(false); input.current?.focus() }}>{text}</button>)}</div>
    <div className={css.card}>
      <div className={css.row}>
        <span>{target.label}</span>
        {movie && <button type="button" onClick={() => {
          window.dispatchEvent(new CustomEvent('alca:media-reset-range', { detail: { id: target.id } }))
        }}>全片</button>}
        <button type="button" onClick={back}>改文案</button>
      </div>
      <textarea aria-label="给小雀留言" ref={input} value={draft} rows={2} maxLength={200}
        placeholder={movie ? '告诉小雀怎么剪，或拖动右侧选段…' : '告诉小雀这张图要怎么改…'}
        onChange={(e) => { write(e.target.value); rejectTransfer(false); report(false) }}
        onCompositionStart={() => { composing.current = true }}
        onCompositionEnd={() => { composing.current = false }}
        onKeyDown={(e) => {
          if (e.key !== 'Enter' || e.shiftKey || composing.current || e.nativeEvent.isComposing || e.keyCode === 229) return
          e.preventDefault()
          e.stopPropagation()
          if (!e.repeat) submit()
        }}/>
      {error && <div className={css.warning} role="alert">
        <span>{transferError ? '对话暂不可写，原文已保留。' : '未应用修改。可以换个说法，或带到对话后再发送。'}</span>
        {transfer && <button type="button" onClick={() => {
          if (!transfer(draft)) { rejectTransfer(true); return }
          report(false)
          write('')
          back()
        }}>带到对话</button>}
      </div>}
      <div className={css.row}>
        <button type="button" onClick={() => {
          window.dispatchEvent(new CustomEvent('alca:media-import', { detail: { id: target.id } }))
        }}>＋ 导入</button>
        <small>本地预览 · 采用后暂存</small>
        <button type="button" className={css.send} aria-label="预览修改" disabled={busy || !draft.trim()} onClick={submit}>↑</button>
      </div>
    </div>
  </div>
}
