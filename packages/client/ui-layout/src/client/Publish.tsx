/** The author hands an immutable revision to an isolated official site. Publication remains on that site. */
import { Photo } from './MediaPreview.tsx'
import { preflight, previewableImages } from './studio-delivery.ts'
import { useMediaNames, copyLabel } from './media-names.ts'
import { latest } from './studio-store.ts'
import { useEffect, useRef, useState } from 'react'
import { media, suffix, type MediaFile } from './studio-media.ts'
import { readShelf, type Channel, type Work } from './studio-store.ts'
import css from './Publish.module.css'
import { socialLabels as t } from './SocialLabels.ts'
import { CreatorAccounts } from './CreatorAccounts.tsx'
import { SocialStation } from './SocialStation.tsx'
import { useStudioEvent } from './useStudioEvent.ts'
import { useSiteDock } from './useSiteDock.ts'

const destinations = {
  小红书: { id: 'red', format: 'album', host: 'creator.xiaohongshu.com', name: '小红书' },
  'X 英文': { id: 'x', format: 'tweet', host: 'x.com', name: 'X' },
  抖音: { id: 'douyin', format: 'album', host: 'creator.douyin.com', name: '抖音' },
  哔哩哔哩: { id: 'bilibili', format: 'video', host: 'member.bilibili.com', name: '哔哩哔哩' },
  快手: { id: 'kuaishou', format: 'video', host: 'cp.kuaishou.com', name: '快手' },
  视频号: { id: 'channels', format: 'video', host: 'channels.weixin.qq.com', name: '视频号' },
  公众号: { id: 'wechat', format: 'text', host: 'mp.weixin.qq.com', name: '公众号' },
  TikTok: { id: 'tiktok', format: 'video', host: 'www.tiktok.com', name: 'TikTok' },
  Instagram: { id: 'instagram', format: 'album', host: 'www.instagram.com', name: 'Instagram' },
  YouTube: { id: 'youtube', format: 'video', host: 'studio.youtube.com', name: 'YouTube' },
} as const
type ChannelInfo = typeof destinations[Channel]
const browserOption = (target: ChannelInfo) => ['tiktok', 'instagram', 'youtube'].includes(target.id)
type Receipt = { kind: 'error' | 'manual' | 'handover' | 'opened' | 'cleared'; message: string }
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
  useEffect(() => () => { revision.current++ }, [])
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
          show(failed('官网区域暂时不可见，请放大窗口后重试。'))
          return
        }
        if (validate && !validate()) return
        payload = { ...request, dock: bounds }
      }
      const result = bridge ? await bridge(payload) : failed('请使用桌面客户端打开官方后台。')
      if (ticket !== revision.current) return
      show(result)
      return result
    } catch {
      if (ticket === revision.current) show(failed('官网窗口无法访问。请保留本稿并检查网络。'))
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

function Website({ site, state, exit, retry }: {
  site: ChannelInfo
  state: ReturnType<typeof usePlatform>
  exit?: () => void
  retry?: () => Promise<void>
}) {
  const { busy, note, dock, close, reply } = state
  return <div className={css.web}>
    <div className={css.row}>
      <b>{site.host}</b>
      {exit && <button type="button" onClick={exit}>{t.back}</button>}
      <button type="button" onClick={state.leave}>{exit ? t.prepare : t.sites}</button>
      {retry && (reply?.kind === 'manual' || reply?.kind === 'error') &&
        <button type="button" disabled={busy} onClick={() => { void retry() }}>{t.send}</button>}
      {!retry && (reply?.kind === 'manual' || reply?.kind === 'error') &&
        <button type="button" disabled={busy} onClick={() => { void state.invoke({ op: 'dashboard', platform: site.id }) }}>重试</button>}
      <button type="button" onClick={() => { dock.ask(true) }}>{t.close}</button>
    </div>
    {dock.closing && <div className={css.row}>
      <small>{t.closeWarning}</small>
      <button type="button" onClick={() => { dock.ask(false) }}>{t.keep}</button>
      <button type="button" onClick={() => { void close() }}>{t.closeNow}</button>
    </div>}
    {note}
    <div data-site-dock="" ref={dock.node} className={css.viewport}>{dock.small && <small>{t.narrow}</small>}</div>
  </div>
}

function Site({ site }: { site: ChannelInfo }) {
  const state = usePlatform()
  const { invoke, busy, note } = state
  const [confirm, ask] = useState(false)
  if (state.dock.slot) return <section data-active-site="" aria-label={site.name + '后台'}>
    <Website site={site} state={state} />
  </section>
  return <section className={css.site} aria-label={site.name + '后台'}>
    <div className={css.row}>
      <span className={css.mark} data-brand={site.id}>{site.name.slice(0, 1)}</span>
      <div className={css.identity}><b>{site.name} <small>· {t.formats[site.format]}</small></b><small>{site.host}</small></div>
      <button type="button" disabled={busy} onClick={() => { void invoke({ op: 'dashboard', platform: site.id }) }}>进入后台</button>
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
export function CreatorSites({ works }: { works: Work[] }) {
  const log = history()
  return <div className={css.sites} data-creator-sites="">
    <h2>创作者后台</h2>
    <p>小红书和抖音的新项目默认复用本机账号。旧项目保留原登录，可在账号中心切换。账号和发布状态以官网为准。</p>
    <SocialStation />
    {Object.values(destinations).map(site => <Site site={site} key={site.id} />)}
    {log.length > 0 && <details><summary>最近交接 · {log.length}</summary>
      {log.map((item, i) => <p key={i}>
        {new Date(item.time).toLocaleString('zh-CN')} · {item.target} · {works.find(w => w.id === item.work)?.revisions.find(r => r.version === item.version)?.title ?? '历史稿'}
        {' · 版本 ' + String(item.version) + ' · ' + (item.state === 'handover' ? '文字已核对，待官网确认' : '需人工检查')}
      </p>)}
    </details>}
  </div>
}

type Props = { work: Work; stamp: string; exit: () => void; materials: () => void; review: () => void }

async function exportsListing() {
  try { return (await media({ op: 'list' })).files ?? null }
  catch { return null }
}

/** @param props - The exact revision being reviewed. @returns Transfer summary, exclusions and fallbacks. */
export function Publish({ work, stamp, exit, materials, review }: Props) {
  const target = destinations[work.channel]
  const { title, body, tags, version, reviewed, media: files = [] } = latest(work)
  const { names } = useMediaNames()
  const post = [body, tags].filter(Boolean).join('\n\n')
  const examples = files.some(file => file.startsWith('Sample-'))
    ? <p>内置示例图片不会上传。请确认下面列出的素材是否齐全。</p> : null
  const available = files.filter(file => ['png', 'mp4'].includes(suffix(file)))
  const album = !!available.length && available.every(f => suffix(f) === 'png')
  const [chosen, choose] = useState(available)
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
  function refusal() {
    if (!reviewed) return t.unreviewed
    if (target.id === 'x' && length > 280) return '正文和话题超过 280 个字符，请精简。'
    if (target.id === 'x' && chosen.length > 4) return '本次最多选 4 张图片。'
    if (target.format === 'album' && !chosen.length) return t.mediaRequired
    if (target.format === 'video' && video !== 1) return t.videoOnly
    if (target.format === 'text' && video) return t.picturesOnly
    if (chosen.length > 12) return t.tooMany
    if (video && chosen.length > 1) return '图片和视频请分开交接，每次只选一条视频。'
    return ''
  }
  const reason = refusal()
  const current = () => {
    try {
      if (readShelf().stamp === stamp) return true
      show(failed(t.sourceChanged))
    } catch { show(failed(t.verifyFailed)) }
    return false
  }
  const compose = useStudioEvent(async () => {
    if (blocked || checking.current || reason || !audit.ready || !current()) return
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
    const result = await invoke({ op: 'compose', workId: work.id, platform: target.id, version, reviewed,
      title, body: post, files: chosen }, current)
    if (result?.kind !== 'handover' && result?.kind !== 'manual') return
    try {
      const row = { work: work.id, version, target: target.name, time: Date.now(), state: result.kind }
      localStorage.setItem(key, JSON.stringify([row, ...history()].slice(0, 20)))
    } catch { report('未能记录交接，请直接检查官网。') }
  })
  const copy = async (text: string) => {
    try { await navigator.clipboard.writeText(text); report('已复制到剪贴板') }
    catch { report('请选中上方文字手动复制。') }
  }
  const retry = <div className={css.row}>
    <small role="status">{confirming ? t.rechecking : audit.message}</small>
    <button type="button" disabled={busy || confirming || listing === undefined} onClick={() => {
      setListing(undefined); count(previous => previous + 1); report(''); show(undefined)
    }}>{t.refresh}</button>
  </div>
  const reveal = (file: string) => {
    void media({ op: 'reveal', file }).catch(() => { report(t.missing) })
  }
  if (state.dock.slot) return <section className={css.webPanel} aria-label="发布准备">
    <Website site={target} state={state} exit={exit} retry={compose} />
    {hint && <p role="status">{hint}</p>}
  </section>
  return <section className={css.prepare} aria-label="发布准备">
    <div className={css.row}><strong>{target.name} · 版本 {version}</strong>
      <button type="button" onClick={exit}>返回文案</button></div>
    <h2>{target.id === 'x' ? '帖子预览' : title}</h2>
    <p className={css.post}>{post}</p>
    <p>{length} 字符 · {reviewed ? '已审阅' : '待审阅'} · 已选 {chosen.length} / {available.length} 份素材（{chosen.length - video} 张图片，{video} 条视频）</p>
    {!available.length && <p>示例图和参考文档不会自动交接。</p>}
    {examples}
    {album ? <div className={css.photos}>
      {available.map((file,i) => <div key={file}>
        <label title={'第 ' + String(i+1) + ' 张配图'} data-selected={chosen.includes(file)}>
          {previews.has(file) && <Photo picture={{ file }}/>}
          <input type="checkbox" aria-label={'第 ' + String(i+1) + ' 张配图'} checked={chosen.includes(file)} disabled={blocked}
            onChange={(e) => { select(file, e.target.checked) }} />
          <small>{i+1}</small>
        </label>
        <button type="button" aria-label={t.locate(i + 1)} title={copyLabel(names, file)}
          onClick={() => { reveal(file) }}>{t.reveal}</button>
      </div>)}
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
    {reason && <p role="status">{reason}</p>}
    <div className={css.row}>
      {!reviewed && <button type="button" onClick={review}>审阅成品</button>}
      <button type="button" disabled={blocked} onClick={materials}>选择素材</button>
    </div>
    <div className={css.handoff}>
      <b>{target.host} · {t.formats[target.format]}</b>
      {embedded(target.id) && <CreatorAccounts key={target.id} platform={target.id} disabled={blocked} />}
      <p>{t.consent}</p>
      <button type="button" className={css.go} disabled={!!reason || blocked || !audit.ready} onClick={() => { void compose() }}>{t.send}</button>
      {note}
      <div className={css.row}>
        {(embedded(target.id) || reply?.kind === 'manual' || reply?.kind === 'handover') && <button type="button" disabled={blocked}
          onClick={() => { void invoke({ op: 'focus', platform: target.id }) }}>{t.focus}</button>}
        <button type="button" disabled={blocked} onClick={() => { if (current()) void invoke({ op: 'dashboard', platform: target.id }) }}>进入后台</button>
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
