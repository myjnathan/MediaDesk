/** Receive only a foreground pane's own unsent text. No draft content travels in window events. */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { LexicalEditor } from 'lexical'
import css from './ProjectInbox.module.css'

type Draft = { ticket: number; text: string; auto: boolean }
type Activation = { ticket: number; session?: string }
type Reply = { ok: boolean; draft?: Draft; activation?: Activation }
type Bridge = (request: object) => Promise<Reply>
type Props = {
  session: string | undefined
  editor: LexicalEditor | null
  editable: boolean
  append: ((text: string) => boolean) | undefined
}
// A slot can remount or receive a duplicate notification before the acknowledgement arrives.
const claimed = new WeakMap<Bridge, Map<number, string | false>>()

export function ProjectInbox({ session, editor, editable, append }: Props) {
  const bridge = (window as Window & { mediaDeskProjects?: Bridge }).mediaDeskProjects
  const [draft, setDraft] = useState<Draft>()
  const [activation, setActivation] = useState<Activation>()
  const focused = useRef<number | undefined>(undefined)
  const revealed = useRef<number | undefined>(undefined)
  const [manual, manualOnly] = useState(false)
  const [hidden, hide] = useState(false)
  const generation = useRef(0)
  const refresh = useCallback(() => {
    if (!bridge) return
    const request = ++generation.current
    void bridge({ op: 'incomingDraft' }).then((result) => {
      if (request !== generation.current || !result?.ok) return
      const { activation, draft: next } = result
      if (activation) setActivation(activation)
      if (!next) return
      if (claimed.get(bridge)?.get(next.ticket) === false) {
        void bridge({ op: 'acceptDraft', ticket: next.ticket }).catch(() => undefined)
        return
      }
      if (next.auto && session && editable && (!activation || activation.session === session)
        && window.innerWidth <= 850 && revealed.current !== next.ticket
        && !document.querySelector('[data-media-composer],[data-work-focus],[data-project-switch],dialog[open]')) {
        revealed.current = next.ticket
        window.dispatchEvent(new Event('mediadesk:conversation'))
      }
      setDraft(previous => previous?.ticket === next.ticket && previous.auto === next.auto ? previous : next)
    }).catch(() => undefined)
  }, [bridge, editable, session])

  useEffect(() => {
    if (!bridge) return
    refresh()
    window.addEventListener('mediadesk:projects-changed', refresh)
    window.addEventListener('focus', refresh)
    return () => {
      generation.current++
      window.removeEventListener('mediadesk:projects-changed', refresh)
      window.removeEventListener('focus', refresh)
    }
  }, [bridge, refresh])
  useEffect(() => {
    if (bridge && editable && session && editor?.getRootElement()) {
      void bridge({ op: 'composerReady', session }).catch(() => undefined)
    }
  }, [bridge, editable, session, editor])

  useLayoutEffect(() => {
    if (!activation || activation.ticket === focused.current || !editor || !editable || activation.session !== session) return
    focused.current = activation.ticket
    const root = editor.getRootElement()
    if (root && !root.closest('[inert],[hidden]') && !document.querySelector('[data-media-composer],dialog[open]')
      && (document.activeElement === document.body || document.activeElement?.matches('[data-select-project]'))) {
      root.focus({ preventScroll: true })
      editor.focus()
    }
  }, [activation, session, editable, editor])

  const insert = useCallback((automatic: boolean) => {
    if (!bridge || !draft || !session || !editor || !append) return
    const state = claimed.get(bridge) ?? new Map<number, string | false>()
    claimed.set(bridge, state)
    const { ticket, text } = draft
    if (!state.has(ticket)) state.set(ticket, session)
    const owner = state.get(ticket)
    if (owner === false || (automatic && (!draft.auto || manual || owner !== session))) return
    if (automatic && activation && (activation.ticket !== ticket || activation.session !== session)) {
      manualOnly(true)
      return
    }
    const root = editor.getRootElement()
    if (!editable || !root?.isConnected || !editor.isEditable() || editor.isComposing()
      || root.closest('[inert],[hidden]') || document.querySelector('[data-media-composer],dialog[open]')
      || root.checkVisibility?.() === false) {
      manualOnly(true)
      return
    }
    if (!append(text)) { manualOnly(true); return }
    state.set(ticket, false)
    setDraft(undefined)
    manualOnly(false)
    hide(false)
    root.focus({ preventScroll: true })
    editor.focus()
    void bridge({ op: 'acceptDraft', ticket }).then((result) => {
      if (result?.ok) { state.delete(ticket); refresh() }
    }).catch(() => undefined)
  }, [activation, append, bridge, draft, editable, editor, manual, refresh, session])
  useLayoutEffect(() => { insert(true) }, [insert])
  if (!draft) return null
  return createPortal(<section className={css.recovery} data-project-recovery="" aria-label="切换时暂存的文字">
    {hidden ? <button type="button" onClick={() => { hide(false) }}>查看暂存文字</button> : <>
      <p role="status">文字仍在，回到可编辑的对话后可以接续。</p>
      <textarea aria-label="待接续的文字" readOnly value={draft.text} rows={2}/>
      <div>
        <button type="button" onClick={() => { hide(true) }}>稍后</button>
        <button type="button" disabled={!editable || !session} onClick={() => { insert(false) }}>加入当前草稿</button>
      </div>
    </>}
  </section>, document.body)
}
