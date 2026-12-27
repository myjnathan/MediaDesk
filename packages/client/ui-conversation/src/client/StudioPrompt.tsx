/** Apply only to the single foreground conversation, never an arbitrary session retained in the background. */
import { useState, useSyncExternalStore } from 'react'
import type { PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { SessionId } from '@deepseek-ai/dsh-session/types'

type Props = PropsRuntime<'shell.prompt'> & {
  append: (target: SessionId, prompt: string) => boolean
}
type Turn = { getSnapshot: () => number | undefined; subscribe: (notify: () => void) => () => void }
type StopProps = PropsRuntime<'shell.stop'> & {
  current: (id: SessionId) => Turn | undefined
  cancel: (id: SessionId, source: Turn, turn: number) => Promise<void>
}

function DraftCommand({ target, label, prompt, completed, append, useSessionAccess }: Props & { target: SessionId }) {
  const allowed = useSessionAccess(target, 'session/prompt')
  return <button type="button" disabled={!allowed || !prompt.trim()} onClick={() => {
    if (allowed) completed(append(target, prompt))
  }}>{label}</button>
}

/** @param props - The unsubmitted text and bound editor. @returns Only the editable main Session can accept drafts. */
export function StudioPrompt(props: Props) {
  const target = props.useSessions((state) => {
    const owners = Object.values(state.byId).filter(row => (row.retainedBy.mainView ?? 0) > 0)
    return owners.length === 1 ? owners[0]?.id : undefined
  })
  return target ? <DraftCommand key={target} {...props} target={target} /> : <button type="button" disabled>{props.label}</button>
}

function Cancellation({ id, source, cancel, useSessionAccess }: StopProps & { id: SessionId; source: Turn }) {
  const allowed = useSessionAccess(id, 'session/cancel')
  const turn = useSyncExternalStore(source.subscribe, source.getSnapshot)
  const [state, update] = useState<{ turn: number; label: string }>()
  if (!allowed || turn === undefined) return null
  const message = state?.turn === turn ? state.label : ''
  const stop = async () => {
    if (message || source.getSnapshot() !== turn) return
    update({ turn, label: '请求停止…' })
    try {
      await cancel(id, source, turn)
      update({ turn, label: '已请求停止，请核对目标窗口。' })
    } catch { update({ turn, label: '停止结果未确认，请在对话中核对。' }) }
  }
  return message ? <span role="status">{message}</span>
    : <button type="button" onClick={() => { void stop() }}>停止本轮并接管</button>
}

/** @param props - Active application session id and the existing scoped cancellation action.
 * @returns Cancel this turn only while the same foreground Session is still running.
 */
export function StudioStop(props: StopProps) {
  const target = props.useSessions((state) => {
    const owners = Object.values(state.byId).filter(row => (row.retainedBy.mainView ?? 0) > 0)
    const row = owners[0]
    return owners.length === 1 && row?.running && row.id === props.conversation ? row.id : undefined
  })
  if (!target) return null
  const source = props.current(target)
  return source ? <Cancellation {...props} key={target} id={target} source={source} /> : null
}
