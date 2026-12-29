/** The current renderer owns unfinished input until the new pane has actually taken focus. */
import { useLayoutEffect, useRef, useState } from 'react'
import css from './ProjectSwitch.module.css'

type Entry = { id: string; name: string; warm?: boolean }
type Reply = { ok: boolean; ticket?: number }
type Bridge = Window & { mediaDeskProjects?: (request: object) => Promise<Reply> }
async function projectCall(request: object): Promise<Reply> {
  try { return await (window as Bridge).mediaDeskProjects?.(request) ?? { ok: false } }
  catch { return { ok: false } }
}

type Request = {
  source: string
  target: Entry
  text: string
  ticket?: number
  edited: number
  composing: boolean
  deferred?: (() => void) | undefined
  committing?: boolean
}
type Phase = 'loading' | 'waiting' | 'error'

/** Keep the previous editor mounted, and never put the temporary text in its draft model. */
export function useProjectSwitch(dismiss?: () => void) {
  const held = useRef(new Map<string, string>())
  const current = useRef<Request | undefined>(undefined)
  const field = useRef<HTMLTextAreaElement>(null)
  const timer = useRef<number | undefined>(undefined)
  const [pending, show] = useState<Request>()
  const [phase, setPhase] = useState<Phase>('loading')
  useLayoutEffect(() => {
    if (pending) field.current?.focus({ preventScroll: true })
  }, [pending, phase])
  useLayoutEffect(() => () => {
    window.clearTimeout(timer.current)
    current.current = undefined
  }, [])

  function remember(request: Request) {
    if (field.current && current.current === request) request.text = field.current.value
    if (request.text) held.current.set(request.target.id, request.text)
    else held.current.delete(request.target.id)
  }
  function close(request: Request) {
    if (current.current !== request) return
    window.clearTimeout(timer.current)
    current.current = undefined
    show(undefined)
  }
  function cancel() {
    const request = current.current
    if (!request) return
    if (request.composing) { request.deferred = cancel; return }
    remember(request)
    close(request)
    void projectCall({ op: 'open', id: request.source })
  }
  async function deliver(request: Request) {
    // A final input may have landed between invoke() and the actual WebContents change.
    remember(request)
    if (request.composing) { request.deferred = () => { void deliver(request) }; return }
    const { text, ticket } = request
    const parked = Array.from(held.current, ([id, value]) => ({ id, text: value }))
      .filter(item => item.id !== request.target.id)
    const result = await projectCall({ op: 'deliver', ticket, text, ...(parked.length ? { parked } : {}) })
    if (current.current !== request) return
    if (result.ok) held.current.clear()
    close(request)
  }
  async function activate(request: Request) {
    if (current.current !== request || !request.ticket || request.composing || request.committing) return
    request.committing = true
    const result = await projectCall({ op: 'activate', id: request.target.id, ticket: request.ticket })
    if (current.current !== request) return
    if (!result.ok) { setPhase('error'); return }
    await deliver(request)
  }
  function schedule(request: Request) {
    window.clearTimeout(timer.current)
    if (current.current !== request || !request.ticket || request.committing) return
    if (request.composing) { setPhase('waiting'); return }
    // Never delay a warm switch for an empty or already settled draft.
    const delay = request.edited + 120 - performance.now()
    if (delay > 0) {
      setPhase('waiting')
      timer.current = window.setTimeout(() => { void activate(request) }, delay)
    } else void activate(request)
  }
  async function select(source: string, target: Entry) {
    const previous = current.current
    if (previous?.composing) {
      previous.deferred = () => { void select(source, target) }
      return
    }
    if (previous) remember(previous)
    const request: Request = {
      source, target, text: held.current.get(target.id) ?? '', edited: -Infinity, composing: false,
    }
    window.clearTimeout(timer.current)
    current.current = request
    dismiss?.()
    show(request)
    setPhase('loading')
    const result = await projectCall({ op: 'stage', id: target.id })
    if (current.current !== request) return
    if (result.ok && result.ticket === 0) { remember(request); close(request); return }
    if (!result.ok || !result.ticket) { setPhase('error'); return }
    request.ticket = result.ticket
    schedule(request)
  }

  const failed = phase === 'error'
  const panel = pending && <section className={css.overlay} data-project-switch={phase}
    data-warm={pending.target.warm && !failed || undefined} aria-label="切换项目">
    <div className={css.center}>
      <h2>{failed ? '未能打开' : phase === 'waiting' ? '准备接续' : '正在打开'}「{pending.target.name}」</h2>
      <p role="status">{failed ? '文字还在，可以继续编辑。请重试或稍后再打开这个项目。'
        : '可以先在下方输入。项目就绪后，文字会接在原有草稿后面。'}</p>
      <div className={css.actions}>
        {failed && <button type="button" onClick={() => { void select(pending.source, pending.target) }}>重试</button>}
        <button type="button" onClick={cancel}>{failed ? '返回原项目' : '取消切换'}</button>
      </div>
    </div>
    <div className={css.card}>
      <textarea ref={field} key={pending.target.id} data-project-draft="" rows={4}
        aria-label={'为' + pending.target.name + '暂存文字'} defaultValue={pending.text}
        placeholder={'先为「' + pending.target.name + '」写几句…'}
        onInput={() => {
          remember(pending)
          pending.edited = performance.now()
          schedule(pending)
        }}
        onCompositionStart={() => { pending.composing = true; window.clearTimeout(timer.current) }}
        onCompositionEnd={() => {
          pending.composing = false
          pending.edited = performance.now()
          queueMicrotask(() => {
            if (current.current !== pending || pending.composing) return
            remember(pending)
            const action = pending.deferred
            pending.deferred = undefined
            if (action) action()
            else schedule(pending)
          })
        }}
        onKeyDown={(event) => {
          event.stopPropagation()
          if (event.key === 'Escape' && !pending.composing && !event.nativeEvent.isComposing) {
            event.preventDefault()
            cancel()
          }
        }}/>
      <small>{pending.target.name} · 临时草稿　仅编辑，不发送</small>
    </div>
  </section>
  return { pending, failed: !!pending && failed, select, cancel, panel, hasText: (id: string) => held.current.has(id) }
}
