/** H5 work belongs to the current CLI account, independently of editor drafts and web profiles. */
import { useState } from 'react'
import { socialLabels as t, stationIssues } from './SocialLabels.ts'
import css from './Publish.module.css'
import social from './Social.module.css'

type Action = 'station-check' | 'station-list' | 'station-guide'
type Response =
  | { kind: 'station'; state: keyof typeof stationIssues }
  | { kind: 'station'; state: 'ready'; version: string }
  | { kind: 'station'; state: 'works'; version: string; tasks: { title: string; status: string }[] }
  | { kind: 'manual' | 'opened' | 'error'; message: string }
type Bridge = { mediaDeskPlatforms?: (request: { op: Action; platform: 'douyin' }) => Promise<Response> }
const messages = { 'station-check': t.checking, 'station-list': t.reading, 'station-guide': t.opening }

function notice(result: Response) {
  if (result.kind !== 'station') return result.message
  if (result.state === 'ready') return 'CLI ' + result.version + ' · ' + t.ready
  if (result.state === 'works') {
    if (!result.tasks.length) return t.empty
    return t.results + ' · ' + String(result.tasks.length)
  }
  return stationIssues[result.state] ?? t.unavailable
}

/** @returns A user-initiated connection check and an optional, page-local list. */
export function SocialStation() {
  const [reply, show] = useState<Response>()
  const [busy, working] = useState<Action>()
  const run = async (op: Action) => {
    if (busy) return
    working(op)
    show(undefined)
    try {
      const bridge = (window as Window & Bridge).mediaDeskPlatforms
      if (!bridge) { show({ kind: 'error', message: t.desktop }); return }
      show(await bridge({ op, platform: 'douyin' }))
    } catch { show({ kind: 'error', message: t.unavailable }) }
    finally { working(undefined) }
  }
  const canRead = reply?.kind === 'station' && (reply.state === 'ready' || reply.state === 'works')
  const tasks = reply?.kind === 'station' && reply.state === 'works' ? reply.tasks : []
  return <section className={css.site} aria-label={t.station} aria-busy={!!busy}>
    <div className={css.row}>
      <div className={css.identity}><b>{t.station} <small>· {t.interactive}</small></b></div>
      <button type="button" disabled={!!busy} onClick={() => { void run('station-check') }}>{t.check}</button>
      <button type="button" disabled={!!busy} onClick={() => { void run('station-guide') }}>{t.guide}</button>
    </div>
    <p>{t.scope}</p>
    {busy && <p role="status">{messages[busy]}</p>}
    {reply && <p role={reply.kind === 'error' ? 'alert' : 'status'}>{notice(reply)}</p>}
    {canRead && <div className={css.row}>
      <button type="button" onClick={() => { void run('station-list') }}>{t.read}</button>
      <button type="button" onClick={() => { show(undefined) }}>{t.hide}</button>
    </div>}
    {!!tasks.length && <ol className={social.works} aria-label={t.results}>
      {tasks.map((task, index) => <li key={String(index) + task.title}>
        <span dir="auto">{task.title}</span> <small>{task.status}</small>
      </li>)}
    </ol>}
  </section>
}
