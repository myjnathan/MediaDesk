/** A single exported clip stays bound to the reviewed version and account throughout login and processing. */
import { useLayoutEffect, useRef, useState } from 'react'
import { CreatorAccounts } from './CreatorAccounts.tsx'
import { videoFeedback, videoTarget } from './EditorHandoff.ts'
import { latest, type Work } from './studio-store.ts'
import { useSiteDock } from './useSiteDock.ts'
import { useHandoffPreview } from './useHandoffPreview.ts'
import { useStudioEvent } from './useStudioEvent.ts'
import { socialLabels } from './SocialLabels.ts'
import css from './Publish.module.css'

type Props = { work:Work; stamp:string; current:()=>boolean; exit:()=>void; retire:()=>void }
type Reply = Parameters<typeof videoFeedback>[0]
type Feedback = ReturnType<typeof videoFeedback> & {page?:{id:string;digest:string}}
type Bridge = {mediaDeskPlatforms?:(request:object)=>Promise<Reply>}
const t = {
  panel:'抖音视频准备', back:'返回文案', title:'抖音 · 视频', send:'打开并填稿',
  topic:'话题', empty:'未添加', version:'版本', file:'视频素材', body:'正文',
  caution:'核对官网登录账号、正文、原生话题、视频画面和最终转码结果。停在发布前，由你决定是否发布',
  review:'这里只查看已有填稿页。请核对账号和版本，尚未确认本次准备结果',
  pending:'抖音准备结果待核对。请在当前页面检查，避免重复上传',
  checking:'正在核对空白页面、视频处理和文案…', resume:'登录后继续核对',
  recheck:'只核对当前页', rechecking:'正在核对当前页，不会重新上传或填稿…',
  refresh:'重新核对', stale:'版本或账号已变化，请返回重新核对',
  unavailable:'连接结果待核对，请查看官网，避免重复上传', narrow:'请展开官网区域后重新核对',
  focus:'查看已有填稿页', login:'尚未确认登录，请在抖音完成验证',
} as const

/** @param props - Immutable saved video and the Studio revision guard.
 * @returns An account-bound review and embedded preparation page with no submit action.
 */
export function EditorHandoffVideo({work,stamp,current,exit,retire}:Props) {
  const revision = latest(work)
  const target = videoTarget(work.id,revision)
  const [attempt,refresh] = useState(0)
  const handoff = useHandoffPreview(target,true,attempt,stamp,new Set<string>())
  const dock = useSiteDock()
  const [feedback,show] = useState<Feedback>()
  const [progress,working] = useState('')
  const busy = !!progress
  const canRecheck = feedback?.stage === 'recheck' && !!feedback.page
    && feedback.page.id === dock.slot?.id && feedback.page.digest === handoff.binding?.digest
  const active = useRef(false)
  const pending = useRef(false)
  useLayoutEffect(()=>{
    active.current = true
    const changed = ()=>{
      try {
        if (current()) return
      } catch (_unreadable) {
        // A dropped storage guard also retires the native view.
      }
      active.current = false
      retire()
    }
    window.addEventListener('storage',changed)
    return ()=>{
      active.current = false
      window.removeEventListener('storage',changed)
    }
  },[current,retire])
  const prepare = useStudioEvent(async (op:'compose'|'focus'|'recheck')=>{
    const bridge = (window as Window & Bridge).mediaDeskPlatforms
    const binding = handoff.binding
    const readbackOnly = op === 'recheck'
    if (pending.current || (op !== 'focus' && !binding)) return
    if (readbackOnly && (!canRecheck || dock.closing || dock.small)) return
    const valid = ()=>active.current && !document.hidden && current() && (op==='focus' || handoff.current())
    const stale = ()=>{
      if (!active.current) return
      dock.leave()
      handoff.invalidate()
      show({stage:'error',message:t.stale})
    }
    pending.current = true
    working(readbackOnly ? t.rechecking : t.checking)
    try {
      if (!bridge) {
        show({stage:'error',message:t.unavailable})
        return
      }
      if (!valid()) return stale()
      if (feedback?.stage === 'login' && op === 'compose') {
        if (!dock.slot) return stale()
        const login = await bridge({op:'dock-login',...dock.slot})
        if (!valid()) return stale()
        if (login.kind === 'stale') return stale()
        if (login.kind !== 'ready') {
          if (login.kind === 'waiting') show({stage:'login',message:t.login})
          else show({stage:'error',message:login.message || t.pending})
          return
        }
      }
      const bounds = await dock.reserve(target.platform)
      if (!valid()) return stale()
      if (!bounds) {
        dock.leave()
        show({stage:'error',message:t.narrow})
        return
      }
      if (readbackOnly && bounds.id !== dock.slot?.id) return stale()
      const payload = op === 'focus' ? {op,platform:target.platform,dock:bounds}
        : {op:'compose',...target,binding,dock:bounds,...(readbackOnly ? {readbackOnly:true} : {})}
      const result = await bridge(payload)
      if (!valid()) return stale()
      if (result.kind === 'stale') {
        dock.leave()
        handoff.invalidate()
      }
      if (op !== 'focus' && binding) show({...videoFeedback(result),page:{id:bounds.id,digest:binding.digest}})
      else if (result.kind === 'opened') show({stage:'review',message:t.review})
      else show({stage:'error',message:result.message || t.pending})
    } catch {
      if (active.current) show({stage:'error',message:t.pending})
    } finally {
      pending.current = false
      if (active.current) working('')
    }
  })
  const close = async ()=>{
    if (!dock.slot || pending.current) return
    pending.current = true
    working(t.checking)
    try {
      const result = await (window as Window & Bridge).mediaDeskPlatforms?.({op:'dock-close',...dock.slot})
      if (!active.current) return
      if (result?.kind === 'opened') {
        dock.leave()
        show(undefined)
        refresh(n=>n+1)
      } else show({stage:'error',message:t.unavailable})
    } catch {
      if (active.current) show({stage:'error',message:t.unavailable})
    } finally {
      pending.current = false
      if (active.current) working('')
    }
  }
  const status = feedback && <p role={feedback.stage==='error'?'alert':'status'}>{feedback.message}</p>
  if (dock.slot) return <section className={css.webPanel} aria-label={t.panel}>
    <div className={css.web}>
      <div className={css.row}>
        <b>{t.title} · {t.version} {revision.version}</b>
        <button type="button" onClick={exit}>{t.back}</button>
        {feedback?.stage==='login' && <button type="button" disabled={busy || dock.closing} onClick={()=>{void prepare('compose')}}>{t.resume}</button>}
        {canRecheck && <button type="button" disabled={busy || dock.closing || dock.small} onClick={()=>{void prepare('recheck')}}>{t.recheck}</button>}
        <button type="button" disabled={busy} onClick={()=>dock.ask(true)}>{socialLabels.close}</button>
      </div>
      {dock.closing && <div className={css.row}>
        <small>{socialLabels.closeWarning}</small>
        <button type="button" disabled={busy} onClick={()=>dock.ask(false)}>{socialLabels.keep}</button>
        <button type="button" disabled={busy} onClick={()=>{void close()}}>{socialLabels.closeNow}</button>
      </div>}
      {busy ? <p role="status">{progress}</p> : status}
      <div data-site-dock="" ref={dock.node} className={css.viewport}>{dock.small && <small>{t.narrow}</small>}</div>
    </div>
  </section>
  return <section className={css.prepare} aria-label={t.panel}>
    <div className={css.row}>
      <strong>{t.title} · {t.version} {revision.version}</strong>
      <button type="button" onClick={exit}>{t.back}</button>
    </div>
    <h2>{revision.title}</h2>
    <p>{t.file} · {target.files[0]}</p>
    <strong>{t.body}</strong><p className={css.post}>{revision.body}</p>
    <p>{t.topic} · {revision.tags || t.empty}</p>
    <CreatorAccounts platform={target.platform} disabled={busy} onBinding={handoff.accountAction}/>
    <p role="status">{handoff.message}</p>
    <p>{t.caution}</p>
    {status}
    <div className={css.quickFill}>
      <button type="button" className={css.fill} disabled={busy || !handoff.binding}
        onClick={()=>{void prepare('compose')}}>{t.send}</button>
      <button type="button" disabled={busy} onClick={()=>{show(undefined);refresh(n=>n+1)}}>{t.refresh}</button>
      <button type="button" disabled={busy} onClick={()=>{void prepare('focus')}}>{t.focus}</button>
    </div>
  </section>
}
