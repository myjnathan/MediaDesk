/** One preview-only Host channel. No arbitrary IPC topic, path, project or window comes from model arguments. */
import { EventEmitter } from 'node:events'
import type { WebContents } from 'electron'
import type { DesktopHostChannel, DesktopHostChild } from './host-process.ts'
import { DESKTOP_IPC, SCHEME } from './ipc.ts'

export type FirstDraft = { title: string; body: string; channel: string; tags: string }
type Project = { name: string; draft?: FirstDraft }
type Pending = {
  project?: Project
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

function newProject(args: unknown): Project | undefined {
  if (!record(args) || args.area !== 'projects' || args.action !== 'create'
    || Object.keys(args).some(key => !['area', 'action', 'projectName', 'channel', 'title', 'body', 'tags'].includes(key))) return
  const { projectName, title, body, channel, tags = '' } = args
  if (typeof projectName !== 'string' || !projectName.trim() || projectName.length > 32) return
  const name = projectName.trim()
  if (title === undefined && body === undefined && channel === undefined && tags === '') return { name }
  if (typeof title !== 'string' || !title.trim() || title.length > 120 || /[\r\n\0]/.test(title)
    || typeof body !== 'string' || !body.trim() || body.length > 32000 || body.includes('\0')
    || typeof channel !== 'string' || !channel.trim() || channel.length > 32
    || typeof tags !== 'string' || tags.length > 240 || tags.includes('\0')) return
  return { name, draft: { title, body, channel, tags } }
}

function validArgs(args: unknown) {
  if (record(args) && args.area === 'projects') return !!newProject(args)
  if (!record(args) || !Object.entries(args).every(([key, value]) =>
    key === 'cards' ? args.images === undefined && (args.area === 'creation' || args.area === 'works')
      && (args.action === 'create' || args.action === 'update') && Array.isArray(value) && value.length > 0 && value.length <= 12
      && value.every(card => typeof card === 'string' && /^[^\r\n]{1,24}\n[^\r\n]{1,120}$/u.test(card))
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
      const { requestId, sessionId, expiresAt, args } = message.request
      if (typeof requestId !== 'string' || !/^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i.test(requestId)) return true
      const now = Date.now()
      for (const [id, end] of this.recent) if (now >= end) this.recent.delete(id)
      if (this.pending.has(requestId) || this.recent.has(requestId)) return true
      const owner = this.current()
      if (typeof sessionId !== 'string' || !sessionId.trim() || sessionId.length > 256 || sessionId !== sessionId.trim()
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
        child, owner, expiresAt,
        live: () => live() && owned(owner) && owner.mainFrame === frame && this.current() === owner,
        dispose: () => {
          clearTimeout(timer)
          owner.off('did-start-navigation', navigation)
          owner.off('destroyed', cancel)
          owner.off('render-process-gone', cancel)
        },
      })
      try { owner.send(DESKTOP_IPC.studioRequest, { requestId, sessionId, args, expiresAt }) }
      catch { cancel() }
      return true
    }
  }

  /** Main checks sender frame and origin before handing replies here. */
  reply(owner: WebContents, id: unknown, result: unknown, create?: (project: Project) => Promise<unknown>): void {
    if (typeof id !== 'string') return
    const item = this.pending.get(id)
    if (!item || item.owner !== owner) return
    if (!item.live() || Date.now() >= item.expiresAt) { this.cancel(id); return }
    this.pending.delete(id)
    item.dispose()
    if (!record(result) || typeof result.ok !== 'boolean' || typeof result.message !== 'string'
      || (result.code !== undefined && typeof result.code !== 'string') || !limited(result, 1024 * 1024)) {
      send(item.child, id, failure('工作室回执无效或过大。请先核对最新状态。'))
    } else {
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
    send(item.child, id, failure('工作室请求已中断，请先核对最新状态。'))
  }
}
