/** The local draft survives cancellation until a Studio blank accepts it. */
import { useCallback, useEffect, useRef, useState } from 'react'
import type { WorkspaceBrowserProps } from '../contract/slots.ts'
import css from './StudioHistory.module.css'

/**
 * @param props - Workspace navigation, access and editor visibility.
 * @returns A local text editor while the Host resolves a new chat.
 */
export function StudioNewChat({ openStudioChat, onDraftingChange, useRemoteAccess, t }: Pick<WorkspaceBrowserProps,
  'openStudioChat' | 'onDraftingChange' | 'useRemoteAccess' | 't'>) {
  const allowed = useRemoteAccess('session/create')
  const [state, show] = useState<'idle' | 'opening' | 'failed'>('idle')
  const attempt = useRef<AbortController | undefined>(undefined)
  const text = useRef('')
  const composition = useRef<ReturnType<typeof Promise.withResolvers<void>> | undefined>(undefined)
  const input = useRef<HTMLTextAreaElement>(null)
  const cancel = useCallback(() => {
    if (!attempt.current) return
    attempt.current.abort()
    attempt.current = undefined
    composition.current?.resolve()
    composition.current = undefined
    show('idle')
    onDraftingChange?.(false)
  }, [onDraftingChange])
  const begin = useCallback(() => {
    if (!allowed || !openStudioChat) {
      window.dispatchEvent(new Event('mediadesk:unavailable'))
      return
    }
    if (attempt.current && !attempt.current.signal.aborted) {
      input.current?.focus()
      return
    }
    window.dispatchEvent(new Event('mediadesk:conversation'))
    const controller = new AbortController()
    attempt.current = controller
    show('opening')
    onDraftingChange?.(true)
    const settle = (opened: boolean) => {
      if (controller.signal.aborted) return
      if (!opened) { controller.abort(); show('failed'); return }
      text.current = ''
      cancel()
    }
    void openStudioChat(controller.signal, async () => {
      if (composition.current) await composition.current.promise
      return text.current
    }).then(settle, () => { settle(false) })
  }, [allowed, cancel, onDraftingChange, openStudioChat])
  useEffect(() => {
    window.addEventListener('mediadesk:new-chat', begin)
    window.addEventListener('mediadesk:history', cancel)
    window.addEventListener('mediadesk:conversation', cancel)
    return () => {
      window.removeEventListener('mediadesk:new-chat', begin)
      window.removeEventListener('mediadesk:history', cancel)
      window.removeEventListener('mediadesk:conversation', cancel)
    }
  }, [begin, cancel])
  useEffect(() => () => { cancel() }, [cancel])
  useEffect(() => { if (!allowed) cancel() }, [allowed, cancel])
  useEffect(() => { if (state === 'opening') input.current?.focus() }, [state])

  if (state === 'idle') return null
  return <section className={css.history} aria-label={t('history.new')}>
    <div className={css.heading}>
      <h2>{t('history.new')}</h2>
      <button type="button" onClick={cancel}>{t('history.back')}</button>
    </div>
    {state === 'failed'
      ? <button type="button" onClick={begin}>{t('history.retry')}</button>
      : <span role="status">{t('history.starting')}</span>}
    <textarea className={css.draft} aria-label={t('history.draft')} defaultValue={text.current} ref={input}
      onChange={(e) => { text.current = e.target.value }}
      onCompositionStart={() => { composition.current ??= Promise.withResolvers<void>() }}
      onCompositionEnd={(event) => {
        text.current = event.currentTarget.value
        composition.current?.resolve()
        composition.current = undefined
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && !event.nativeEvent.isComposing) cancel()
      }} />
  </section>
}
