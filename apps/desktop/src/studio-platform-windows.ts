/** Per-platform official website windows. They never receive the product preload. */
import { lstat, open } from 'node:fs/promises'
import { createHash, randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { constants } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'
import { app, BrowserWindow, session, shell, type Session } from 'electron'
import { projects } from './studio-projects.ts'
import { creatorAccount, parseAccountAction, type CreatorPlatform, type AccountList } from './studio-accounts.ts'
import { queryStation, type StationResult } from './studio-platform-cli.ts'
import { CreatorView, dockRect, type DockRect } from './studio-web-dock.ts'
import { mediaPath } from './studio-media.ts'
import { allowedPage, destination, eligibleEditor, fillScript, parseHandoff, resumeFromHome, sites,
  type Attachment, type HandoffLease, type Draft, type Handoff, type Platform, type Progress, type Step } from './studio-platforms.ts'

// Session identity, including hidden views in other projects, is the clearing boundary.
const usage = new WeakMap<Session, { views: number; clearing: boolean }>()
type Entry = {
  binding?: string
  loading: boolean
  win: BrowserWindow | CreatorView
  fingerprint: string
  selected: boolean
  filled: boolean
}
type Feedback = { waitingForLogin?: boolean; kind: 'ready' | 'waiting' | 'stale' | 'error' | 'manual' | 'handover' | 'opened' | 'cleared'; message: string }
const feedback = (kind: Feedback['kind'], message: string): Feedback => ({ kind, message })
const manual = (message: string) => feedback('manual', message)
function unavailable(platform?: Platform) {
  const steps: Partial<Record<Platform, string>> = {
    wechat: '请打开新建图文页。', youtube: '请在 YouTube 工作室选择创建、上传视频。', instagram: '请在 Instagram 新建帖子。',
  }
  return manual('未识别到可填写的编辑器。' + (platform && steps[platform] || '请核对官网页面，切到发布页后重试。') + '若仍未识别，请手动填写。')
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
    respond({ cancel: !!forbidden || details.resourceType === 'mainFrame' && !allowedPage(platform, details.url) })
  })
}

async function fill(entry: Entry, draft: Draft, copies: Attachment[], active: () => boolean, lease?: HandoffLease): Promise<Feedback> {
  const { win } = entry
  const expected = copies.map(item => createHash('sha256').update(item.bytes,'base64').digest('hex'))
  const run = async (step: Step): Promise<Progress> => {
    if (!active() || win.isDestroyed() || !win.isVisible()) return 'unavailable'
    const url = win.webContents.getURL()
    if (!eligibleEditor(draft.platform, url)) {
      return allowedPage(draft.platform, url) && /^\/login\/?$/.test(new URL(url).pathname) ? 'login' : 'unavailable'
    }
    const visual = step === 'verify' && ['red','douyin'].includes(draft.platform) && copies.every(f => f.mime === 'image/png')
    const code = fillScript(draft, step, step === 'select' || visual ? copies : [], step === 'verify' || step === 'write' ? expected : [], lease)
    const result: unknown = await win.webContents.executeJavaScriptInIsolatedWorld(1005, [{ code }])
    if (!active()) return 'unavailable'
    if (typeof result === 'string' && ['hidden', 'login', 'wait', 'occupied', 'ready', 'selected', 'written', 'matched', 'preview'].includes(result)) return result as Progress
    return 'unavailable'
  }
  if (entry.filled) return manual('这份稿件已交接过。请在当前官网窗口核对，不重复写入。')
  if (entry.selected) return manual('上次已尝试选择素材，上传结果不明。请在官网确认或手动补齐，不再自动填写。')
  const login = (): Feedback => draft.platform === 'red' || draft.platform === 'douyin'
    ? { ...manual('请在右侧登录' + sites[draft.platform].name + '。登录后会自动继续填入，若未继续可手动点「自动填入当前稿」。'), waitingForLogin: true }
    : manual('请先在右侧登录' + sites[draft.platform].name + '，然后点「打开并填稿」继续。')
  const conflict = () => manual('发现已有内容或素材，已停止。请在官网核对，避免覆盖或重复上传。')
  const waitFor = async (step: Step) => {
    for (let i = 0; i < 24; i++) {
      const state = await run(step)
      // Chromium may still report a hidden document on the first frame of a newly attached view.
      // Only repeat the read-only check, while the same native view and lease are both active.
      if (state === 'hidden' && step === 'check' && i < 4 && active() && !win.isDestroyed() && win.isVisible()) {
        await delay(80)
        continue
      }
      if (state !== 'wait') return state
      await delay(250)
    }
    return 'wait'
  }
  if (copies.length) {
    const check = await waitFor('check')
    if (check === 'hidden') return manual('填稿页暂不可见，尚未选择附件。请回到当前窗口，再点「自动填入当前稿」。')
    if (check === 'login') return login()
    if (check === 'occupied') return conflict()
    if (check !== 'ready') return unavailable(draft.platform)
    // A navigation error after dispatch is ambiguous. Never repeat an attachment automatically.
    entry.selected = true
    if (await run('select') !== 'selected') return manual('无法确认素材是否已进入页面。请检查官网，避免重复上传。')
  }
  const result = await waitFor(draft.platform === 'x' ? 'verify' : 'write')
  if (result === 'occupied') return conflict()
  if (result === 'login' && !entry.selected) return login()
  if (result === 'unavailable' || result === 'login') return entry.selected ? manual('未能核对全部附件。请在官网检查数量和顺序，不要重复上传。') : unavailable(draft.platform)
  if (result === 'written' || result === 'matched') {
    await delay(480)
    const check = await run('verify')
    if (check === 'preview') {
      entry.filled = true
      return feedback('handover', '已核对网页文案和 ' + String(copies.length) + ' 张缩略图的顺序。请在官网确认上传进度、账号及可见范围，最后由你发布。')
    }
    if (check === 'matched') {
      entry.filled = true
      return feedback('handover', copies.length ? '已核对网页文字和文件框内 ' + String(copies.length) + ' 份附件的内容与顺序。请在官网确认上传进度、账号及可见范围，最后由你发布。'
        : '已核对网页文字，请在官网确认账号和内容后发布。')
    }
  }
  return manual(entry.selected ? '未能核对全部文字和 ' + String(copies.length) + ' 份附件。请在官网检查图片顺序、数量及上传进度，避免重复上传。'
    : '尚未核对网页文字。请检查官网页面，必要时手动粘贴。')
}

// Serialized into the isolated creator view. Inspect presence only, never form values.
function readyAfterLogin(home: boolean) {
  if (document.visibilityState !== 'visible' || document.readyState === 'loading') return false
  const login = 'input[type=password],.login-mask,.login-modal,[role=dialog][aria-label*="登录"],[class*="douyin-login-container-"]'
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
   */
  constructor(root: string, projectId?: string) { this.root = root; this.projectId = projectId }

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
    if (!dock || !entry || dock.platform !== platform || dock.rect.id !== payload.id
      || dock.view !== entry.win || dock.controller.signal.aborted || dock.hidden || entry.win.isDestroyed()
      || entry.selected || entry.filled || !entry.win.isVisible()) return changed()
    const wc = entry.win.webContents
    const url = wc.getURL()
    const wait = feedback('waiting', '')
    if (!allowedPage(platform, url)) return changed()
    if (wc.isLoadingMainFrame() || this.busy.has(platform)) return wait
    const home = resumeFromHome(platform, url, entry)
    if (!home && !eligibleEditor(platform, url)) return wait
    try {
      const code = '(' + readyAfterLogin.toString() + ')(' + JSON.stringify(home) + ')'
      const ready: unknown = await wc.executeJavaScriptInIsolatedWorld(1005, [{ code }])
      if (dock !== this.dock || dock.controller.signal.aborted || dock.hidden || entry.win.isDestroyed()
        || entry.selected || entry.filled || !entry.win.isVisible()) return changed()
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
    const webPreferences = { session: profile, sandbox: true, contextIsolation: true,
      nodeIntegration: false, nodeIntegrationInSubFrames: false, webviewTag: false, webSecurity: true }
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
    if (payload && typeof payload === 'object' && (payload as { op?: unknown }).op === 'dock-login') {
      return this.loginProgress(payload as { platform?: unknown; id?: unknown })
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
    catch (error) { return feedback('error', error instanceof Error ? error.message : '请检查交接内容。') }
    const { platform, op } = req
    const checked=op==='compose'&&(platform==='red'||platform==='douyin')
    const binding=checked?preparation(payload):undefined
    const sameAccount=()=>{
      if(!checked)return true
      if(!binding||!(platform==='red'||platform==='douyin'))return false
      try{return this.account(platform).current===binding.account}catch{return false}
    }
    if(!sameAccount())return changed()
    const started = this.epoch
    if (this.busy.has(platform)) return manual('正在准备该平台，请等待本次结果。')
    const embedded = (platform === 'red' || platform === 'douyin') && (op === 'dashboard' || op === 'compose' || op === 'focus')
    const rect = dockRect((payload as { dock?: unknown }).dock)
    if (embedded) {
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
      const form = platform + '/compose'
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
      if(old&&checked&&old.binding!==binding?.digest){
        return feedback('stale','官网仍有另一份稿件。请先查看填稿页，保留或关闭旧稿后再交接。')
      }
      if (old && old.fingerprint !== JSON.stringify(req)) {
        this.present(old)
        return manual('还有另一份稿件在官网打开。请先检查并关闭旧窗口，再交接这一版。')
      }
      const limit = 20000
      const lease = ticket ? { id: randomUUID(), deadline: Date.now() + limit } : undefined
      const openPage = async () => {
        let copies: Attachment[] = []
        if (req.op === 'compose' && (binding || !old?.selected)) {
          try { copies = await assets(req, this.root) }
          catch (reason) { if(binding)return changed();return feedback('error', reason instanceof Error && !('code' in reason) ? reason.message : '无法读取导出副本。') }
        }
        if (!active()) return manual('已中止交接。')
        if(binding&&req.op==='compose'&&(!sameAccount()||!samePreparation(req,binding,copies)))return changed()
        const entry = old ?? this.create(owner, req, key)
        if(binding)entry.binding=binding.digest
        this.present(entry)
        // Interrupted loads retry only on the next explicit request.
        if (entry.loading || (req.op === 'compose' && resumeFromHome(platform, entry.win.webContents.getURL(), entry))) {
          entry.loading = true
          await entry.win.loadURL(destination(req))
          if (!active()) return manual('已中止交接。')
          entry.loading = false
          if (embedded) this.resume()
        }
        if(req.op==='compose'){
          if(!sameAccount())return changed()
          return fill(entry,req,copies,()=>active()&&sameAccount(),lease)
        }
        if (op === 'station-guide') return feedback('opened', '已打开小站官方指引。请按需自行安装和授权。')
        return feedback('opened', '已打开官方后台，登录和账号状态以官网为准。')
      }
      if (!ticket || !lease) return await openPage()
      const { controller } = ticket
      const cancelled = Promise.withResolvers<Feedback>()
      const stop = () => {
        const entry = this.windows.get(key)
        cancelled.resolve(manual(controller.signal.reason === 'timeout'
          ? '官网响应超时，已停止交接。请核对页面后重试，避免重复上传。'
          : '已离开官网，已停止交接。请在重试前核对网页内容。'))
        if (!entry || entry.win.isDestroyed()) return
        if (entry.loading) entry.win.webContents.stop()
        else if (req.op === 'compose') {
          const code = 'globalThis.revokedHandoff = ' + JSON.stringify(lease.id)
          void entry.win.webContents.executeJavaScriptInIsolatedWorld(1005, [{ code }]).catch(() => undefined)
        }
      }
      controller.signal.addEventListener('abort', stop)
      const timeout = setTimeout(() => { controller.abort('timeout') }, limit)
      try { return await Promise.race([openPage(), cancelled.promise]) }
      finally {
        clearTimeout(timeout)
        controller.signal.removeEventListener('abort', stop)
      }
    } catch { return manual('未能确认官网状态。请核对网络和页面，不会自动重试。') }
    finally { this.busy.delete(platform) }
  }
}
