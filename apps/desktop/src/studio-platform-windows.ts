/** Per-platform official website windows. They never receive the product preload. */
import { lstat, open } from 'node:fs/promises'
import { createHash, randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { constants } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'
import * as electron from 'electron'
import { app, BrowserWindow, session, shell, WebContentsView, type Session } from 'electron'
import { projects } from './studio-projects.ts'
import { creatorAccount, parseAccountAction, type CreatorPlatform, type AccountList } from './studio-accounts.ts'
import { queryStation, type StationResult } from './studio-platform-cli.ts'
import { CreatorView, dockRect, type DockRect } from './studio-web-dock.ts'
import { mediaPath } from './studio-media.ts'
import { allowedPage, creatorLogin, destination, eligibleEditor, fillScript, parseHandoff, resumeFromHome, sites,
  type Attachment, type HandoffLease, type Draft, type Handoff, type Platform, type Progress, type Step } from './studio-platforms.ts'

// Session identity, including hidden views in other projects, is the clearing boundary.
const usage = new WeakMap<Session, { views: number; clearing: boolean }>()
type Entry = {
  preparation?: { digest: string; workId: string; version: number; stale: boolean }
  lease?: { id: string; deadline: number; signal: AbortSignal; writtenUrl?: string }
  loading: boolean
  win: BrowserWindow | CreatorView
  fingerprint: string
  selected: boolean
  filled: boolean
}
type Feedback = {
  notSubmitted?: true
  canRecheck?: true
  waitingForLogin?: boolean
  kind: 'ready' | 'waiting' | 'stale' | 'error' | 'manual' | 'handover' | 'opened' | 'cleared'
  message: string
}

function writtenPage(entry: Entry, platform: Platform) {
  const { win, lease } = entry
  if (!entry.selected || entry.filled || entry.loading || !lease?.writtenUrl || lease.signal.aborted
    || entry.preparation?.stale || win.isDestroyed() || !win.isVisible()) return false
  const wc = win.webContents
  return !wc.isLoadingMainFrame() && wc.getURL() === lease.writtenUrl && eligibleEditor(platform, lease.writtenUrl)
}

const feedback = (kind: Feedback['kind'], message: string): Feedback => ({ kind, message })
const manual = (message: string) => feedback('manual', message)
function unavailable(platform?: Platform) {
  const steps: Partial<Record<Platform, string>> = {
    wechat: '请打开新建图文页。', youtube: '请在 YouTube 工作室选择创建、上传视频。', instagram: '请在 Instagram 新建帖子。',
  }
  return manual('未识别到可填写的编辑器。' + (platform && steps[platform] || '请核对官网页面，切到发布页后重试。') + '若仍未识别，请手动填写。')
}
const pendingEvidence: Partial<Record<Progress, string>> = {
  'account-pending': '官网登录账号',
  'topics-pending': '官网原生话题',
  'video-pending': '视频画面与原片',
  'transcode-pending': '抖音最终转码结果',
  'order-pending': '官网图片顺序',
}

function stopped(state: Progress) {
  if (state === 'account-changed') return feedback('stale', '官网登录账号已变化或无法确认，已停止填稿。请核对账号与当前页面，避免重复上传。')
  const subject = pendingEvidence[state]
  if (subject) return manual(subject + '待核对。请在当前官网页面检查，勿重复上传。尚未发布。')
}

const totalLimit = 32 * 1024 * 1024

async function assets(draft: Draft, root: string): Promise<Attachment[]> {
  const result: Attachment[] = []
  let size = 0
  for (const file of draft.files) {
    const path = await mediaPath(root, file)
    size += (await lstat(path)).size
    if (size > totalLimit) throw Error('本次自动交接最多 32 MiB，请在官网手动选择素材。')
    const handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW)
    try {
      const bytes = await handle.readFile()
      const png = file.endsWith('.png')
      if (png ? bytes.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a' : bytes.subarray(4, 8).toString() !== 'ftyp') {
        throw Error('副本格式发生变化，请重新导出。')
      }
      result.push({ mime: png ? 'image/png' : 'video/mp4', bytes: bytes.toString('base64') })
    } finally { await handle.close() }
  }
  return result
}

// Desktop consistency check. Local aliases do not prove the identity logged into a website.
type Binding={ account:string;digest:string }
// The local profile directory contains aliases only. A renderer request cannot supply this evidence.
type CreatorIdentities = {
  digestFor(platform: CreatorPlatform, account: string): string | undefined
}
function preparation(payload:unknown):Binding|undefined {
  const raw=(payload as { binding?:unknown }).binding
  if(!raw||typeof raw!=='object'||Array.isArray(raw)||Object.keys(raw).length!==2)return
  const { account,digest }=raw as Partial<Binding>
  if(typeof account!=='string'||!account||account.length>80||typeof digest!=='string'||!/^[a-f0-9]{64}$/u.test(digest))return
  return { account,digest }
}
function samePreparation(draft:Draft, binding:Binding, copies:Attachment[]){
  const hashes=copies.map(c=>createHash('sha256').update(c.bytes,'base64').digest('hex'))
  const fields=[draft.platform,binding.account,draft.workId,draft.version,draft.title,draft.body,draft.files,hashes]
  return createHash('sha256').update(JSON.stringify(fields)).digest('hex')===binding.digest
}
const changed=()=>feedback('stale','本机账号、稿件或附件已变化。请重新核对后再填稿。')
const stalePage = () => feedback('stale', '原填稿页无法继续核对。请在官网检查当前稿件，避免重复上传。')

const dashboardUrls = {
  douyin: 'https://creator.douyin.com/creator-micro/home',
  red: 'https://creator.xiaohongshu.com/new/home',
}
const probes = new Map<number, string>()
const pins = new WeakMap<Session, { platform: CreatorPlatform; account: string; hash: string }>()

// Runs only in an unattached view. Only the official creator dashboard can supply the public account ID.
function publicIdentity(platform: CreatorPlatform, url: string, login: string) {
  if (window.top !== window || location.href !== url) return null
  const visible = (selector: string) => Array.from(document.querySelectorAll<HTMLElement>(selector))
    .filter(node => node.isConnected && node.getClientRects().length && !node.isContentEditable
      && !node.closest('[hidden],[inert],[aria-hidden=true],[contenteditable=true]')
      && (!('checkVisibility' in node) || node.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }))
      && getComputedStyle(node).visibility === 'visible' && getComputedStyle(node).opacity !== '0')
  if (visible(login).length) return null
  if (platform === 'red') {
    const descriptions = visible('.base .text .others.description-text')
    const names = visible('.base .account-name')
    if (descriptions.length > 1 || names.length > 1) return null
    const description = descriptions[0]
    const base = description?.closest('.base')
    if (!description || !base || names[0]?.closest('.base') !== base) return
    const text = description.innerText
    if (text.indexOf('小红书账号', 1) !== -1) return null
    return /^小红书账号: ([0-9]{10})(?:\r?\n|$)/u.exec(text)?.[1]
  }
  const ids = visible(':is([class^="header-"],[class*=" header-"]) :is([class^="unique_id-"],[class*=" unique_id-"])')
  if (!ids.length) return
  if (ids.length > 1) return null
  return /^抖音号(?:\s*[:：]\s*|\s+)([\w.-]{1,64})$/u.exec(ids[0]?.innerText.trim() ?? '')?.[1] ?? null
}

function creatorPreferences(profile: Session) {
  return { session: profile, sandbox: true, contextIsolation: true,
    nodeIntegration: false, nodeIntegrationInSubFrames: false, webviewTag: false, webSecurity: true }
}

const probeLimit = 18_000

async function probeIdentity(
  platform: CreatorPlatform, profile: Session, signal: AbortSignal, secondView = false,
): Promise<string | undefined> {
  if (signal.aborted) return
  const url = dashboardUrls[platform]
  const view = new WebContentsView({ webPreferences: { ...creatorPreferences(profile), disableDialogs: true } })
  const wc = view.webContents
  const id = wc.id
  const close = () => {
    if (!probes.delete(id) || wc.isDestroyed()) return
    if (signal.aborted) wc.stop()
    wc.close()
  }
  probes.set(id, url)
  signal.addEventListener('abort', close, { once: true })
  try {
    if (wc.session !== profile) return
    view.setBounds({ x: 0, y: 0, width: 1280, height: 800 })
    wc.setWindowOpenHandler(() => ({ action: 'deny' }))
    wc.on('will-attach-webview', (event) => { event.preventDefault() })
    wc.on('will-navigate', (event) => { event.preventDefault() })
    wc.on('will-redirect', (event) => { event.preventDefault() })
    wc.on('login', (event, _info, _auth, callback) => { event.preventDefault(); callback() })
    await wc.loadURL(url)
    const code = '(' + publicIdentity.toString() + ')(...' + JSON.stringify([platform, url, creatorLogin]) + ')'
    // The Douyin shell can finish loading several seconds before its account header.
    // Only a missing ID can wait. Navigation, ambiguity and the original lease still stop the probe.
    const observations = platform === 'red' ? 10 : secondView ? 31 : 16
    const moved = () => signal.aborted || wc.isDestroyed() || wc.session !== profile || wc.getURL() !== url
    for (let i = 0; i < observations; i++) {
      if (moved()) return
      const result: unknown = await wc.executeJavaScriptInIsolatedWorld(1005, [{ code }])
      if (moved()) return
      if (result !== undefined) {
        if (typeof result === 'string' && /^[\w.-]{1,64}$/u.test(result)) return result
        return
      }
      if (i + 1 < observations) await delay(200, undefined, { signal })
    }
    // Some cold dashboards never mount their header. Replace only the read-only view,
    // sharing the original abort deadline. Never navigate or retry the editor.
    signal.throwIfAborted()
    if (platform === 'douyin' && !secondView && !wc.isDestroyed()
      && wc.session === profile && wc.getURL() === url) {
      close()
      return await probeIdentity(platform, profile, signal, true)
    }
  } catch {
    // Redirects, failed loads and renderer loss leave the account unverified.
    return
  } finally {
    signal.removeEventListener('abort', close)
    close()
  }
}

function isolate(platform: Platform, profile: Session) {
  profile.setPermissionRequestHandler((_wc, _permission, callback) => { callback(false) })
  profile.setPermissionCheckHandler(() => false)
  profile.setDevicePermissionHandler(() => false)
  profile.setDisplayMediaRequestHandler((_request, callback) => { callback({}) })
  profile.on('will-download', (event) => { event.preventDefault() })
  profile.webRequest.onBeforeRequest((details, respond) => {
    const url = new URL(details.url)
    const forbidden = url.username || url.password || !['https:', 'wss:', 'data:', 'blob:', 'about:'].includes(url.protocol)
      || ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
    const probe = details.webContentsId === undefined ? undefined : probes.get(details.webContentsId)
    const blocked = details.resourceType === 'mainFrame' && (probe ? details.url !== probe : !allowedPage(platform, details.url))
    respond({ cancel: !!forbidden || blocked })
  })
}

// Observe only change metadata throughout the lease, including the gaps between isolated calls.
function watchLogin(profile: Session, platform: CreatorPlatform, controller: AbortController) {
  const host = new URL(dashboardUrls[platform]).hostname
  const revoke = (_event: Electron.Event, cookie?: Pick<Electron.Cookie, 'domain' | 'name' | 'httpOnly'>) => {
    if (cookie) {
      const domain = cookie.domain?.replace(/^\./, '')
      if (domain && host !== domain && !host.endsWith('.' + domain)) return
      if (!cookie.httpOnly && !/session|passport|auth|login|token|^(?:sid|uid|sso)(?:_|$)/i.test(cookie.name)) return
    }
    controller.abort('account-changed')
  }
  profile.cookies.on('changed', revoke)
  return () => { profile.cookies.off('changed', revoke) }
}

type AccountCheck = (phase: 'inspect' | 'verify') => Promise<Feedback | undefined>

async function fill(entry: Entry, draft: Draft, copies: Attachment[], active: () => boolean, lease?: HandoffLease,
  verifyAccount?: AccountCheck): Promise<Feedback> {
  const { win } = entry
  const paired = draft.platform === 'red' || draft.platform === 'douyin'
  const expected = copies.map(item => createHash('sha256').update(item.bytes,'base64').digest('hex'))
  const run = async (step: Step): Promise<Progress> => {
    if (lease?.readbackOnly && step !== 'verify') return 'unavailable'
    if (!active() || win.isDestroyed() || !win.isVisible()) return 'unavailable'
    if (paired && step !== 'check' && !lease?.expectedAccountHash) return 'account-pending'
    const url = win.webContents.getURL()
    if (!eligibleEditor(draft.platform, url)) {
      return allowedPage(draft.platform, url) && /^\/login\/?$/.test(new URL(url).pathname) ? 'login' : 'unavailable'
    }
    const visual = step === 'verify' && paired && copies.every(f => f.mime === 'image/png')
    const code = fillScript(draft, step, step === 'select' || visual ? copies : [], step === 'verify' || step === 'write' ? expected : [], lease)
    const wc = win.webContents
    const profile = verifyAccount && wc.session
    const result: unknown = await wc.executeJavaScriptInIsolatedWorld(1005, [{ code }])
    if (profile && (wc.isDestroyed() || wc.session !== profile)) return 'account-changed'
    if (!active()) return 'unavailable'
    if (typeof result === 'string' && (Object.hasOwn(pendingEvidence, result)
      || ['hidden', 'login', 'wait', 'occupied', 'ready', 'selected', 'written', 'matched', 'preview', 'account-changed'].includes(result))) {
      return result as Progress
    }
    return 'unavailable'
  }
  if (entry.filled) return manual('这份稿件已交接过。请在当前官网窗口核对，不重复写入。')
  const login = (): Feedback => draft.platform === 'red' || draft.platform === 'douyin'
    ? { ...manual('请在右侧登录' + sites[draft.platform].name + '。登录后会自动继续填入，若未继续可手动点「自动填入当前稿」。'), waitingForLogin: true }
    : manual('请先在右侧登录' + sites[draft.platform].name + '，然后点「打开并填稿」继续。')
  const conflict = () => manual('发现已有内容或素材，已停止。请在官网核对，避免覆盖或重复上传。')
  const video = draft.platform === 'douyin' && copies.length === 1 && copies[0]?.mime === 'video/mp4'
  const waitFor = async (step: Step) => {
    // Select once. A playable preview can take much longer than the image
    // editor to appear. After text is written only read-only verification runs.
    const verifyVideo = video && step === 'verify'
    const attempts = verifyVideo ? 120 : video && step === 'write' ? 90 : 24
    let topicChecks = 0
    for (let i = 0; i < attempts; i++) {
      const state = await run(step)
      // Chromium may still report a hidden document on the first frame of a newly attached view.
      // Only repeat the read-only check, while the same native view and lease are both active.
      if (state === 'hidden' && step === 'check' && i < 4 && active() && !win.isDestroyed() && win.isVisible()) {
        await delay(80)
        continue
      }
      const pending = step === 'verify' && Object.hasOwn(pendingEvidence, state)
      const awaitingIdentity = step === 'check' && state === 'account-pending' && !!lease?.expectedAccountHash
      if (state !== 'wait' && !pending && !awaitingIdentity) return state
      // Native topics are checked after video processing. A literal hashtag should
      // not keep the composer busy for the remainder of the transcode window.
      if (lease?.readbackOnly && i >= 2) return state
      if (verifyVideo && state === 'topics-pending' && ++topicChecks >= 3) return state
      if (i + 1 === attempts || !active() || (lease && Date.now() >= lease.deadline)) return state
      await delay(verifyVideo ? 1000 : video && step === 'write' ? 500 : 250)
    }
    return 'wait'
  }
  const pendingMedia = (check: Progress) => check !== 'account-pending' && Object.hasOwn(pendingEvidence, check)
  const report = (check: Progress): Feedback => {
    if (lease?.readbackOnly && (check === 'unavailable' || check === 'login' || check === 'hidden')) return stalePage()
    if (check === 'occupied' && lease?.readbackOnly) {
      return manual('官网稿件与本地版本不一致。已保留官网内容，请核对后再检查。未重新上传。')
    }
    const pending = stopped(check)
    if (pending) {
      if (pending.kind === 'manual' && pendingMedia(check) && lease && lease.id === entry.lease?.id
        && Date.now() < lease.deadline && active() && writtenPage(entry, draft.platform)) {
        return { ...pending, canRecheck: true }
      }
      return pending
    }
    if (video && (check === 'preview' || check === 'matched')) {
      entry.filled = true
      return feedback('handover', '已核对抖音账号、标题、正文、话题、三处视频画面和转码结果。尚未发布。')
    }
    if (check === 'preview') {
      entry.filled = true
      return feedback('handover', '已核对官网账号、文案、话题和 ' + String(copies.length) + ' 张缩略图的顺序。请在官网确认上传进度、账号及可见范围，最后由你发布。')
    }
    if (check === 'matched') {
      entry.filled = true
      return feedback('handover', copies.length ? '已核对网页文字和文件框内 ' + String(copies.length) + ' 份附件的内容与顺序。请在官网确认上传进度、账号及可见范围，最后由你发布。'
        : '已核对网页文字，请在官网确认账号和内容后发布。')
    }
    if (video) return manual('视频画面、文字或转码结果待核对。请查看当前抖音页面，勿重复上传。')
    return manual(entry.selected ? '文字和 ' + String(copies.length) + ' 份附件待核对。请在官网检查图片顺序、数量及上传进度，避免重复上传。'
      : '尚未核对网页文字。请检查官网页面，必要时手动粘贴。')
  }
  const verify = async () => {
    let check = paired ? await waitFor('verify') : await run('verify')
    if (verifyAccount && (check === 'preview' || check === 'matched' || pendingMedia(check))) {
      const issue = await verifyAccount('verify')
      if (issue) return issue
      check = await run('verify')
    }
    return report(check)
  }
  if (lease?.readbackOnly && (entry.lease?.id !== lease.id || !writtenPage(entry, draft.platform))) return stalePage()
  if (entry.selected) {
    if (!paired || !lease || (!verifyAccount && !lease.expectedAccountHash)) {
      return manual('上次已尝试选择素材，上传结果不明。请在官网确认或手动补齐，不再自动填写。')
    }
    // Recheck the already selected page only; never select files or write again.
    if (verifyAccount) {
      const issue = await verifyAccount('verify')
      if (issue) return issue
    }
    return verify()
  }
  if (copies.length) {
    let check = await waitFor('check')
    if (check === 'account-pending' && verifyAccount) {
      const issue = await verifyAccount('inspect')
      if (issue) return issue
      check = await waitFor('check')
    }
    const blocked = stopped(check)
    if (blocked) return blocked
    if (check === 'hidden') return { ...manual('填稿页暂不可见，尚未选择附件。请回到当前窗口后重试。'), notSubmitted:true }
    if (check === 'login') return login()
    if (check === 'occupied') return conflict()
    if (check !== 'ready') return { ...unavailable(draft.platform), notSubmitted:true }
    const issue = await verifyAccount?.('verify')
    if (issue) return { ...issue, notSubmitted:true }
    // A navigation error after dispatch is ambiguous. Never repeat an attachment automatically.
    entry.selected = true
    const selection = await run('select')
    if (selection === 'occupied') return conflict()
    if (selection !== 'selected') return stopped(selection) ?? manual('素材选择结果待核对。请检查官网，避免重复上传。')
  }
  if (verifyAccount && lease) {
    // Wait for a writable form without repeatedly loading the dashboard during transcoding.
    lease.inspectWrite = true
    const form = await waitFor('write')
    delete lease.inspectWrite
    if (form === 'occupied') return conflict()
    if (form !== 'ready') return stopped(form) ?? manual('已选择素材，编辑页待核对。请在官网检查，勿重复上传。')
    const issue = await verifyAccount('verify')
    if (issue) return issue
  }
  const result = verifyAccount ? await run('write') : await waitFor(draft.platform === 'x' ? 'verify' : 'write')
  const blocked = stopped(result)
  if (blocked) return blocked
  if (result === 'occupied') return conflict()
  if (result === 'login' && !entry.selected) return login()
  if (result === 'unavailable' || result === 'login') return entry.selected ? manual('附件内容与顺序待核对。请在官网检查，不要重复上传。') : unavailable(draft.platform)
  if (result === 'written' || result === 'matched') {
    if (paired && entry.lease && entry.lease.id === lease?.id) entry.lease.writtenUrl = win.webContents.getURL()
    await delay(480)
    return verify()
  }
  return report(result)
}

// Serialized into the isolated creator view. Inspect presence only, never form values.
function readyAfterLogin(home: boolean, login: string) {
  if (document.visibilityState !== 'visible' || document.readyState === 'loading') return false
  if (Array.from(document.querySelectorAll<HTMLElement>(login)).some(node =>
    node.getClientRects().length && getComputedStyle(node).visibility !== 'hidden')) return false
  return home || !!document.querySelector('input[type=file]')
}

/** One dashboard and at most one outstanding compose window per platform. */
export class StudioPlatforms {
  private readonly windows = new Map<string, Entry>()
  private readonly busy = new Set<Platform>()
  private readonly root: string

  private readonly projectId: string | undefined
  private readonly identities: CreatorIdentities | undefined
  private dock: undefined | {
    rect: DockRect
    platform: Platform
    zoom: number
    view?: CreatorView
    hidden: boolean
    controller: AbortController
  }
  private epoch = 0
  private readonly stationReads = new Set<AbortController>()

  /** Hide this project's account windows and invalidate in-flight attempts before switching projects. */
  suspend() {
    this.epoch++
    this.dock?.controller.abort()
    for (const controller of this.stationReads) controller.abort()
    for (const { win } of this.windows.values()) {
      if (!win.isDestroyed()) win.hide()
    }
  }

  /** @param root - Profile-specific export location.
   * @param projectId - Default profile uses the existing named partition.
   * @param identities - Optional verified site digests for editors exposing their ID. Otherwise use the session dashboard.
   */
  constructor(root: string, projectId?: string, identities?: CreatorIdentities) {
    this.root = root
    this.projectId = projectId
    this.identities = identities
  }

  /** Reattach after the project's own renderer has been brought back to the front. */
  resume() {
    const dock = this.dock
    if (dock && !dock.hidden) dock.view?.show(dock.rect, dock.zoom)
  }

  private layout(payload: unknown, zoom: number): Feedback | undefined {
    if (!payload || typeof payload !== 'object') return
    const { op, platform, dock: raw, id } = payload as Record<string, unknown>
    if (op !== 'dock-hide' && op !== 'dock-close' && op !== 'dock-resize') return
    const dock = this.dock
    const next = dockRect(raw)
    if (!dock || dock.platform !== platform || dock.rect.id !== (op === 'dock-resize' ? next?.id : id)) {
      return manual('网页已收起。')
    }
    if (op !== 'dock-resize') dock.controller.abort()
    if (op === 'dock-close') {
      this.dock = undefined
      if (dock.view) {
        // Do not refocus a closing page. Keep its session guarded until Chromium destroys it.
        for (const [key, entry] of this.windows) if (entry.win === dock.view) this.windows.delete(key)
        dock.view.hide()
        dock.view.destroy()
      }
    } else if (op === 'dock-hide') {
      dock.hidden = true
      dock.view?.hide()
    } else if (next) {
      dock.rect = next
      dock.zoom = zoom
      dock.hidden = false
      this.resume()
    }
    return feedback('opened', '')
  }

  // Recheck the original visible form only. No credentials, page data or attachments cross this probe.
  private async loginProgress(payload: { platform?: unknown; id?: unknown }): Promise<Feedback> {
    const dock = this.dock
    const platform = payload.platform
    if (platform !== 'red' && platform !== 'douyin') return changed()
    const entry = this.windows.get(platform + '/compose')
    if (!dock || !entry) return changed()
    const moved = () => dock !== this.dock || dock.platform !== platform || dock.rect.id !== payload.id
      || dock.view !== entry.win || dock.controller.signal.aborted || dock.hidden || entry.win.isDestroyed()
      || entry.preparation?.stale || entry.selected || entry.filled || !entry.win.isVisible()
    if (moved()) return changed()
    const wc = entry.win.webContents
    const url = wc.getURL()
    const wait = feedback('waiting', '')
    if (!allowedPage(platform, url)) return changed()
    if (wc.isLoadingMainFrame() || this.busy.has(platform)) return wait
    const home = resumeFromHome(platform, url, entry)
    if (!home && !eligibleEditor(platform, url)) return wait
    try {
      const code = '(' + readyAfterLogin.toString() + ')(...' + JSON.stringify([home, creatorLogin]) + ')'
      const ready: unknown = await wc.executeJavaScriptInIsolatedWorld(1005, [{ code }])
      if (moved()) return changed()
      return ready === true && wc.getURL() === url ? feedback('ready', '') : wait
    } catch { return wait }
  }

  private present(entry: Entry) {
    const { win } = entry
    if (!(win instanceof CreatorView)) { win.show(); return }
    const dock = this.dock
    if (!dock) return
    dock.view = win
    this.resume()
  }

  private legacy(platform: Platform) {
    return join(this.root, '..', '..', 'Partitions', 'mediadesk-creator-' + platform)
  }

  private account(platform: CreatorPlatform) {
    const home = projects(app.getPath('userData')).get('default').home
    return creatorAccount(home, this.projectId ?? 'default', platform, this.legacy(platform))
  }

  private accountCheck(owner: BrowserWindow, entry: Entry, platform: CreatorPlatform, account: string,
    lease: HandoffLease, controller: AbortController, active: () => boolean): AccountCheck {
    const { signal } = controller
    const wc = entry.win.webContents
    const profile = wc.session
    const current = () => active() && !signal.aborted && Date.now() < lease.deadline
      && !entry.win.isDestroyed() && entry.win.isVisible() && entry.win.webContents === wc && wc.session === profile
      && eligibleEditor(platform, wc.getURL()) && this.profile(platform).profile === profile
    const site = sites[platform].name
    const identifier = platform === 'red' ? '小红书账号' : '抖音号'
    const pending = () => manual(site + '账号待核对。请在创作者后台核对' + identifier + '和账号中心所选账号。勿重复上传。')
    let approved: string | undefined
    return async (phase) => {
      if (!current()) return changed()
      const pin = pins.get(profile)
      if (pin && (pin.platform !== platform || pin.account !== account)) return changed()
      // A previous approval can identify the read-only form. Selection still needs a fresh dashboard.
      if (phase === 'inspect' && pin) {
        lease.expectedAccountHash = pin.hash
        lease.dashboardHash = pin.hash
        return
      }
      const timeout = setTimeout(() => { controller.abort('timeout') }, probeLimit)
      const clear = () => { clearTimeout(timeout) }
      signal.addEventListener('abort', clear, { once: true })
      const id = await probeIdentity(platform, profile, signal).finally(() => {
        clear()
        signal.removeEventListener('abort', clear)
      })
      if (!current()) return changed()
      if (!id) return pending()
      const hash = createHash('sha256').update(id).digest('hex')
      const existing = pins.get(profile)
      if ((existing && (existing.platform !== platform || existing.account !== account || existing.hash !== hash))
        || (lease.dashboardHash && lease.dashboardHash !== hash)) {
        return feedback('stale', site + '账号与已确认的账号不一致。请恢复原登录，或在账号中心新增独立账号。')
      }
      if (!existing && phase === 'inspect') {
        const list = this.account(platform).apply({ op: 'accounts', platform })
        const name = list.options.find(option => option.id === account)?.name
        if (!name || list.current !== account || lease.dashboardHash) return changed()
        const answer = await electron.dialog.showMessageBox(owner, {
          type: 'question', buttons: ['取消', '确认账号'], defaultId: 0, cancelId: 0, signal,
          message: '确认本次登录使用的' + site + '账号',
          detail: '本机账号「' + name + '」\n官网' + identifier + ' ' + id + '\n确认后本次运行仅向这个账号填稿，不会发布。',
        })
        if (answer.response !== 1) return pending()
        if (!current() || pins.has(profile)) return changed()
        approved = hash
      } else if (!existing) {
        // The post-dialog probe runs after form inspection, immediately before the single selection.
        if (approved !== hash) return changed()
        pins.set(profile, { platform, account, hash: approved })
      }
      lease.expectedAccountHash = hash
      lease.dashboardHash = hash
      return undefined
    }
  }

  private profile(platform: Platform) {
    const named = this.projectId && this.projectId !== 'default'
    let account = 'default'
    let profile: Session
    if (platform === 'red' || platform === 'douyin') {
      const binding = this.account(platform)
      account = binding.current
      const location = binding.resolve()
      if (location.path !== undefined) profile = session.fromPath(location.path)
      else profile = session.fromPartition(location.partition)
    } else {
      profile = named ? session.fromPath(this.legacy(platform)) : session.fromPartition('persist:mediadesk-creator-' + platform)
    }
    let use = usage.get(profile)
    if (!use) {
      isolate(platform, profile)
      use = { views: 0, clearing: false }
      usage.set(profile, use)
    }
    return { profile, use, account }
  }

  private create(owner: BrowserWindow, req: Handoff, key: string): Entry {
    const { profile, use } = this.profile(req.platform)
    if (use.clearing) throw Error('正在清除登录数据。')
    const platform = req.platform
    const origin = new URL(sites[platform].home).host
    const label = 'Alca · ' + sites[platform].name + ' · ' + origin
    const webPreferences = creatorPreferences(profile)
    const win = (platform === 'red' || platform === 'douyin') && req.op !== 'station-guide'
      ? new CreatorView(owner, webPreferences)
      : new BrowserWindow({ parent: owner, width: 1160, height: 810, minWidth: 700, minHeight: 550, title: label, webPreferences })
    const wc = win.webContents
    use.views++
    const entry: Entry = { win, loading: true, fingerprint: JSON.stringify(req), selected: false, filled: false }
    this.windows.set(key, entry)
    wc.setWindowOpenHandler(() => ({ action: 'deny' }))
    wc.on('will-attach-webview', (e) => { e.preventDefault() })
    wc.on('will-frame-navigate', (e) => { if (e.isMainFrame && !allowedPage(platform, e.url)) e.preventDefault() })
    wc.on('will-redirect', (e, url, _inPlace, main) => { if (main && !allowedPage(platform, url)) e.preventDefault() })
    wc.on('login', (e, _info, _auth, callback) => { e.preventDefault(); callback() })
    if (!(win instanceof CreatorView)) win.on('page-title-updated', (event) => { event.preventDefault() })
    const cleanup = () => { if (!win.isDestroyed()) win.destroy() }
    owner.once('closed', cleanup)
    const forget = () => {
      use.views--
      owner.off('closed', cleanup)
      if (this.windows.get(key) === entry) this.windows.delete(key)
      if (this.dock?.view === win) { this.dock.controller.abort(); this.dock = undefined }
    }
    if (win instanceof CreatorView) wc.once('destroyed', forget)
    else win.once('closed', forget)
    return entry
  }

  /** @param owner - Verified primary product window. @param payload - Untrusted renderer payload.
   * @returns A bounded progress report. Never reports successful publication.
   */
  async handle(owner: BrowserWindow, payload: unknown, zoom = 1): Promise<Feedback | StationResult | AccountList> {
    // This instruction applies to the operation only. Keep it out of the draft fingerprint.
    const intent = payload as { readbackOnly?: unknown; op?: unknown } | null
    const readbackOnly = intent?.readbackOnly === true
    if (intent?.readbackOnly !== undefined && (!readbackOnly || intent.op !== 'compose')) return changed()
    if (payload && typeof payload === 'object' && (payload as { op?: unknown }).op === 'dock-login') {
      return this.loginProgress(payload)
    }
    const updated = this.layout(payload, zoom)
    if (updated) return updated
    try {
      const action = parseAccountAction(payload)
      if (action) {
        const platform = action.platform
        if (action.op !== 'accounts' && (this.busy.has(platform) || [...this.windows.keys()].some(key => key.startsWith(platform + '/')))) {
          return manual('请先保存官网草稿，关闭本项目的该平台网页后再切换账号。')
        }
        return this.account(platform).apply(action)
      }
    } catch (error) {
      return feedback('error', error instanceof Error && !('code' in error) && !(error instanceof SyntaxError)
        ? error.message : '无法读取或保存账号配置，请保留原配置并重试。')
    }
    let req: Handoff
    try { req = parseHandoff(payload) }
    catch (error) {
      if (readbackOnly) return stalePage()
      return feedback('error', error instanceof Error ? error.message : '请检查交接内容。')
    }
    const { platform, op } = req
    const checked = op === 'compose' && (platform === 'red' || platform === 'douyin')
    if (readbackOnly && !checked) return changed()
    const binding = checked ? preparation(payload) : undefined
    const target = () => {
      if (!binding || !(platform === 'red' || platform === 'douyin')) return
      if (this.account(platform).current !== binding.account) return null
      return this.identities?.digestFor(platform, binding.account)
    }
    let expectedAccountHash: string | undefined
    if (checked) {
      if (!binding) return changed()
      try {
        const digest = target()
        if (digest === null) return changed()
        expectedAccountHash = digest
      } catch { return manual('官网登录账号待核对。未能读取账号绑定，已停止填稿。') }
    }
    const sameAccount = () => {
      if (!checked) return true
      try { return target() === expectedAccountHash } catch { return false }
    }
    // A stale request must not cancel the other site's active dock or its login continuation.
    const form = platform + '/compose'
    const previous = this.windows.get(form)
    if (checked && req.op === 'compose' && previous) {
      const prior = previous.preparation
      if (prior && prior.workId === req.workId && req.version > prior.version) {
        prior.stale = true
        if (this.dock?.view === previous.win && (!readbackOnly || this.busy.has(platform))) this.dock.controller.abort()
      }
      if (!prior || prior.stale || prior.digest !== binding?.digest || previous.fingerprint !== JSON.stringify(req)) {
        return feedback('stale', '官网仍有另一份稿件。请先查看填稿页，保留或关闭旧稿后再交接。')
      }
    }
    const started = this.epoch
    const embedded = (platform === 'red' || platform === 'douyin') && (op === 'dashboard' || op === 'compose' || op === 'focus')
    const rect = dockRect((payload as { dock?: unknown }).dock)
    const readback = readbackOnly || !!(checked && previous?.lease?.writtenUrl && !previous.filled)
    if (readback) {
      const dock = this.dock
      if (!dock || dock.hidden || dock.platform !== platform || dock.rect.id !== rect?.id
        || !previous || dock.view !== previous.win || dock.controller.signal !== previous.lease?.signal
        || owner.isDestroyed() || !writtenPage(previous, platform)) return stalePage()
      if (this.identities && !expectedAccountHash) return changed()
    }
    if (this.busy.has(platform)) return manual('正在准备该平台，请等待本次结果。')
    if (embedded && !readback) {
      if (!rect) return manual('请展开右侧区域后再打开官网。')
      this.dock?.controller.abort()
      this.dock?.view?.hide()
      this.dock = { rect, platform, zoom, hidden: false, controller: new AbortController() }
    }
    const ticket = embedded ? this.dock : undefined
    const active = () => started === this.epoch && !owner.isDestroyed()
      && (!embedded || (ticket === this.dock && !ticket?.hidden && !ticket?.controller.signal.aborted))
    this.busy.add(platform)
    try {
      if (!active()) return unavailable()
      if (op === 'station-check' || op === 'station-list') {
        const controller = new AbortController()
        this.stationReads.add(controller)
        const cancel = () => { controller.abort() }
        owner.once('closed', cancel)
        owner.once('hide', cancel)
        try { return await queryStation(op, controller.signal) }
        finally { this.stationReads.delete(controller); owner.off('closed', cancel); owner.off('hide', cancel) }
      }
      if (op === 'browser') {
        await shell.openExternal(destination(req))
        return feedback('opened', '已请求系统浏览器打开官网，请在浏览器中核对账号。')
      }
      const dashboard = platform + '/dashboard'
      const guide = platform + '/guide'
      if (op === 'clear') {
        if (this.windows.has(form) || this.windows.has(dashboard) || this.windows.has(guide)) return manual('请先保存官网草稿并关闭该平台窗口，再清除登录。')
        const { profile, use, account } = this.profile(platform)
        const check = payload as Record<string, unknown>
        if ((platform === 'red' || platform === 'douyin') && (account !== check.account || check.confirmed !== true)) {
          return feedback('error', '请重新核对要清除的账号及影响范围。')
        }
        if (use.views || use.clearing) return manual('该账号仍在使用，请保存草稿并关闭所有项目中使用它的网页。')
        use.clearing = true
        try {
          await profile.clearStorageData()
          pins.delete(profile)
          await profile.clearCache()
          return feedback('cleared', '已清除本机所选账号的网页登录数据。')
        } finally { use.clearing = false }
      }
      if (op === 'focus') {
        const existing = this.windows.get(form)
        if (!existing) return manual('当前没有待确认的发布页。')
        this.present(existing)
        return feedback('opened', '请在官网检查目标账号与稿件。')
      }
      let key = dashboard
      if (op === 'compose') key = form
      if (op === 'station-guide') key = guide
      const old = this.windows.get(key)
      if (old && old.fingerprint !== JSON.stringify(req)) {
        this.present(old)
        return manual('还有另一份稿件在官网打开。请先检查并关闭旧窗口，再交接这一版。')
      }
      const editorLimit = req.op === 'compose' && req.platform === 'douyin'
        && req.files.length === 1 && req.files[0]?.endsWith('.mp4') ? 195_000 : 20_000
      // First binding, post-approval selection, text and final readback share one fixed deadline.
      const probeCount = readback ? 2 : 4
      const probeBudget = checked && !this.identities ? probeCount * probeLimit : 0
      const limit = (readback ? 12_000 : editorLimit) + probeBudget
      let unwatch: (() => void) | undefined
      const lease: HandoffLease | undefined = ticket ? { id: randomUUID(), deadline: Date.now() + limit } : undefined
      if (lease && expectedAccountHash) lease.expectedAccountHash = expectedAccountHash
      if (readback) {
        // Reuse the document's revocation ID without extending its original write deadline.
        if (!lease || !old?.lease || old !== previous) return stalePage()
        lease.id = old.lease.id
        lease.readbackOnly = true
      }
      const openPage = async () => {
        let copies: Attachment[] = []
        if (req.op === 'compose' && (binding || !old?.selected)) {
          try { copies = await assets(req, this.root) }
          catch (reason) { if(binding)return changed();return feedback('error', reason instanceof Error && !('code' in reason) ? reason.message : '无法读取导出副本。') }
        }
        if (readback && (!active() || !old || !writtenPage(old, platform))) return stalePage()
        if (!active()) return manual('已中止交接。')
        if(binding&&req.op==='compose'&&(!sameAccount()||!samePreparation(req,binding,copies)))return changed()
        const entry = old ?? this.create(owner, req, key)
        if (binding && req.op === 'compose') {
          entry.preparation ??= { digest: binding.digest, workId: req.workId, version: req.version, stale: false }
        }
        if (!readback && req.op === 'compose' && lease && ticket) {
          if (entry.selected && entry.lease) {
            lease.id = entry.lease.id
            lease.deadline = entry.lease.deadline
          } else entry.lease = { id: lease.id, deadline: lease.deadline, signal: ticket.controller.signal }
        }
        if (!readback) this.present(entry)
        // Interrupted loads retry only on the next explicit request.
        if (!readback && (entry.loading || (req.op === 'compose' && resumeFromHome(platform, entry.win.webContents.getURL(), entry)))) {
          entry.loading = true
          try { await entry.win.loadURL(destination(req)) }
          catch (error) {
            if (checked && active() && !entry.selected && !entry.filled) {
              return { ...manual('官网加载失败，尚未上传。'), notSubmitted:true as const }
            }
            throw error
          }
          if (!active()) return manual('已中止交接。')
          entry.loading = false
          if (embedded) this.resume()
        }
        if (req.op === 'compose') {
          if (!sameAccount()) return changed()
          const profile = entry.win.webContents.session
          const valid = () => active() && !entry.preparation?.stale && sameAccount()
            && !entry.win.isDestroyed() && entry.win.webContents.session === profile
            && (!readback || (!!lease && Date.now() < lease.deadline && writtenPage(entry, platform)))
          let verifyAccount: AccountCheck | undefined
          if (!this.identities && binding && ticket && lease && (platform === 'red' || platform === 'douyin')) {
            unwatch = watchLogin(profile, platform, ticket.controller)
            verifyAccount = this.accountCheck(owner, entry, platform, binding.account, lease, ticket.controller, valid)
          }
          const result = await fill(entry, req, copies, valid, lease, verifyAccount)
          if (entry.preparation?.stale || !sameAccount()) return changed()
          if (!readback && checked && copies.length && !entry.selected && !entry.filled && result.kind === 'manual') {
            return { ...result, notSubmitted:true as const }
          }
          return result
        }
        if (op === 'station-guide') return feedback('opened', '已打开小站官方指引。请按需自行安装和授权。')
        return feedback('opened', '已打开官方后台，登录和账号状态以官网为准。')
      }
      if (!ticket || !lease) return await openPage()
      const { controller } = ticket
      const cancelled = Promise.withResolvers<Feedback>()
      const stop = () => {
        const entry = this.windows.get(key)
        if (controller.signal.reason === 'account-changed') cancelled.resolve(changed())
        else if (readback) cancelled.resolve(stalePage())
        else cancelled.resolve(manual(controller.signal.reason === 'timeout'
          ? '官网响应超时，已停止交接。请核对页面后重试，避免重复上传。'
          : '已离开官网，已停止交接。请在重试前核对网页内容。'))
        if (!entry || entry.win.isDestroyed()) return
        if (entry.loading) entry.win.webContents.stop()
        else if (req.op === 'compose') {
          const code = 'globalThis.revokedHandoff = ' + JSON.stringify(lease.id)
          void entry.win.webContents.executeJavaScriptInIsolatedWorld(1005, [{ code }]).catch(() => undefined)
        }
      }
      const hide = () => { controller.abort() }
      owner.once('hide', hide)
      controller.signal.addEventListener('abort', stop)
      const timeout = setTimeout(() => { controller.abort('timeout') }, limit)
      try { return await Promise.race([openPage(), cancelled.promise]) }
      finally {
        clearTimeout(timeout)
        unwatch?.()
        owner.off('hide', hide)
        controller.signal.removeEventListener('abort', stop)
      }
    } catch { return manual('未能确认官网状态。请核对网络和页面，不会自动重试。') }
    finally { this.busy.delete(platform) }
  }
}
