import type { StageDraft } from './FirstDraft.tsx'
/** Reply only to the live desktop Host and its single foreground conversation. */
import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import { useStudioText } from './StudioText.tsx'
import type { StudioChange, StudioResult, StudioTextEditor } from './studio-contract.ts'
import type { AppFrameProps } from './AppFrame.tsx'
import { focusReview, ImageBatch } from './ImageBatch.tsx'
import { projectDraft } from './studio-actions.ts'
import css from './Studio.module.css'

type Request = {
  localDraft?: { editor:string;key:string }
  turn?: number
  requestId: string
  sessionId: string
  args: unknown
  expiresAt: number
}
type Bridge = {
  subscribe: (handle: (r: Request) => void) => () => void
  reply: (id: string, result: StudioResult) => void | Promise<StudioResult | undefined>
  onCancel: (handle: (id: string) => void) => () => void
}
type Review = {
  request: Request
  plan: StudioChange
  source?: { cards?:string[]; paths:string[]; sessionId:string; cwd?:string }
  directory: string | undefined
  local: boolean
  ready: () => void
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
export function StudioRequests({ layout, stage, prepare, blocked, onReview, onFailure, textEditor, onComparison }: {
  stage?:StageDraft | undefined
  textEditor?: StudioTextEditor | undefined
  layout: Pick<AppFrameProps,'useSessions'>
  prepare: (args: unknown) => StudioChange | StudioResult
  blocked: boolean
  onFailure?: (message: string) => void
  onReview?: (visible: boolean) => void
  onComparison?: (visible: boolean) => void
}) {
  const { current, cwd } = useStudioSession(layout)
  const { prepareText, dismiss, panel, comparing } = useStudioText(textEditor,current,cwd,blocked,onFailure)
  useLayoutEffect(() => {
    if (!comparing) return
    onComparison?.(true)
    return () => { onComparison?.(false) }
  },[comparing,onComparison])
  const sessions = layout.useSessions(list => list.byId)
  const ids = layout.useSessions(list => list.ids)
  const latest = useRef({ stage, comparing, prepare, blocked, onReview, onFailure, current, cwd, sessions, ids })
  const [review, display] = useState<Review>()
  const inbox = useRef(new Map<string, Review>())
  const visible = useRef<Review | undefined>(undefined)
  const saved = useRef(new Map<string, string>())
  // An export awaiting the foreground check must not commit after A → B → A.
  const generation = useRef(0)
  const sync = useCallback(() => {
    const { current, cwd, onReview } = latest.current
    const next = current ? inbox.current.get(current) : undefined
    const show = next?.directory === cwd ? next : undefined
    const old = visible.current
    if (old === show) return
    if (old?.request !== show?.request) generation.current++
    visible.current = show
    display(show)
    if (old?.request !== show?.request) onReview?.(!!show)
  }, [])
  useLayoutEffect(() => {
    latest.current = { stage, comparing, prepare, blocked, onReview, onFailure, current, cwd, sessions, ids }
    for (const [id,item] of inbox.current) {
      const row = sessions[id as keyof typeof sessions]
      if (!row || !ids.includes(row.id) || (current === id && cwd !== item.directory)) {
        item.finish(false, '原会话或目录已失效。')
      } else if (!item.local && item.request.expiresAt <= Date.now()) item.expire()
    }
    for (const id of saved.current.keys()) {
      if (!sessions[id as keyof typeof sessions]) saved.current.delete(id)
    }
    sync()
  })
  useLayoutEffect(() => {
    const candidate = (window as Window & { mediaDeskStudio?: Bridge }).mediaDeskStudio
    if (!candidate) return
    const bridge = candidate
    const pending = inbox.current
    const staging=new Set<string>()
    const cancel = bridge.onCancel((id) => {
      staging.delete(id)
      dismiss(id)
      for (const item of pending.values()) {
        if (item.request.requestId !== id || item.local) continue
        if (Date.now() >= item.request.expiresAt) item.expire()
        else item.finish(false,'请求已撤回。')
        return
      }
    })
    const unsubscribe = bridge.subscribe((request) => {
      const respond = (value: StudioResult) => { bridge.reply(request.requestId,value) }
      const id = request.sessionId
      const state = latest.current
      const args = request.args
      const media = !!args && typeof args === 'object' && 'area' in args && args.area === 'media'
      const unavailable = () => respond(failure('当前会话不可写、请求过期或上个操作仍在等待确认。'))
      if (!(request.expiresAt > Date.now())) return unavailable()
      if (id === '') {
        // Only the desktop's foreground read can arrive before a conversation exists.
        if (!media || !('action' in args) || args.action !== 'get' || Object.keys(args).length !== 2) return unavailable()
        if (!state.current && Object.values(state.sessions).some(s => (s.retainedBy.mainView ?? 0) > 0)) return unavailable()
        try {
          const result = state.prepare(args)
          if ('commit' in result) return unavailable()
          respond(result)
        } catch { respond(failure('无法读取当前稿件，请重新打开后再试。')) }
        return
      }
      const row = Object.hasOwn(state.sessions, id) ? state.sessions[id as keyof typeof state.sessions] : undefined
      const directory = row?.projectionValues?.workingDirectory
      const cwd = typeof directory === 'string' ? directory : row?.cwd
      const foreground = () => latest.current.current === id && latest.current.cwd === cwd
      if (!row || !state.ids.includes(row.id) || (!foreground() && (!row.running || media))) return unavailable()
      const read = !!args && typeof args === 'object' && 'action' in args && (args.action === 'get' || args.action === 'list')
      const existing = pending.get(id)
      if (read && !foreground()) return unavailable()
      if (!read && existing?.local) { respond(failure('右侧已有待保存图文，请由作者核对，无需重复生成。')); return }
      if (!read && ((!existing && pending.size >= 8) || state.blocked)) return unavailable()
      try {
        if(!read&&staging.size)return unavailable()
        if(request.localDraft!==undefined){
          if(read||!foreground()||existing||!state.stage||state.comparing||request.turn===undefined)return unavailable()
          const key=request.requestId
          staging.add(key)
          const live=()=>foreground()&&staging.has(key)&&request.expiresAt>Date.now()&&
            !latest.current.blocked&&!latest.current.comparing&&!pending.has(id)&&latest.current.ids.includes(row.id)
          void state.stage(args,request.localDraft,live).then(respond,unavailable).finally(()=>staging.delete(key))
          return
        }
        const proposal = projectReview(args)
        if (!read && existing) {
          // Only a newly authorized replacement for this same uncommitted project can supersede it.
          if (!foreground() || !existing.plan.batch?.newProject || !proposal || !('commit' in proposal)
            || !proposal.batch?.newProject || proposal.title !== existing.plan.title
            || JSON.stringify(proposal.batch) === JSON.stringify(existing.plan.batch)) return unavailable()
          existing.finish(false,'已由同项目的新提案替换。')
        }
        const plan = proposal ?? prepareText(request,foreground(),state.prepare)
        if (!('commit' in plan)) { respond(plan); return }
        if (read) return unavailable()
        const key = plan.canSaveCards ? JSON.stringify(plan.batch) : undefined
        if (key && key === saved.current.get(id)) { respond(failure('这篇图文已保存，请先查看作品，勿重复新建。')); return }
        const remaining = request.expiresAt - Date.now()
        const reserve = plan.canSaveCards ? Math.min(5000, Math.floor(remaining / 20)) : 0
        const timer = window.setTimeout(expire, Math.max(0, remaining - reserve))
        let shown = false
        function ready() {
          if (shown || !foreground() || pending.get(id)?.request !== request || Date.now() >= request.expiresAt) return
          shown = true
          respond({ ok:false, code:'project_review_ready', message:'待作者核对' })
        }
        function expire() {
          const active = pending.get(id)
          if (active?.request !== request || active.local) return
          if (!active.plan.canSaveCards) {
            if (shown && foreground()) latest.current.onFailure?.('新建确认已过期，未写入。请让小雀重新提交最新版本核对。')
            finish(false,'确认已超时。')
            return
          }
          window.clearTimeout(timer)
          pending.set(id, { ...active, local: true })
          sync()
          respond(failure('等待确认超时，图文未保存。回到原会话仍可核对并保存到本机，请勿重复生成。'))
        }
        function finish(allow: boolean, reason = '作者取消了操作。', copies?: string[], local = false): string | undefined {
          const active = pending.get(id)
          if (active?.request !== request || !('commit' in plan)) return '请求已失效。'
          if (allow && !foreground()) return '请回到原会话核对。'
          if (allow && !active.local && plan.canSaveCards && Date.now() >= request.expiresAt) expire()
          const detached = pending.get(id)?.local
          if (allow && detached !== local) return '等待确认已结束，请再次点击保存到本机。'
          let result = failure(reason)
          if (allow) {
            if (latest.current.blocked || (!detached && request.expiresAt <= Date.now())) result = failure('请求已失效。')
            else {
              try { result = plan.commit(copies) }
              catch { result = failure('记录已变化或保存失败，请重新读取后核对。') }
            }
            if (detached && !result.ok) return result.message
            if (result.ok && key) saved.current.set(id,key)
          }
          window.clearTimeout(timer)
          pending.delete(id)
          sync()
          if (shown && allow && result.ok) {
            // The model has returned to chat. Report a failed creation to the author here.
            void Promise.resolve(bridge.reply(request.requestId,result)).then((outcome) => {
              if (!outcome?.ok && foreground()) latest.current.onFailure?.(outcome?.message ?? '未收到新建结果，请核对项目列表。')
            })
          } else if (!detached) respond(result)
          return result.ok ? undefined : result.message
        }
        pending.set(id, { request, plan, finish, expire, ready, local: false, directory:cwd,
          ...(plan.batch ? { source: { paths: plan.batch.paths,
            ...(plan.batch.cards ? { cards: plan.batch.cards } : {}), sessionId:id, ...(cwd ? { cwd } : {}) } } : {}) })
        sync()
      } catch { respond(failure('无法核对项目内容，操作已停止。')) }
    })
    return () => {
      staging.clear()
      unsubscribe()
      cancel()
      for (const item of pending.values()) item.finish(false,'已关闭工作区。')
    }
  }, [sync,dismiss,prepareText])
  const approveImages = useCallback(async (ids: string[]) => {
    if (!review) return '请求已失效。'
    const stamp = generation.current
    if (review.plan.canSaveCards) {
      const project = (window as Window & { mediaDeskProjects?: (request: object) => Promise<{ ok: boolean }> }).mediaDeskProjects
      if (!project || (await project({ op: 'active' })).ok !== true) return '项目已切换，请回到原项目核对。'
    }
    if (stamp !== generation.current) return '会话已切换，请重新核对。'
    return review.finish(true, undefined, ids, review.local)
  }, [review])
  const cancelImages = useCallback((reason?: string) => { review?.finish(false,reason) },[review])
  if (!review) return panel ?? null
  if (review.source && review.plan.batch) return <ImageBatch key={review.request.requestId}
    source={review.source} existing={review.plan.batch.existing} post={review.plan.batch}
    title={review.plan.title} detail={review.plan.detail}
    local={review.local} canSaveCards={review.plan.canSaveCards}
    ready={review.ready} commit={approveImages} cancel={cancelImages} />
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
