/** Reply only to the live desktop Host and its single foreground conversation. */
import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import type { StudioChange, StudioResult } from './studio-contract.ts'
import type { AppFrameProps } from './AppFrame.tsx'
import { focusReview, ImageBatch } from './ImageBatch.tsx'
import { projectDraft } from './studio-actions.ts'
import css from './Studio.module.css'

type Request = { requestId: string; sessionId: string; args: unknown; expiresAt: number }
type Bridge = {
  subscribe: (handle: (r: Request) => void) => () => void
  reply: (id: string, result: StudioResult) => void
  onCancel: (handle: (id: string) => void) => () => void
}
type Review = {
  request: Request
  plan: StudioChange
  source?: { cards?:string[]; paths:string[]; sessionId:string; cwd?:string }
  local: boolean
  expire: () => void
  finish: (allow: boolean, reason?: string, copies?: string[], local?: boolean) => string | undefined
}
const failure = (message: string): StudioResult => ({ ok:false, code:'declined', message })

function projectReview(value: unknown): StudioChange | StudioResult | undefined {
  if (!value || typeof value !== 'object' || !('area' in value) || value.area !== 'projects') return
  const { action, projectName } = value as Record<string, unknown>
  if (action !== 'create' || typeof projectName !== 'string' || !projectName.trim()) return failure('请先确认项目名。')
  const title = '新建项目「' + projectName + '」'
  const commit = () => ({ ok: true, message: '作者已确认。' })
  if (Object.keys(value).every(key => ['area','action','projectName'].includes(key))) {
    return { title, detail: '打开空白项目，当前稿件会保留。', commit }
  }
  const draft = projectDraft(value)
  if (!draft) return failure('请核对平台、标题与正文。')
  const { channel, cards, ...copy } = draft
  return { title, commit,
    detail: [channel, copy.title, copy.body, copy.tags, '文案将填入新项目右侧，保留当前稿件。'].filter(Boolean).join('\n\n'),
    ...(cards ? { batch: { newProject: true, channel, copy, cards, paths: [], existing: [] } } : {}) }
}

/** Both manual and assistant approvals belong to the same foreground session and directory. */
export function useStudioSession(layout: Pick<AppFrameProps,'useSessions'>) {
  const current = layout.useSessions((list) => {
    const owners = Object.values(list.byId).filter(s => (s.retainedBy.mainView ?? 0) > 0)
    return owners.length === 1 ? owners[0]?.id : undefined
  })
  const cwd = layout.useSessions((list) => {
    const session = current ? list.byId[current] : undefined
    const directory = session?.projectionValues?.workingDirectory
    return typeof directory === 'string' ? directory : session?.cwd
  })
  return { current, cwd }
}

/** A model cannot approve its own request by filling an argument. */
export function StudioRequests({ layout, prepare, blocked, onReview }: {
  layout: Pick<AppFrameProps,'useSessions'>
  prepare: (args: unknown) => StudioChange | StudioResult
  blocked: boolean
  onReview?: (visible: boolean) => void
}) {
  const { current, cwd } = useStudioSession(layout)
  const latest = useRef({ prepare, blocked, onReview })
  useLayoutEffect(() => { latest.current = { prepare, blocked, onReview } })
  const [review, display] = useState<Review>()
  useLayoutEffect(() => {
    const bridge = (window as Window & { mediaDeskStudio?: Bridge }).mediaDeskStudio
    if (!bridge || !current) return
    let active: Review | undefined
    let lastSaved: string | undefined
    const cancel = bridge.onCancel((id) => {
      if (!active || active.request.requestId !== id || active.local) return
      if (Date.now() >= active.request.expiresAt) active.expire()
      else active.finish(false,'请求已撤回。')
    })
    const unsubscribe = bridge.subscribe((request) => {
      const respond = (value: StudioResult) => { bridge.reply(request.requestId,value) }
      const valid = () => current === request.sessionId && request.expiresAt > Date.now() && !latest.current.blocked
      if (active?.local) { respond(failure('右侧已有待保存图文，请由作者核对，无需重复生成。')); return }
      if (!valid() || active) { respond(failure('当前会话不可写、请求过期或上个操作仍在等待确认。')); return }
      try {
        const plan = projectReview(request.args) ?? latest.current.prepare(request.args)
        if (!('commit' in plan)) { respond(plan); return }
        const key = plan.canSaveCards ? JSON.stringify(plan.batch) : undefined
        if (key && key === lastSaved) { respond(failure('这篇图文已保存，请先查看作品，勿重复新建。')); return }
        // Leave time for the Host to receive a negative receipt before its own cancellation timer.
        const remaining = request.expiresAt - Date.now()
        const reserve = plan.canSaveCards ? Math.min(5000, Math.floor(remaining / 20)) : 0
        const timer = window.setTimeout(expire, Math.max(0, remaining - reserve))
        function expire() {
          if (active?.request !== request || active.local) return
          if (!active.plan.canSaveCards) { finish(false,'确认已超时。'); return }
          window.clearTimeout(timer)
          active = { ...active, local: true }
          display(active)
          respond(failure('等待确认超时，图文未保存。右侧仍可由作者核对并保存到本机，请勿重复生成。'))
        }
        function finish(allow: boolean, reason = '作者取消了操作。', copies?: string[], local = false): string | undefined {
          if (active?.request !== request || !('commit' in plan)) return '请求已失效。'
          if (allow && !active.local && plan.canSaveCards && Date.now() >= request.expiresAt) expire()
          const detached = active.local
          if (allow && detached !== local) return '等待确认已结束，请再次点击保存到本机。'
          let result = failure(reason)
          if (allow) {
            if (latest.current.blocked || (!detached && !valid())) result = failure('请求已失效。')
            else {
              try { result = plan.commit(copies) }
              catch { result = failure('记录已变化或保存失败，请重新读取后核对。') }
            }
            if (detached && !result.ok) return result.message
            if (result.ok && key) lastSaved = key
          }
          window.clearTimeout(timer)
          active = undefined
          display(undefined)
          latest.current.onReview?.(false)
          if (!detached) respond(result)
          return result.ok ? undefined : result.message
        }
        active = { request, plan, finish, expire, local: false,
          ...(plan.batch ? { source: { paths: plan.batch.paths,
            ...(plan.batch.cards ? { cards: plan.batch.cards } : {}), sessionId: current, ...(cwd ? { cwd } : {}) } } : {}) }
        display(active)
        latest.current.onReview?.(true)
      } catch { respond(failure('无法核对项目内容，操作已停止。')) }
    })
    return () => { unsubscribe(); cancel(); active?.finish(false,'已离开原会话。') }
  }, [current,cwd])
  const approveImages = useCallback(async (ids: string[]) => {
    if (!review) return '请求已失效。'
    if (review.plan.canSaveCards) {
      const project = (window as Window & { mediaDeskProjects?: (request: object) => Promise<{ ok: boolean }> }).mediaDeskProjects
      if (!project || (await project({ op: 'active' })).ok !== true) return '项目已切换，请回到原项目核对。'
    }
    return review.finish(true, undefined, ids, review.local)
  }, [review])
  const cancelImages = useCallback((reason?: string) => { review?.finish(false,reason) },[review])
  if (!review) return null
  if (review.source && review.plan.batch) return <ImageBatch key={review.request.requestId}
    source={review.source} existing={review.plan.batch.existing} post={review.plan.batch}
    title={review.plan.title} detail={review.plan.detail}
    local={review.local} canSaveCards={review.plan.canSaveCards}
    commit={approveImages} cancel={cancelImages} />
  const removing = review.plan.title.startsWith('移除')
  return <section ref={focusReview} tabIndex={-1} className={css.approval} data-studio-review aria-label="确认工作室操作"
    onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); review.finish(false) } }}>
    <small>我的分身 · 本次操作需要你确认</small>
    <h2>{review.plan.title}</h2>
    <pre>{review.plan.detail}</pre>
    <footer><button type="button" onClick={() => { review.finish(false) }}>取消</button>
      <button type="button" className={css.primary} data-remove={removing || undefined}
        onClick={() => { review.finish(true) }}>{removing ? '确认移除' : '确认' + review.plan.title.slice(0,2)}</button></footer>
  </section>
}
