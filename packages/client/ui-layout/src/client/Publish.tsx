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
import { SocialStation } from './SocialStation.tsx'
import social from './Social.module.css'

const destinations = {
  小红书: { id: 'red', host: 'creator.xiaohongshu.com', name: '小红书' },
  'X 英文': { id: 'x', host: 'x.com', name: 'X' },
  抖音: { id: 'douyin', host: 'creator.douyin.com', name: '抖音' },
  哔哩哔哩: { id: 'bilibili', host: 'member.bilibili.com', name: '哔哩哔哩' },
  快手: { id: 'kuaishou', host: 'cp.kuaishou.com', name: '快手' },
  视频号: { id: 'channels', host: 'channels.weixin.qq.com', name: '视频号' },
  公众号: { id: 'wechat', host: 'mp.weixin.qq.com', name: '公众号' },
  TikTok: { id: 'tiktok', host: 'www.tiktok.com', name: 'TikTok' },
  Instagram: { id: 'instagram', host: 'www.instagram.com', name: 'Instagram' },
  YouTube: { id: 'youtube', host: 'studio.youtube.com', name: 'YouTube' },
} as const
type ChannelInfo = typeof destinations[Channel]
const assisted = (target: ChannelInfo) => ['red', 'douyin', 'x'].includes(target.id)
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

function usePlatform() {
  const [busy, working] = useState(false)
  const [reply, show] = useState<Receipt>()
  const invoke = async (request: object) => {
    working(true); show(undefined)
    try {
      const bridge = (window as Window & Bridge).mediaDeskPlatforms
      const result = bridge ? await bridge(request) : failed('请使用桌面客户端打开官方后台。')
      show(result)
      return result
    } catch { show(failed('官网窗口无法访问。请保留本稿并检查网络。')); return undefined }
    finally { working(false) }
  }
  const note = busy ? <p role="status">正在打开官网并核对页面…</p>
    : reply && <p role={reply.kind === 'error' ? 'alert' : 'status'}>{reply.message}</p>
  return { invoke, show, busy, note }
}

function Site({ site }: { site: ChannelInfo }) {
  const { invoke, busy, note } = usePlatform()
  const [confirm, ask] = useState(false)
  return <section className={css.site} aria-label={site.name + '后台'}>
    <div className={css.row}>
      <span className={css.mark} data-brand={site.id}>{site.name.slice(0, 1)}</span>
      <div className={css.identity}><b>{site.name} <small>· {assisted(site) ? '支持填稿' : '手动交接'}</small></b><small>{site.host}</small></div>
      <button type="button" disabled={busy} onClick={() => { void invoke({ op: 'dashboard', platform: site.id }) }}>进入后台</button>
      {browserOption(site) && <button type="button" disabled={busy} title={t.browserInfo}
        onClick={() => { void invoke({ op: 'browser', platform: site.id }) }}>{t.browser}</button>}
      <button type="button" disabled={busy} onClick={() => { ask(!confirm) }}>清除登录</button>
    </div>
    {site.id === 'douyin' && <small>{t.video}</small>}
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
    <p>各平台独立登录，账号和发布状态以官网为准。</p>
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
  const manualAlbum = target.id === 'douyin' && album
  const [chosen, choose] = useState(available)
  const [listing, setListing] = useState<MediaFile[] | null>()
  const [attempt, count] = useState(0)
  const checking = useRef<AbortController | undefined>(undefined)
  const [confirming, confirm] = useState(false)
  const requested = available.length > 0 && assisted(target)
  useEffect(() => {
    if (!requested) return
    let live = true
    void exportsListing().then((files) => { if (live) setListing(files) })
    return () => { live = false; checking.current?.abort() }
  }, [requested, attempt])
  const audit = preflight(chosen, listing, manualAlbum ? 'manual' : 'automatic')
  const previews = previewableImages(available, listing)
  const [hint, report] = useState('')
  const { invoke, show, busy, note } = usePlatform()
  const video = chosen.filter(f => suffix(f) === 'mp4').length
  const length = Array.from(post).length
  function refusal() {
    if (!reviewed) return t.unreviewed
    if (target.id === 'x' && length > 280) return '正文和话题超过 280 个字符，请精简。'
    if (target.id === 'x' && chosen.length > 4) return '本次最多选 4 张图片。'
    if (target.id === 'red' && !chosen.length) return '请添加图片或视频副本。'
    if (target.id === 'douyin' && !manualAlbum && video !== 1) return '请选择一份 MP4 视频。'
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
  const compose = async () => {
    if (!assisted(target) || manualAlbum || reason || busy || !audit.ready || !current()) return
    const result = await invoke({ op: 'compose', workId: work.id, platform: target.id, version, reviewed,
      title, body: post, files: chosen })
    if (result?.kind !== 'handover' && result?.kind !== 'manual') return
    try {
      const row = { work: work.id, version, target: target.name, time: Date.now(), state: result.kind }
      localStorage.setItem(key, JSON.stringify([row, ...history()].slice(0, 20)))
    } catch { report('未能记录交接，请直接检查官网。') }
  }
  const openDashboard = async () => {
    if (busy || checking.current) return
    if (manualAlbum) {
      if (reason || !audit.ready || !current()) return
      const check = new AbortController()
      checking.current = check
      confirm(true)
      const files = await exportsListing()
      if (check.signal.aborted) return
      checking.current = undefined
      confirm(false)
      setListing(files)
      if (!preflight(available, files, 'manual').ready || !current()) return
    }
    await invoke({ op: 'dashboard', platform: target.id })
  }
  const copy = async (text: string) => {
    try { await navigator.clipboard.writeText(text); report('已复制到剪贴板') }
    catch { report('请选中上方文字手动复制。') }
  }
  const retry = <div className={css.row}>
    <small role="status">{confirming ? t.rechecking : audit.message}</small>
    <button type="button" disabled={busy || confirming || listing === undefined} onClick={() => {
      setListing(undefined); count(previous => previous + 1); report('')
    }}>{t.refresh}</button>
  </div>
  const reveal = (file: string) => {
    void media({ op: 'reveal', file }).catch(() => { report(t.missing) })
  }
  if (!assisted(target) || manualAlbum) return <section className={css.prepare} aria-label="发布准备">
    <div className={css.row}><strong>{target.name} · 版本 {version}</strong>
      <button type="button" onClick={exit}>返回文案</button></div>
    <h2>{title}</h2>
    <p className={css.post}>{post}</p>
    <p>{length} 字符 · {reviewed ? '已审阅' : '待审阅'} · {available.length} 份可用素材</p>
    {examples}
    {manualAlbum ? <>
      <p>{t.album}</p>
      <div className={social.album}>
        {available.map((file, i) => <button type="button" key={file} aria-label={t.locate(i + 1)}
          title={copyLabel(names, file)} onClick={() => { reveal(file) }}>
          {previews.has(file) && <Photo picture={{ file }} />}<span>{i + 1}</span>
        </button>)}
      </div>
      {retry}
      {audit.ready && previews.size < available.length && <p>{t.tooLarge}</p>}
      {reason && <p role="status">{reason}</p>}
    </> : available.map((file, i) => <div key={file} className={css.row}>
      <span>素材 {i + 1} · {suffix(file).toUpperCase()} · {copyLabel(names, file)}</span>
      <button type="button" onClick={() => { reveal(file) }}>在访达显示</button>
    </div>)}
    <div className={css.row}>
      {!reviewed && <button type="button" onClick={review}>审阅成品</button>}
      <button type="button" onClick={materials}>选择素材</button>
    </div>
    <div className={css.handoff}>
      <b>{target.host} · 手动交接</b>
      <p>{t.manual}</p>
      {browserOption(target) && <p>{t.browserInfo}</p>}
      <div className={css.row}>
        <button type="button" onClick={() => { void copy(title) }}>复制标题</button>
        <button type="button" onClick={() => { void copy(post) }}>复制正文</button>
        <button type="button" disabled={busy || confirming || manualAlbum && (!!reason || !audit.ready)}
          onClick={() => { void openDashboard() }}>进入后台</button>
        {browserOption(target) && <button type="button" disabled={busy}
          onClick={() => { void invoke({ op: 'browser', platform: target.id }) }}>{t.browser}</button>}
      </div>
      {note}{hint && <p role="status">{hint}</p>}
    </div>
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
      {available.map((file,i) => <label key={file} title={'第 ' + String(i+1) + ' 张配图'} data-selected={chosen.includes(file)}>
        {previews.has(file) && <Photo picture={{ file }}/>}
        <input type="checkbox" aria-label={'第 ' + String(i+1) + ' 张配图'} checked={chosen.includes(file)} disabled={busy}
          onChange={(e) => { choose(available.filter(f => f === file ? e.target.checked : chosen.includes(f))) }} />
        <small>{i+1}</small>
      </label>)}
    </div> : !!available.length && <div className={css.attachments}>
      {available.map(file => <div className={css.row} key={file}>
        <label title={copyLabel(names,file)}><input type="checkbox" checked={chosen.includes(file)} disabled={busy} onChange={(e) => {
          const checked = e.target.checked
          choose(available.filter(f => f === file ? checked : chosen.includes(f)))
        }} /><span>素材 {files.indexOf(file) + 1} · {names.get(file) || file.slice(-12)}</span></label>
        <button type="button" onClick={() => { void media({ op: 'reveal', file }).catch(() => { report('副本不可用，请重新导出。') }) }}>在访达显示</button>
      </div>)}
    </div>}
    {requested && retry}
    {reason && <p role="status">{reason}</p>}
    <div className={css.row}>
      {!reviewed && <button type="button" onClick={review}>审阅成品</button>}
      {!album && <button type="button" onClick={materials}>选择素材</button>}
    </div>
    <div className={css.handoff}>
      <b>{target.host}</b>
      <p>点击后会把预览文字和勾选的素材交给官网。请核对登录账号和上传结果，最后由你发布。</p>
      <button type="button" className={css.go} disabled={!!reason || busy || !audit.ready} onClick={() => { void compose() }}>打开并填稿</button>
      {note}
      <div className={css.row}>
        <button type="button" disabled={busy} onClick={() => { void invoke({ op: 'dashboard', platform: target.id }) }}>进入后台</button>
        {target.id !== 'x' && <button type="button" onClick={() => { void copy(title) }}>复制标题</button>}
        <button type="button" onClick={() => { void copy(post) }}>复制正文</button>
      </div>
      {hint && <p role="status">{hint}</p>}
    </div>
  </section>
}
