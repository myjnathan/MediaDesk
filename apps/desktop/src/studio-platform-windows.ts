/** Per-platform official website windows. They never receive the product preload. */
import { lstat, open } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { join } from 'node:path'
import { constants } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'
import { BrowserWindow, session, shell, type Session } from 'electron'
import { queryStation, type StationResult } from './studio-platform-cli.ts'
import { mediaPath } from './studio-media.ts'
import { allowedPage, destination, eligibleEditor, fillScript, parseHandoff, sites,
  type Attachment, type Draft, type Handoff, type Platform, type Progress, type Step } from './studio-platforms.ts'

type Entry = { win: BrowserWindow; fingerprint: string; selected: boolean; filled: boolean }
type Feedback = { kind: 'error' | 'manual' | 'handover' | 'opened' | 'cleared'; message: string }
const feedback = (kind: Feedback['kind'], message: string): Feedback => ({ kind, message })
const manual = (message: string) => feedback('manual', message)
function unavailable(platform?: Platform) {
  const step = platform === 'wechat' ? '请登录公众号，打开新建图文页。'
    : platform === 'youtube' ? '请登录 YouTube 工作室，选择创建、上传视频。'
      : platform === 'instagram' ? '请登录 Instagram 并新建帖子。'
        : '请在官网完成登录或切到发布页。'
  return manual(step + '请回到工作室重试同一稿件。若仍不能识别，请手动填写，最后由你发布。')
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

async function fill(entry: Entry, draft: Draft, copies: Attachment[], active: () => boolean): Promise<Feedback> {
  const { win } = entry
  const expected = copies.map(item => createHash('sha256').update(item.bytes,'base64').digest('hex'))
  const run = async (step: Step): Promise<Progress> => {
    if (!active() || win.isDestroyed() || !win.isVisible() || !eligibleEditor(draft.platform, win.webContents.getURL())) return 'unavailable'
    const visual = step === 'verify' && ['red','douyin'].includes(draft.platform) && copies.every(f => f.mime === 'image/png')
    const code = fillScript(draft, step, step === 'select' || visual ? copies : [], step === 'verify' || step === 'write' ? expected : [])
    const result: unknown = await win.webContents.executeJavaScriptInIsolatedWorld(1005, [{ code }])
    if (typeof result === 'string' && ['wait', 'occupied', 'ready', 'selected', 'written', 'matched', 'preview'].includes(result)) return result as Progress
    return 'unavailable'
  }
  if (entry.filled) return manual('这份稿件已交接过。请在当前官网窗口核对，不重复写入。')
  if (entry.selected) return manual('上次已尝试选择素材，上传结果不明。请在官网确认或手动补齐，不再自动填写。')
  const conflict = () => manual('发现已有内容或素材，已停止。请在官网核对，避免覆盖或重复上传。')
  const waitFor = async (step: Step) => {
    for (let i = 0; i < 24; i++) {
      const state = await run(step)
      if (state !== 'wait') return state
      await delay(250)
    }
    return 'wait'
  }
  if (copies.length) {
    const check = await waitFor('check')
    if (check === 'occupied') return conflict()
    if (check !== 'ready') return unavailable(draft.platform)
    // A navigation error after dispatch is ambiguous. Never repeat an attachment automatically.
    entry.selected = true
    if (await run('select') !== 'selected') return manual('无法确认素材是否已进入页面。请检查官网，避免重复上传。')
  }
  const result = await waitFor(draft.platform === 'x' ? 'verify' : 'write')
  if (result === 'occupied') return conflict()
  if (result === 'unavailable') return entry.selected ? manual('未能核对全部附件。请在官网检查数量和顺序，不要重复上传。') : unavailable(draft.platform)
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
    : '尚未核对网页文字。请检查登录状态，必要时手动粘贴。')
}

/** One dashboard and at most one outstanding compose window per platform. */
export class StudioPlatforms {
  private readonly profiles = new Map<Platform, Session>()
  private readonly windows = new Map<string, Entry>()
  private readonly busy = new Set<Platform>()
  private readonly root: string

  private readonly projectId: string | undefined
  private epoch = 0
  private readonly stationReads = new Set<AbortController>()

  /** Hide this project's account windows and invalidate in-flight attempts before switching projects. */
  suspend() {
    this.epoch++
    for (const controller of this.stationReads) controller.abort()
    for (const { win } of this.windows.values()) {
      if (!win.isDestroyed()) win.hide()
    }
  }

  /** @param root - Profile-specific export location.
   * @param projectId - Default profile uses the existing named partition.
   */
  constructor(root: string, projectId?: string) { this.root = root; this.projectId = projectId }

  private profile(platform: Platform) {
    const known = this.profiles.get(platform)
    if (known) return known
    const partition = 'mediadesk-creator-' + platform
    const profile = this.projectId && this.projectId !== 'default'
      ? session.fromPath(join(this.root, '..', '..', 'Partitions', partition))
      : session.fromPartition('persist:' + partition)
    isolate(platform, profile)
    this.profiles.set(platform, profile)
    return profile
  }

  private create(owner: BrowserWindow, req: Handoff, key: string): Entry {
    const platform = req.platform
    const origin = new URL(sites[platform].home).host
    const label = 'MediaDesk · ' + sites[platform].name + ' · ' + origin
    const win = new BrowserWindow({
      parent: owner, width: 1160, height: 810, minWidth: 700, minHeight: 550, title: label,
      webPreferences: { session: this.profile(platform), sandbox: true, contextIsolation: true,
        nodeIntegration: false, nodeIntegrationInSubFrames: false, webviewTag: false, webSecurity: true },
    })
    const wc = win.webContents
    const entry: Entry = { win, fingerprint: JSON.stringify(req), selected: false, filled: false }
    this.windows.set(key, entry)
    wc.setWindowOpenHandler(() => ({ action: 'deny' }))
    wc.on('will-attach-webview', (e) => { e.preventDefault() })
    wc.on('will-frame-navigate', (e) => { if (e.isMainFrame && !allowedPage(platform, e.url)) e.preventDefault() })
    wc.on('will-redirect', (e, url, _inPlace, main) => { if (main && !allowedPage(platform, url)) e.preventDefault() })
    wc.on('login', (e, _info, _auth, callback) => { e.preventDefault(); callback() })
    win.on('page-title-updated', (event) => { event.preventDefault() })
    const cleanup = () => { if (!win.isDestroyed()) win.destroy() }
    owner.once('closed', cleanup)
    win.once('closed', () => { owner.off('closed', cleanup); this.windows.delete(key) })
    return entry
  }

  /** @param owner - Verified primary product window. @param payload - Untrusted renderer payload.
   * @returns A bounded progress report. Never reports successful publication.
   */
  async handle(owner: BrowserWindow, payload: unknown): Promise<Feedback | StationResult> {
    let req: Handoff
    try { req = parseHandoff(payload) }
    catch (error) { return feedback('error', error instanceof Error ? error.message : '请检查交接内容。') }
    const { platform, op } = req
    const started = this.epoch
    const active = () => started === this.epoch && !owner.isDestroyed()
    if (this.busy.has(platform)) return manual('正在准备该平台，请等待本次结果。')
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
        const profile = this.profile(platform)
        await profile.clearStorageData()
        await profile.clearCache()
        return feedback('cleared', '已清除本机该平台的独立登录数据。')
      }
      if (op === 'focus') {
        const existing = this.windows.get(form)
        if (!existing) return manual('当前没有待确认的发布页。')
        existing.win.show()
        return feedback('opened', '请在官网检查目标账号与稿件。')
      }
      let key = dashboard
      if (op === 'compose') key = form
      if (op === 'station-guide') key = guide
      const old = this.windows.get(key)
      if (old && old.fingerprint !== JSON.stringify(req)) {
        old.win.show()
        return manual('还有另一份稿件在官网打开。请先检查并关闭旧窗口，再交接这一版。')
      }
      let copies: Attachment[] = []
      if (req.op === 'compose' && !old?.selected) {
        try { copies = await assets(req, this.root) }
        catch (reason) { return feedback('error', reason instanceof Error && !('code' in reason) ? reason.message : '无法读取导出副本。') }
      }
      if (!active()) return unavailable()
      const entry = old ?? this.create(owner, req, key)
      entry.win.show()
      if (!old) await entry.win.loadURL(destination(req))
      if (!active()) return manual('已切换项目，本次交接已中止。')
      if (req.op === 'compose') return await fill(entry, req, copies, active)
      if (op === 'station-guide') return feedback('opened', '已打开小站官方指引。请按需自行安装和授权。')
      return feedback('opened', '已打开独立后台，登录和账号状态以官网为准。')
    } catch { return manual('未能确认官网状态。请核对网络和页面，不会自动重试。') }
    finally { this.busy.delete(platform) }
  }
}
