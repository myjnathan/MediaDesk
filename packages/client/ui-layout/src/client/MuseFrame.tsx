/** The studio keeps one conversation mounted while history replaces its visible area. */
import { useContext, useEffect, useRef, useState } from 'react'
import type { AppFrameProps } from './AppFrame.tsx'
import { CreatorContext } from './StudioCompanion.tsx'
import { DocumentTitle } from './DocumentTitle.tsx'
import css from './AppFrame.module.css'

/**
 * Retain the editor, host notices and Settings without mounting the developer workspace.
 * @param props - Root bindings shared with the desktop frame.
 * @returns The conversation and its local history.
 */
export function MuseFrame({ renderSlot, useSessions, usePanelInfo, actions }: AppFrameProps) {
  const [history, showHistory] = useState(false)
  const [drafting, setDrafting] = useState(false)
  const covered = history || drafting
  const [unavailable, warn] = useState(false)
  const studio = useContext(CreatorContext)
  const conversation = useRef<HTMLDivElement>(null)
  const returnTo = useRef<HTMLElement | null>(null)
  const restore = useRef(false)
  const panel = usePanelInfo(state => state.activePanelId)
  useEffect(() => {
    if (panel === null) return
    actions.selectPanel(null)
    if (panel === 'plugins') window.dispatchEvent(new CustomEvent('mediadesk:extensions', { detail: 'suites' }))
    else if (panel === 'schedules') window.dispatchEvent(new CustomEvent('mediadesk:tasks'))
    else warn(true)
  }, [actions, panel])
  useEffect(() => {
    const open = () => {
      if (!history) returnTo.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
      showHistory(true)
    }
    const back = () => {
      restore.current = history
      showHistory(false)
    }
    const refuse = () => { warn(true) }
    const escape = (event: KeyboardEvent) => {
      if (!history || event.key !== 'Escape' || event.defaultPrevented || event.isComposing) return
      if (document.querySelector('[aria-modal="true"], dialog[open], [role="menu"]')) return
      back()
    }
    window.addEventListener('mediadesk:history', open)
    window.addEventListener('mediadesk:conversation', back)
    window.addEventListener('mediadesk:unavailable', refuse)
    window.addEventListener('keydown', escape)
    return () => {
      window.removeEventListener('mediadesk:history', open)
      window.removeEventListener('mediadesk:conversation', back)
      window.removeEventListener('mediadesk:unavailable', refuse)
      window.removeEventListener('keydown', escape)
    }
  }, [history])
  useEffect(() => {
    if (drafting) {
      restore.current = true
      returnTo.current = null
    }
    if (covered || !restore.current) return
    restore.current = false
    const previous = returnTo.current
    if (!previous && document.activeElement !== document.body) return
    const target = previous?.isConnected && previous !== document.body ? previous
      : conversation.current?.querySelector<HTMLElement>('[contenteditable="true"]')
    target?.focus({ preventScroll: true })
  }, [covered, drafting])

  return <div className={css.museFrame}>
    <DocumentTitle productTitle="MediaDesk Preview" useSessions={useSessions} usePanelInfo={usePanelInfo} />
    <div ref={conversation} className={css.museConversation} data-history={covered || undefined}
      {...covered ? { inert: 'inert' } as object : {}}>
      {renderSlot('main', {}, { entryKey: 'conversation' })}
    </div>
    {renderSlot('sidebar', { collapsed: !history, drawer: false, animating: false, width: 0, workId: studio?.work.id, onDraftingChange: setDrafting })}
    <div className={css.overlayLayer} data-shell-overlay>{renderSlot('shell.overlay', {})}</div>
    {unavailable && <div className={css.unavailable} role="status">
      此工具尚未接入工作室。当前草稿已保留。
      <button type="button" onClick={() => { warn(false) }}>知道了</button>
    </div>}
  </div>
}
