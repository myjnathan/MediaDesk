/** One preview-only Host channel. No arbitrary IPC topic, path, project or window comes from model arguments. */
import { EventEmitter } from 'node:events'
import type { WebContents } from 'electron'
import type { DesktopHostChannel, DesktopHostChild } from './host-process.ts'
import type { SeedReceipt } from './studio-seed-recovery.ts'
import { processMedia } from './studio-media.ts'
import { DESKTOP_IPC, SCHEME } from './ipc.ts'

export type FirstDraft = { title: string; body: string; channel: string; tags: string; cards?: string[] }
type Project = { name: string; draft?: FirstDraft }
type Pending = {
  project?: Project
  reviewShown?: boolean
  reel?: true
  mediaId?: string
  owner: WebContents
  child: DesktopHostChild
  expiresAt: number
  live(): boolean
  dispose(): void
}

const fields = new Set(['area', 'action', 'id', 'revision', 'title', 'body', 'tags', 'channel', 'at', 'done', 'workId'])
const failure = (message: string) => ({ ok: false, code: 'studio_unavailable', message })

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function limited(value: unknown, bytes: number) {
  try { return Buffer.byteLength(JSON.stringify(value)) <= bytes }
  catch { return false }
}

function validCards(value: unknown): value is string[] {
  return Array.isArray(value) && value.length > 0 && value.length <= 12 && value.every(card =>
    typeof card === 'string' && /^[^\r\n\0]{1,24}\n[^\r\n\0]{1,120}$/u.test(card) && card.split('\n').every(line => line.trim()))
}

/** Created only after approval. Owns the ordered image receipts until the destination mounts. */
export class ProjectSeed {
  readonly draft: FirstDraft
  private readonly files: string[] = []
  private pending?: Promise<{ ok: true; file: string } | { ok: false; error: string }> | undefined

  private readonly receipt: SeedReceipt | undefined

  constructor(draft: FirstDraft, receipt?: SeedReceipt) {
    this.draft = draft
    this.receipt = receipt
  }

  /** @param receipt - Private record from the destination profile. @returns Previously accepted copy, never a project creation request. */
  static resume(receipt: SeedReceipt) {
    const raw = receipt.read()
    if (raw === undefined) return
    if (record(raw) && Object.keys(raw).every(k => ['title','channel','body','tags','cards'].includes(k))) {
      const draft = newProject({ ...raw, area:'projects', action:'create', projectName:'首稿' })?.draft
      if (draft && !receipt.previous(draft.cards?.length ?? 0)) return new ProjectSeed(draft, receipt)
    }
    throw Error('首稿内容无效，请保留原项目。')
  }

  /** Store one card in the receiving project. Concurrent renders may retry the same slot. */
  async save(folder: string, index: unknown, bytes: unknown) {
    if (typeof index !== 'number' || !Number.isInteger(index) || index < 0 || index >= (this.draft.cards?.length ?? 0)
      || index > this.files.length || !(bytes instanceof Uint8Array) || bytes.byteLength > 8 * 1024 * 1024) {
      return { ok: false, error: '请核对新项目的配图数量、大小和顺序。' }
    }
    const file = this.files[index]
    if (file) return { ok: true, file }
    if (this.pending) return this.pending
    this.pending = this.store(folder, index, bytes)
    try { return await this.pending }
    finally { this.pending = undefined }
  }

  private async store(folder: string, index: number, bytes: Uint8Array) {
    const prior = this.receipt?.previous(index)
    if (prior) {
      const copy = await processMedia({ op:'read', file:prior }, folder)
      if (copy.ok && copy.bytes && Buffer.from(bytes).equals(copy.bytes)) {
        this.files.push(prior)
        return { ok: true as const, file:prior }
      }
    }
    const result = await processMedia({ op:'image', bytes }, folder)
    if (!result.ok) return result
    if (!result.file) return { ok: false as const, error: '未生成配图。' }
    try { this.receipt?.record(this.draft, index, result.file) }
    catch { return { ok: false as const, error:'无法保存首稿进度。' } }
    this.files.push(result.file)
    return { ok: true as const, file: result.file }
  }

  private imported = false

  /** A closed view never consumes a seed. Only the receiving project's mounted view can finish it. */
  mounted(imported: boolean, media: unknown) {
    this.receipt?.finish()
    this.imported = imported && this.matches(media)
  }

  get accepted() { return this.imported }

  /** Only acknowledge the exact sequence written by this project. */
  matches(media: unknown) {
    if (!this.draft.cards && media === undefined) return true
    return Array.isArray(media) && this.files.length === (this.draft.cards?.length ?? 0)
      && media.length === this.files.length && this.files.every((file, i) => file === media[i])
  }

  /** Copies of generated names, never model-supplied paths. */
  get media() { return this.files.slice() }
}

function newProject(args: unknown): Project | undefined {
  if (!record(args) || args.area !== 'projects' || args.action !== 'create'
    || Object.keys(args).some(key => !['area', 'action', 'projectName', 'channel', 'title', 'body', 'tags', 'cards'].includes(key))) return
  const { projectName, title, body, channel, tags = '', cards } = args
  if (cards !== undefined && !validCards(cards)) return
  if (typeof projectName !== 'string' || !projectName.trim() || projectName.length > 32) return
  const name = projectName.trim()
  if (title === undefined && body === undefined && channel === undefined && tags === '' && cards === undefined) return { name }
  if (typeof title !== 'string' || !title.trim() || title.length > 120 || /[\r\n\0]/.test(title)
    || typeof body !== 'string' || !body.trim() || body.length > 32000 || body.includes('\0')
    || typeof channel !== 'string' || !channel.trim() || channel.length > 32
    || typeof tags !== 'string' || tags.length > 240 || tags.includes('\0')) return
  return { name, draft: { title, body, channel, tags, ...(cards ? { cards: cards.slice() } : {}) } }
}

const units=['零','一','二','三','四','五','六','七','八','九','十','十一','十二','十三','十四','十五']
function numberOf(word:string){
  if(word==='两')return 2
  return /^\d{1,2}$/.test(word)?Number(word):units.indexOf(word)
}
function reelRequest(text:unknown){
  if(typeof text!=='string'||text.length>80)return
  const phrase=text.replace(/[ \u3000]/g,'')
  const all=new RegExp(
    String.raw`^(?:请)?(?:帮我)?(?:把|将)?(?:这组图(?:片)?|这(?:些|组)配图|当前图文|当前图片|右侧图文|这套图文)`+
    String.raw`(?:做成|生成|转成|剪成)(?:一条|一个)?(?:竖屏)?(?:短片|视频)(?:[，,]?每[张页](?:停留|展示)?([0-9零一二两三四五六七八九十]{1,3})秒)?[。！!]?$`,'u').exec(phrase)
  const one=/^(?:请)?(?:把)?第([0-9一二两三四五六七八九十]{1,3})[张页](?:停留|展示|时长改成|改为)([0-9一二两三四五六七八九十]{1,3})秒[。！!]?$/u.exec(phrase)
  if(all)return { page:0,seconds:all[1]?numberOf(all[1]):3 }
  if(one)return { page:numberOf(one[1]??'')||-1,seconds:numberOf(one[2]??'') }
}

function validArgs(args: unknown) {
  if (record(args) && args.area === 'media') {
    const count = Object.keys(args).length
    if (args.action === 'get') return count === 2
    if (args.action === 'motionProgress') {
      return count===9 && typeof args.id==='string' && !!args.id.trim() && args.id.length<=128
        && typeof args.revision==='string' && /^[a-f0-9-]{36}$/u.test(args.revision)
        && typeof args.job==='string' && /^[a-f0-9-]{36}$/u.test(args.job)
        && typeof args.progress==='number' && Number.isInteger(args.progress) && args.progress>=0 && args.progress<=100
        && typeof args.shot==='number' && Number.isInteger(args.shot) && args.shot>=1
        && typeof args.total==='number' && Number.isInteger(args.total) && args.total<=6 && args.shot<=args.total
        && ['running','cancelled','failed','ready'].includes(String(args.stage)) && typeof args.stage==='string'
    }
    if (args.action === 'motion') {
      const positions=(v:unknown)=>typeof v==='string' && /^[1-6](,[1-6]){0,5}$/u.test(v)
      const auto='auto' in args || 'job' in args
      if (auto && (args.auto!==true || 'sample' in args || typeof args.job!=='string' ||
          !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/u.test(args.job))) return false
      return count===6+(auto?2:0)+Number('weak' in args)+Number('bright' in args)+Number('dark' in args)+Number('sample' in args)
        && (!('weak' in args)||positions(args.weak)) && (!('dark' in args)||positions(args.dark)) && (!('bright' in args)||positions(args.bright))
        && (!('sample' in args)||(typeof args.sample==='number' && Number.isInteger(args.sample) && args.sample>=1 && args.sample<=3))
        && typeof args.title === 'string' && !!args.title.trim() && args.title.length <= 128
        && typeof args.mediaId === 'string' && /^MediaDesk-[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}\.mp4$/u.test(args.mediaId)
        && typeof args.id === 'string' && !!args.id.trim() && args.id.length <= 128
        && typeof args.revision === 'string' && /^[a-f0-9-]{36}$/u.test(args.revision)
    }
    if(args.action==='create'){
      const plan=reelRequest(args.instruction)
      return count===6 && !!plan && plan.page>=0 && plan.page<=12 && plan.seconds>=1 && plan.seconds<=15 &&
        typeof args.mediaId==='string' && /^MediaDesk-[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}\.png$/u.test(args.mediaId) &&
        typeof args.id==='string' && !!args.id.trim() && args.id.length<=128 && !args.id.includes('\0') &&
        typeof args.revision==='string' && !!args.revision.trim() && args.revision.length<=128 && !args.revision.includes('\0')
    }
    return args.action === 'update' && count === 6 && ['id', 'revision', 'mediaId', 'instruction'].every((key) => {
      const field = args[key]
      return typeof field === 'string' && field.trim() && !field.includes('\0')
    }) && limited(args, 512 * 1024)
  }
  if (record(args) && args.area === 'projects') return !!newProject(args)
  if (!record(args) || !Object.entries(args).every(([key, value]) =>
    key === 'cards' ? args.images === undefined && (args.area === 'creation' || args.area === 'works')
      && (args.action === 'create' || args.action === 'update') && validCards(value)
      : key === 'images' ? (args.area === 'creation' || args.area === 'works') &&
      (args.action === 'create' || args.action === 'update') && Array.isArray(value) && value.length > 0 && value.length <= 12 && new Set(value).size === value.length &&
      value.every(path => typeof path === 'string' && path.length <= 1024 && !/[\\:\u0000-\u001f]/u.test(path)
        && !path.split('/').some(part => !part || part.startsWith('.')) && /\.(?:jpe?g|png|webp)$/i.test(path))
        : fields.has(key) && typeof value === (key === 'done' ? 'boolean' : 'string'))) return false
  if (typeof args.area !== 'string' || !['creation', 'materials', 'works', 'tasks'].includes(args.area)
    || typeof args.action !== 'string' || !['list', 'get', 'create', 'update', 'delete', 'restore'].includes(args.action)) return false
  if (['update', 'delete', 'restore'].includes(args.action)
    && (typeof args.id !== 'string' || !args.id.trim() || typeof args.revision !== 'string' || !args.revision.trim())) return false
  return limited(args, 512 * 1024)
}

function owned(owner: WebContents | undefined): owner is WebContents {
  return !!owner && !owner.isDestroyed() && owner.getURL().startsWith(SCHEME + '://app/')
}

function send(child: DesktopHostChild, requestId: string, result: unknown) {
  if (!child.connected) return
  try { child.send({ type: 'mediadesk-studio:result', requestId, result }, () => {}) }
  catch { /* The old Host exited. Never retry through a replacement. */ }
}

/** Routes one request once to the current top-level app document. */
export class StudioChannel implements DesktopHostChannel {
  private readonly current: () => WebContents | undefined
  private readonly pending = new Map<string, Pending>()
  private readonly recent = new Map<string, number>()
  private active?: DesktopHostChild

  constructor(current: () => WebContents | undefined) {
    this.current = current
  }

  /** A replacement Host never inherits approvals, pending mutations or results. */
  attach(child: DesktopHostChild, host: { stopping(): boolean }) {
    for (const id of this.pending.keys()) this.cancel(id)
    this.active = child
    const live = () => child === this.active && child.connected && !host.stopping()
    if (child instanceof EventEmitter) {
      child.once('disconnect', () => {
        for (const [id, item] of this.pending) if (item.child === child) this.cancel(id)
      })
    }
    return (message: unknown): boolean => {
      if (!record(message)) return false
      if (message.type === 'mediadesk-studio:cancel') {
        if (typeof message.requestId === 'string' && this.pending.get(message.requestId)?.child === child) this.cancel(message.requestId)
        return true
      }
      if (message.type !== 'mediadesk-studio:request') return false
      if (!live() || !record(message.request)) return true
      const { requestId, sessionId, expiresAt, args, turn, localDraft } = message.request
      if (typeof requestId !== 'string' || !/^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i.test(requestId)) return true
      const now = Date.now()
      for (const [id, end] of this.recent) if (now >= end) this.recent.delete(id)
      if (this.pending.has(requestId) || this.recent.has(requestId)) return true
      const owner = this.current()
      if (Object.keys(message.request).some(key => !['requestId', 'sessionId', 'expiresAt', 'args', 'turn', 'localDraft'].includes(key))
        || (localDraft!==undefined && (turn===undefined||!record(localDraft)||Object.keys(localDraft).length!==2||
          typeof localDraft.editor!=='string'||!localDraft.editor.trim()||localDraft.editor.length>128||
          typeof localDraft.key!=='string'||!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/u.test(localDraft.key)||
          !record(args)||args.area!=='creation'||args.action!=='create'||'projectName' in args||
          !newProject({ ...args,area:'projects',projectName:'首稿' })?.draft?.cards))
        || (turn !== undefined && (typeof turn !== 'number' || !Number.isSafeInteger(turn) || turn < 0))
        || typeof sessionId !== 'string' || !sessionId.trim() || sessionId.length > 256 || sessionId !== sessionId.trim()
        || /^(pending|new)(:|$)/i.test(sessionId) || !validArgs(args)
        || typeof expiresAt !== 'number' || !Number.isSafeInteger(expiresAt) || expiresAt <= now || expiresAt > now + 120_000
        || this.pending.size >= 8 || this.recent.size >= 4096 || !owned(owner)) {
        send(child, requestId, failure('工作室无法接收此请求，请核对会话、内容和时间。'))
        return true
      }
      this.recent.set(requestId, expiresAt)
      const cancel = () => { this.cancel(requestId) }
      const navigation = (event: Electron.WebContentsDidStartNavigationEventParams) => {
        if (event.isMainFrame && !event.isSameDocument) cancel()
      }
      const timer = setTimeout(cancel, expiresAt - now)
      const frame = owner.mainFrame
      owner.on('did-start-navigation', navigation)
      owner.once('destroyed', cancel)
      owner.once('render-process-gone', cancel)
      const project = newProject(args)
      this.pending.set(requestId, {
        ...(project ? { project } : {}),
        ...(record(args)&&args.area==='media'&&args.action==='create'?{ reel:true as const }:{}),
        ...(record(args) && args.area === 'media' && args.action === 'update' && typeof args.mediaId === 'string'
          ? { mediaId: args.mediaId } : {}),
        child, owner, expiresAt,
        live: () => live() && owned(owner) && owner.mainFrame === frame && this.current() === owner,
        dispose: () => {
          clearTimeout(timer)
          owner.off('did-start-navigation', navigation)
          owner.off('destroyed', cancel)
          owner.off('render-process-gone', cancel)
        },
      })
      const request = { requestId, sessionId, args, expiresAt, ...(localDraft?{ localDraft }:{}), ...(turn === undefined ? {} : { turn }) }
      try { owner.send(DESKTOP_IPC.studioRequest, request) }
      catch { cancel() }
      return true
    }
  }

  /** Main checks sender frame and origin before handing replies here. */
  reply(owner: WebContents, id: unknown, result: unknown, create?: (project: Project) => Promise<unknown>): void | Promise<unknown> {
    if (typeof id !== 'string') return
    const item = this.pending.get(id)
    if (!item || item.owner !== owner) return
    if (!item.live() || Date.now() >= item.expiresAt) { this.cancel(id); return }
    // Rendering a review completes the conversation turn, never the author decision.
    // Keep the immutable proposal, original expiry, owner and navigation guards until the click.
    if (record(result) && result.code === 'project_review_ready') {
      const draft = item.project?.draft
      if (!item.reviewShown && result.ok === false && draft?.cards) {
        item.reviewShown = true
        send(item.child, id, { ok:true, message:'待作者在右侧核对，尚未创建项目。',
          data:{ status:'awaiting_author', cardCount:draft.cards.length, expiresAt:item.expiresAt } })
      }
      return
    }
    this.pending.delete(id)
    item.dispose()
    if (item.reviewShown) {
      if (!record(result) || result.ok !== true || typeof result.message !== 'string' || result.code !== undefined
        || !limited(result, 1024 * 1024) || !item.project || !create) return
      return create(item.project).catch(() => failure('请核对项目列表，勿重复创建。'))
    }
    if (!record(result) || typeof result.ok !== 'boolean' || typeof result.message !== 'string'
      || (result.code !== undefined && typeof result.code !== 'string') || !limited(result, 1024 * 1024)) {
      send(item.child, id, failure('工作室回执无效或过大。请先核对最新状态。'))
    } else {
      if(item.reel&&result.ok){
        send(item.child,id,record(result.data)&&result.data.status==='applying'
          ?{ ok:true,message:'短片正在准备，请回读预览。',data:{ status:'applying' } }
          :failure('预览回执无效，请核对当前图组。'))
        return
      }
      if (item.mediaId !== undefined && result.ok) {
        const { data } = result
        if (record(data) && data.status === 'applying' && data.mediaId === item.mediaId) {
          // A renderer may acknowledge dispatch before the encoder finishes. Only the next read can confirm the change.
          send(item.child, id, { ok: true, message: '已开始处理，须重新读取当前稿核对结果。',
            data: { status: 'applying', mediaId: item.mediaId } })
          return
        }
        if (!record(data) || data.status !== 'preview' || (data.mediaId !== undefined && data.mediaId !== item.mediaId)) {
          send(item.child, id, failure('素材回执与请求不符，请核对右侧当前稿。'))
          return
        }
      }
      if (item.project && result.ok) {
        // Only the exact, reviewed payload from the Host may seed a brand-new profile.
        if (!create) { send(item.child, id, failure('项目接口尚未就绪。')); return }
        void create(item.project).then((value) => { send(item.child, id, value) },
          () => { send(item.child, id, failure('请核对项目列表，勿重复创建。')) })
        return
      }
      const { ok, code, message, data } = result
      send(item.child, id, { ok, code, message, data })
    }
  }

  private cancel(id: string): void {
    const item = this.pending.get(id)
    if (!item) return
    this.pending.delete(id)
    item.dispose()
    try { if (owned(item.owner)) item.owner.send(DESKTOP_IPC.studioCancel, id) }
    catch { /* A destroyed renderer cannot act on this request. */ }
    if (!item.reviewShown) send(item.child, id, failure('工作室请求已中断，请先核对最新状态。'))
  }
}
