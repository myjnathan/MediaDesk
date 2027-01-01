import { randomUUID } from '@deepseek-ai/dsh-util-crypto'
import { useEditionBook } from './useEditionBook.ts'
import { deliveryIssue,deliveryAttempt,loadBook, recordPreparation, saveBook } from './edition-book.ts'
import { handoffText } from './platform-topics.ts'
import { useHandoffPreview } from './useHandoffPreview.ts'
/** The author hands an immutable revision to an isolated official site. Publication remains on that site. */
import { preparationDraft, useAgenda, type Plan } from './creator-plans.ts'
import { Arrange } from './CreatorSchedule.tsx'
import { Photo } from './MediaPreview.tsx'
import { preflight, previewableImages } from './studio-delivery.ts'
import { useMediaNames, copyLabel } from './media-names.ts'
import { accountLabel, latest } from './studio-store.ts'
import { readJournal } from './draft-journal.ts'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { media, suffix, type MediaFile } from './studio-media.ts'
import { readShelf, type Work } from './studio-store.ts'
import css from './Publish.module.css'
import { socialLabels as t } from './SocialLabels.ts'
import { CreatorAccounts } from './CreatorAccounts.tsx'
import { SocialStation } from './SocialStation.tsx'
import { useStudioEvent } from './useStudioEvent.ts'
import { useSiteDock } from './useSiteDock.ts'
import { destinations, publicationRefusal, type ChannelInfo } from './PublishRules.ts'

const browserOption = (target: ChannelInfo) => ['tiktok', 'instagram', 'youtube'].includes(target.id)
type Receipt = { notSubmitted?:true; waitingForLogin?: boolean; kind: 'ready' | 'waiting' | 'stale' | 'error' | 'manual' | 'handover' | 'opened' | 'cleared'; message: string }
type Bridge = { mediaDeskPlatforms?: (payload: object) => Promise<Receipt> }
const failed = (message: string): Receipt => ({ kind: 'error', message })
const key = 'mediadesk.handoffs.v1'

type RecordItem = { work: string; version: number; target: string; time: number; state: string }
function history(): RecordItem[] {
  try {
    const rows: unknown = JSON.parse(localStorage.getItem(key) ?? '[]')
    return Array.isArray(rows) ? rows.filter((item: unknown): item is RecordItem => {
      if (!item || typeof item !== 'object') return false
      const r = item as Partial<RecordItem>
      return typeof r.work === 'string' && typeof r.target === 'string' && Number.isSafeInteger(r.version)
        && Number.isFinite(r.time) && (r.state === 'handover' || r.state === 'manual')
    }).slice(0, 20) : []
  } catch { return [] }
}

const embedded = (platform: string) => platform === 'red' || platform === 'douyin'

function usePlatform(interrupt?: () => void) {
  const dock = useSiteDock()
  const [busy, working] = useState(false)
  const [reply, show] = useState<Receipt>()
  const revision = useRef(0)
  // Retire the ticket on unmount before any pending bridge continuation can record a handoff.
  useLayoutEffect(() => () => { revision.current++ }, [])
  const leave = () => {
    interrupt?.()
    revision.current++
    working(false)
    show(undefined)
    dock.leave()
  }
  const invoke = async (request: { op: string; platform: string; [field: string]: unknown }, validate?: () => boolean) => {
    const ticket = ++revision.current
    working(true); show(undefined)
    try {
      const bridge = (window as Window & Bridge).mediaDeskPlatforms
      let payload = request
      if (bridge && embedded(request.platform) && ['compose','focus','dashboard'].includes(request.op)) {
        const bounds = await dock.reserve(request.platform)
        if (ticket !== revision.current) return
        if (!bounds) {
          dock.leave()
          const issue={ ...failed('官网区域暂时不可见，请放大窗口后重试。'),notSubmitted:true as const }
          show(issue)
          return issue
        }
        payload = { ...request, dock: bounds }
      }
      if (validate && !validate()) { dock.leave(); return }
      const result = bridge ? await bridge(payload) : failed('请使用桌面客户端打开官方后台。')
      if (ticket !== revision.current) return
      if (validate && !validate()) { dock.leave(); return }
      if(result.kind==='stale'){
        dock.leave()
        show(failed(result.message))
        return result
      }
      show(result)
      return result
    } catch {
      if (ticket === revision.current) {
        if (request.op === 'compose' && embedded(request.platform)) {
          dock.leave()
          show(failed('未收到填写结果，请先查看填稿页，避免重复上传。'))
        } else show(failed('官网窗口无法访问。请保留本稿并检查网络。'))
      }
      return undefined
    } finally { if (ticket === revision.current) working(false) }
  }
  const note = busy ? <p role="status">正在打开官网并核对页面…</p>
    : reply && <p role={reply.kind === 'error' ? 'alert' : 'status'}>{reply.message}</p>
  const close = async () => {
    if (!dock.slot) return
    interrupt?.()
    const result = await invoke({ op: 'dock-close', ...dock.slot })
    if (result && result.kind !== 'error') dock.leave()
  }
  return { invoke, show, busy, note, reply, dock, close, leave }
}

function Website({ site, state, exit, retry, retryText,disabled, prepare, postInfo }: {
  site: ChannelInfo
  state: ReturnType<typeof usePlatform>
  exit?: () => void
  retryText?:string
  retry?: () => Promise<void>
  disabled?: boolean
  postInfo?: string | undefined
  prepare?: (() => void) | undefined
}) {
  const { busy, note, dock, close, reply } = state
  return <div className={css.web}>
    <div className={css.row}>
      <b>{site.host}</b>
      {exit && <button type="button" onClick={exit}>{t.back}</button>}
      <button type="button" onClick={state.leave}>{exit ? t.prepare : t.sites}</button>
      {prepare && <button type="button" className={css.fill} onClick={prepare}>用当前稿准备填入</button>}
      {retry && reply?.kind !== 'handover' &&
        <button type="button" className={css.fill} disabled={busy || disabled || dock.closing}
          onClick={() => { void retry() }}>{retryText??'自动填入当前稿'}</button>}
      {!retry && (reply?.kind === 'manual' || reply?.kind === 'error') &&
        <button type="button" disabled={busy} onClick={() => { void state.invoke({ op: 'dashboard', platform: site.id }) }}>重试</button>}
      <button type="button" onClick={() => { dock.ask(true) }}>{t.close}</button>
    </div>
    {dock.closing && <div className={css.row}>
      <small>{t.closeWarning}</small>
      <button type="button" onClick={() => { dock.ask(false) }}>{t.keep}</button>
      <button type="button" onClick={() => { void close() }}>{t.closeNow}</button>
    </div>}
    {postInfo && !busy && reply?.kind !== 'handover' && <small>{postInfo}</small>}
    {note}
    <div data-site-dock="" ref={dock.node} className={css.viewport}>{dock.small && <small>{t.narrow}</small>}</div>
  </div>
}

function Site({ site, prepare }: { site: ChannelInfo; prepare?: (() => void) | undefined }) {
  const state = usePlatform()
  const { invoke, busy, note } = state
  const [confirm, ask] = useState(false)
  if (state.dock.slot) return <section data-active-site="" aria-label={site.name + '后台'}>
    <Website site={site} state={state} prepare={prepare} />
  </section>
  return <section className={css.site} aria-label={site.name + '后台'}>
    <div className={css.row}>
      <span className={css.mark} data-brand={site.id}>{site.name.slice(0, 1)}</span>
      <div className={css.identity}><b>{site.name} <small>· {t.formats[site.format]}</small></b><small>{site.host}</small></div>
      <button type="button" disabled={busy} onClick={() => { void invoke({ op: 'dashboard', platform: site.id }) }}>进入后台</button>
      {prepare && <button type="button" disabled={busy} onClick={prepare}>用当前稿准备填入</button>}
      {browserOption(site) && <button type="button" disabled={busy} title={t.browserInfo}
        onClick={() => { void invoke({ op: 'browser', platform: site.id }) }}>{t.browser}</button>}
      {!embedded(site.id) && <button type="button" disabled={busy} onClick={() => { ask(!confirm) }}>清除登录</button>}
    </div>
    {embedded(site.id) && <CreatorAccounts platform={site.id} disabled={busy} allowClear />}
    {confirm && <div className={css.row}>
      <p>{t.clearing}</p>
      <button type="button" onClick={() => { ask(false) }}>取消</button>
      <button type="button" onClick={() => { ask(false); void invoke({ op: 'clear', platform: site.id }) }}>确认清除</button>
    </div>}
    {note}
  </section>
}

/** @param props - Saved works in the current profile. @returns Per-site accounts and local handover records. */
export function CreatorSites({ works, channel, prepare }: { works: Work[]; channel?: Work['channel']; prepare?: (() => void) | undefined }) {
  const log = history()
  return <div className={css.sites} data-creator-sites="">
    <h2>创作者后台</h2>
    <p>小红书和抖音的新项目默认复用本机账号。旧项目保留原登录，可在账号中心切换。账号和发布状态以官网为准。</p>
    <SocialStation />
    {Object.values(destinations).map(site => <Site site={site} key={site.id}
      prepare={channel && destinations[channel].id === site.id ? prepare : undefined} />)}
    {log.length > 0 && <details><summary>最近交接 · {log.length}</summary>
      {log.map((item, i) => <p key={i}>
        {new Date(item.time).toLocaleString('zh-CN')} · {item.target} · {works.find(w => w.id === item.work)?.revisions.find(r => r.version === item.version)?.title ?? '历史稿'}
        {' · 版本 ' + String(item.version) + ' · ' + (item.state === 'handover' ? '文字已核对，待官网确认' : '需人工检查')}
      </p>)}
    </details>}
  </div>
}

type Props = { work: Work; stamp: string; journalToken?: string | null; exit: () => void; materials: () => void }

async function exportsListing() {
  try { return (await media({ op: 'list' })).files ?? null }
  catch { return null }
}

/** @param props - The saved revision selected by the author. @returns Transfer summary, exclusions and fallbacks. */
export function Publish({ work, stamp, journalToken, exit, materials }: Props) {
  // A standalone preparation captures its own initial journal. Studio supplies the revision it saw.
  const [prepared] = useState(() => {
    if (journalToken !== undefined) return journalToken
    try { return readJournal(localStorage).token }
    catch { return undefined }
  })
  const target = destinations[work.channel]
  const { title, body, tags, version, media: files = [] } = latest(work)
  const { names } = useMediaNames()
  const post = handoffText(target.id,body,tags)
  const examples = files.some(file => file.startsWith('Sample-'))
    ? <p>内置示例图片不会上传。请确认下面列出的素材是否齐全。</p> : null
  const available = files.filter(file => ['png', 'mp4'].includes(suffix(file)))
  const album = !!available.length && available.every(f => suffix(f) === 'png')
  const [arranging, arrange] = useState(false)
  const [scheduled, schedule] = useState<Plan>()
  const { state: { pending } } = useAgenda()
  const [restored] = useState(() => {
    const draft = preparationDraft(pending, work)
    return draft?.edition.checked ? draft.edition.media : undefined
  })
  const [chosen, choose] = useState(() => restored ? available.filter(file => restored.includes(file)) : available)
  const [listing, setListing] = useState<MediaFile[] | null>()
  const [attempt, count] = useState(0)
  const checking = useRef<AbortController | undefined>(undefined)
  const [confirming, confirm] = useState(false)
  const requested = available.length > 0
  useEffect(() => {
    if (!requested) return
    let live = true
    void exportsListing().then((files) => { if (live) setListing(files) })
    return () => { live = false; checking.current?.abort() }
  }, [requested, attempt])
  const audit = preflight(chosen, listing)
  const previews = previewableImages(available, listing)
  const [hint, report] = useState('')
  const state = usePlatform(() => {
    checking.current?.abort()
    checking.current = undefined
    confirm(false)
  })
  const { invoke, show, busy, note, reply } = state
  const blocked = busy || confirming
  const select = (file: string, selected: boolean) => {
    choose(available.filter(f => f === file ? selected : chosen.includes(f)))
    show(undefined)
    report('')
  }
  const video = chosen.filter(f => suffix(f) === 'mp4').length
  const length = Array.from(post).length
  const reason = publicationRefusal(work.channel, chosen, length)
  const handoff=useHandoffPreview({ workId:work.id,platform:target.id,version,title,body:post,files:chosen },
    audit.ready&&!reason,attempt,stamp,previews)
  const wrongAccount = work.edition && handoff.binding && handoff.binding.account !== work.edition.account
  const incomplete = work.edition && JSON.stringify(chosen) !== JSON.stringify(files)
  const issue = wrongAccount ? '请在账号中心切换到本稿绑定的账号，再重新核对。'
    : incomplete ? '请选齐本版本的全部素材，或返回改稿后另存版本。' : ''
  const latestSelection = useStudioEvent(() => chosen)
  const currentSource = () => {
    try {
      const shelf = readShelf()
      const source = shelf.works.find(item => item.id === work.id)
      const currentFiles = source && latest(source).media
      if (prepared !== undefined && readJournal(localStorage).token === prepared
        && shelf.stamp === stamp && shelf.current === work.id && source?.channel === work.channel
        && source.edition?.account === work.edition?.account
        && latest(source).version === version && latest(source).title === title
        && latest(source).body === body && latest(source).tags === tags
        && JSON.stringify(currentFiles ?? []) === JSON.stringify(files)
        && latestSelection() === chosen) return true
      show(failed(t.sourceChanged))
    } catch { show(failed(t.verifyFailed)) }
    return false
  }
  const current = () => !issue && currentSource() && handoff.current()
  const leavePreparation = useStudioEvent(() => {
    state.leave()
    exit()
  })
  const book=useEditionBook(!!work.edition)
  const problem=deliveryIssue(book,work)
  const reviewOnly=problem?.state==='unknown'
  const retryText=reviewOnly?'只核对'+target.name+'填稿页':'仅重试'+target.name
  const pendingLogin = useRef<string | undefined>(undefined)
  const compose = useStudioEvent(async (resuming = false) => {
    if (blocked || checking.current || reason || !audit.ready || !handoff.current() || !current()) return
    show(undefined)
    report('')
    if (chosen.length) {
      const check = new AbortController()
      checking.current = check
      confirm(true)
      const snapshot = await exportsListing()
      if (check.signal.aborted) return
      checking.current = undefined
      confirm(false)
      setListing(snapshot)
      const checked = preflight(chosen, snapshot)
      if (!checked.ready) { if (state.dock.slot) show(failed(checked.message)); return }
      if (!current()) return
    }
    const request = randomUUID()
    const digest=work.edition?handoff.binding?.digest:undefined
    if(digest){
      try{deliveryAttempt(work,digest,request,problem?.request,'unknown')}
      catch{report('无法核对上次交接，请检查本机记录及素材。');return}
    }
    const result = await invoke({ op: 'compose', ...(reviewOnly?{ readbackOnly:true }:{}), workId: work.id, platform: target.id, version,
      title, body: post, files: chosen, ...(handoff.binding?{ binding:handoff.binding }:{}) }, current)
    if(digest&&!reviewOnly&&(result?.notSubmitted||result?.waitingForLogin)){
      try{deliveryAttempt(work,digest,request,request,'retry')}
      catch{report('交接记录已变化，未重试。');return}
    }
    if (result?.waitingForLogin&&!reviewOnly) {
      if (resuming) {
        show(failed('登录尚未完成。请确认已进入' + target.name + '后台，再点「自动填入当前稿」。'))
      } else pendingLogin.current = handoff.binding?.digest
      return
    }
    if(result?.kind==='stale'){handoff.invalidate();return}
    if (result?.kind !== 'handover' && result?.kind !== 'manual') return
    if (!current()) return
    try {
      if (work.edition && result.kind === 'handover' && handoff.binding) {
        const before = loadBook()
        saveBook(before, recordPreparation(before, work, {
          ...handoff.binding, request, work: work.id, version, platform: target.id, files: chosen, kind: result.kind,
        }))
      }
      const row = { work: work.id, version, target: target.name, time: Date.now(), state: result.kind,
        ...(handoff.binding?{ account:handoff.binding.account,positions:chosen.map(f=>available.indexOf(f)+1) }:{}) }
      localStorage.setItem(key, JSON.stringify([row, ...history()].slice(0, 20)))
    } catch { report('未能记录交接，请直接检查官网。') }
  })
  const slot = state.dock.slot
  const checkLogin = useStudioEvent(async () => {
    if (!slot || !embedded(slot.platform) || slot.platform !== target.id || !pendingLogin.current
      || pendingLogin.current !== handoff.binding?.digest || !current()) return 'stale'
    const bridge = (window as Window & Bridge).mediaDeskPlatforms
    const result = await bridge?.({ op: 'dock-login', ...slot })
    return result?.kind
  })
  // Only a compose explicitly interrupted before uploading may resume, once, in this visible dock.
  useEffect(() => {
    if (!reply?.waitingForLogin || !slot || blocked || state.dock.closing) return
    let live = true
    let timer: number
    const until = Date.now() + 5 * 60_000
    const poll = async () => {
      const status = await checkLogin().catch(() => undefined)
      if (!live) return
      if (status === 'waiting' && Date.now() < until) {
        timer = window.setTimeout(() => { void poll() }, 900)
        return
      }
      if (status === 'ready' && Date.now() < until && pendingLogin.current && pendingLogin.current === handoff.binding?.digest) {
        pendingLogin.current = undefined
        await compose(true)
      } else {
        show(failed(status === 'stale' ? '稿件、账号或页面已变化，已停止续填。请返回准备重新核对。'
          : '未能核实登录状态，请在登录后点「自动填入当前稿」。'))
      }
    }
    timer = window.setTimeout(() => { void poll() }, 700)
    return () => { live = false; window.clearTimeout(timer) }
  }, [reply, slot, blocked, state.dock.closing, checkLogin, compose, handoff.binding, show])
  const unavailable = issue || reason || (!audit.ready ? audit.message : handoff.required && !handoff.binding ? handoff.message : '')
  const cannotFill = !!issue || !!reason || blocked || !audit.ready || (handoff.required && !handoff.binding)
  const postInfo = unavailable
    ? unavailable + ' 请返回准备核对。'
    : '《' + title + '》 · ' + String(chosen.length) + ' 份素材 · 填入后由你发布'
  const copy = async (text: string) => {
    try { await navigator.clipboard.writeText(text); report('已复制到剪贴板') }
    catch { report('请选中上方文字手动复制。') }
  }
  const recover=problem&&reviewOnly&&!blocked&&handoff.binding?.digest===problem.digest&&!issue&&
    <button type="button" onClick={()=>{
      if(!current())return
      try{
        deliveryAttempt(work,problem.digest,randomUUID(),problem.request,'retry')
        report('已记录你的核对结果。仅在你点击重试后填入此账号。')
      }catch{ report('交接状态已变化，请重新核对。') }
    }}>我已核对官网，未填入素材或文字</button>
  const retry = <div className={css.row}>
    <small role="status">{confirming ? t.rechecking : audit.message}</small>
    <button type="button" disabled={busy || confirming || listing === undefined} onClick={() => {
      setListing(undefined); count(previous => previous + 1); report(''); show(undefined)
    }}>{t.refresh}</button>
  </div>
  const reveal = (file: string) => {
    void media({ op: 'reveal', file }).catch(() => { report(t.missing) })
  }
  const finishArrangement = useStudioEvent((saved?: Plan) => {
    arrange(false)
    if (saved) schedule(saved)
  })
  if (state.dock.slot) return <section className={css.webPanel} aria-label="发布准备">
    <Website site={target} state={state} exit={leavePreparation} retry={compose}
      retryText={problem&&!reply?.waitingForLogin?retryText:'自动填入当前稿'} disabled={cannotFill} postInfo={postInfo} />
    {!busy&&reviewOnly&&<p>结果未知，只核对已打开的填稿页，不会再次上传。</p>}
    {hint && <p role="status">{hint}</p>}
  </section>
  if (arranging) return <Arrange work={work} selection={chosen} close={finishArrangement} />
  if (scheduled?.edition) return <section className={css.prepare} aria-label="本地计划">
    <div className={css.row}><strong>已存到运营日历</strong><button type="button" onClick={leavePreparation}>返回文案</button></div>
    <h2>{scheduled.edition.title}</h2>
    <p>{scheduled.edition.channel} · {scheduled.edition.account?.name ?? '未指定账号'} · 版本 {scheduled.version}</p>
    <p>{new Date(scheduled.at).toLocaleString('zh-CN')} · 本地提醒，不自动发布。</p>
    <p className={css.post}>{scheduled.edition.body}</p>
    <p>计划中的平台副本单独保存。回到运营日历可以查看和调整。</p>
  </section>
  return <section className={css.prepare} aria-label="发布准备">
    <div className={css.row}><strong>{target.name} · 版本 {version}</strong>
      <button type="button" disabled={blocked} onClick={() => { if (currentSource()) arrange(true) }}>用这版安排</button>
      <button type="button" onClick={leavePreparation}>返回文案</button></div>
    {work.edition && <p>账号稿 · {accountLabel(work.edition.account,work.edition.name)}</p>}
    {embedded(target.id) && <div className={css.quickFill}>
      {reviewOnly&&<small>结果未知，请先查看填稿页，不会重复上传。</small>}
      {recover}
      <button type="button" className={css.fill} disabled={cannotFill} onClick={() => { void compose() }}>{problem?retryText:t.send}</button>
      <small role="status">{issue || reason || (!audit.ready ? '请先核对下方的附件状态。' : !handoff.binding ? handoff.message
        : '自动填入' + target.name + '的标题、正文、话题和所选素材。登录后会继续，发布由你决定。')}</small>
    </div>}
    <h2>{target.id === 'x' ? '帖子预览' : title}</h2>
    <p className={css.post}>{post}</p>
    <p>{length} 字符 · 已选 {chosen.length} / {available.length} 份素材（{chosen.length - video} 张图片，{video} 条视频）</p>
    {restored && <p>已从本版本待安排的平台稿恢复素材勾选。这里仍显示原版文案。</p>}
    {!available.length && <p>示例图和参考文档不会自动交接。</p>}
    {examples}
    {album ? <div className={css.photos}>
      {available.map((file,i) => {
        const url=handoff.urls?.get(file)
        return <div key={file}>
          <label title={'第 ' + String(i+1) + ' 张配图'} data-selected={chosen.includes(file)}>
            {previews.has(file) && (handoff.required&&(chosen.includes(file)||handoff.urls?.has(file))
            &&audit.ready&&!reason&&!handoff.invalidated
              ? url&&<Photo key={url} picture={{ url }}/>
              : <Photo picture={{ file }}/>)}
            <input type="checkbox" aria-label={'第 ' + String(i+1) + ' 张配图'} checked={chosen.includes(file)} disabled={blocked}
              onChange={(e) => { select(file, e.target.checked) }} />
            <small>{i+1}</small>
          </label>
          <button type="button" aria-label={t.locate(i + 1)} title={copyLabel(names, file)}
            onClick={() => { reveal(file) }}>{t.reveal}</button>
        </div>})}
    </div> : !!available.length && <div className={css.attachments}>
      {available.map(file => <div className={css.row} key={file}>
        <label title={copyLabel(names,file)}><input type="checkbox" checked={chosen.includes(file)} disabled={blocked}
          onChange={(e) => { select(file, e.target.checked) }} />
        <span>素材 {files.indexOf(file) + 1} · {names.get(file) || file.slice(-12)}</span></label>
        <button type="button" onClick={() => { reveal(file) }}>在访达显示</button>
      </div>)}
    </div>}
    {album && listing && audit.ready && previews.size < available.length && <p>{t.tooLarge}</p>}
    {requested && retry}
    {reason && !embedded(target.id) && <p role="status">{reason}</p>}
    <div className={css.row}>
      <button type="button" disabled={blocked} onClick={materials}>选择素材</button>
    </div>
    <div className={css.handoff}>
      <b>{target.host} · {t.formats[target.format]}</b>
      {embedded(target.id) && <CreatorAccounts key={target.id} platform={target.id} disabled={blocked} onBinding={handoff.accountAction}/>}
      {handoff.binding && audit.ready && !reason && <p role="status">{handoff.message}</p>}
      {!embedded(target.id) && <p>{t.consent}</p>}
      {!embedded(target.id) && <button type="button" className={css.go} disabled={cannotFill} onClick={() => { void compose() }}>{t.send}</button>}
      {note}
      <div className={css.row}>
        {(embedded(target.id) || reply?.kind === 'manual' || reply?.kind === 'handover') && <button type="button" disabled={blocked}
          onClick={() => { void invoke({ op: 'focus', platform: target.id }) }}>{t.focus}</button>}
        <button type="button" disabled={blocked} onClick={() => { if (currentSource()) void invoke({ op: 'dashboard', platform: target.id }) }}>进入后台</button>
        {target.id !== 'x' && <button type="button" onClick={() => { void copy(title) }}>复制标题</button>}
        <button type="button" onClick={() => { void copy(post) }}>复制正文</button>
      </div>
      {browserOption(target) && <div className={css.row}>
        <small>{t.browserInfo}</small>
        <button type="button" disabled={blocked} onClick={() => { void invoke({ op: 'browser', platform: target.id }) }}>{t.browser}</button>
      </div>}
      {reply?.kind === 'manual' && <p>{t.copyHelp}</p>}
      {hint && <p role="status">{hint}</p>}
    </div>
  </section>
}
