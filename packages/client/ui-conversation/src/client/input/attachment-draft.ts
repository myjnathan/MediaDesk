import type { SessionBinding } from '@deepseek-ai/dsh-api-session-controller/client'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import { randomUUID } from '@deepseek-ai/dsh-util-crypto'
import type { LocalAttachmentStatus as Status } from '../contract/slots.ts'
import type { DraftAttachmentId, InputNotice } from '../contract/input.ts'
import type { ConversationController } from '../service.ts'
import { attachmentBytes } from './attachment-bytes.ts'
import type { SessionInputShell } from './facade.ts'

type Drafts = Pick<ConversationController, 'createDrafts' | 'resolveDraftAttachments' | 'releaseDraftAttachment'>
interface Entry {
  key: string
  id?: DraftAttachmentId
  saved: boolean
  writing?: boolean
}

function bridge() {
  return typeof window !== 'undefined' && 'mediaDeskProjects' in window && typeof window.mediaDeskProjects === 'function'
    ? window.mediaDeskProjects : undefined
}

export function localAttachments(): boolean {
  return bridge() !== undefined
}

function flush(): void {
  // Electron otherwise batches localStorage updates across a quick restart.
  try { void Promise.resolve(bridge()?.({ op: 'flush' })).catch(() => {}) }
  catch { /* Browser storage still has its own regular flush. */ }
}

/**
 * The synchronous, session-specific index is the sole authority for what to restore.
 * Each file gets a private immutable key. Removing a key takes effect before any
 * asynchronous byte cleanup, even when a previous add has not finished reading.
 */
export class AttachmentDraft {
  readonly state = createSnapshotStore<Status>('empty')
  restored = false
  notice: InputNotice | null = null
  private readonly index: string
  private entries: Entry[] = []
  private readonly deleting = new Map<string, 'pending' | 'running' | 'failed'>()
  private invalid = false
  private indexFailed = false
  private loading = false
  private closed = false

  constructor(
    private readonly binding: SessionBinding,
    private readonly shell: SessionInputShell,
    private readonly drafts: () => Drafts,
    private readonly ready: Promise<void>,
  ) {
    this.index = `alca.attachments.1.${binding.sessionId}`
  }

  start(): () => void {
    const stopInput = this.shell.state.subscribe(() => this.changed())
    const removed = (): void => {
      if (!this.binding.session.getSnapshot().removed || this.closed) return
      this.closed = true
      this.invalid = false
      this.replace([])
    }
    const stopSession = this.binding.session.subscribe(removed)
    removed()
    if (!this.closed) this.load()
    return () => {
      removed()
      this.closed = true
      stopInput()
      stopSession()
    }
  }

  get cleanupFailed(): boolean {
    return [...this.deleting.values()].includes('failed') && this.entries.every(entry => entry.saved) && !this.indexFailed
  }

  get blocked(): boolean {
    return this.invalid || this.loading || this.entries.some(entry => !entry.id)
  }

  retry(): void {
    if (this.closed || this.loading) return
    if (this.invalid) this.load()
    else if (this.blocked) void this.restore()
    if (!this.invalid) this.save()
  }

  /** Explicitly abandon only missing copies. Never discard a live attachment or text. */
  forgetMissing(): void {
    if (this.closed || this.loading) return
    this.invalid = false
    this.replace(this.entries.filter(entry => entry.id !== undefined))
  }

  private load(): void {
    try {
      const raw = localStorage.getItem(this.index)
      const keys: unknown = raw === null ? [] : JSON.parse(raw)
      if (!Array.isArray(keys) || keys.some(key => typeof key !== 'string' || !/^[a-f\d-]{36}$/iu.test(key))
        || new Set(keys).size !== keys.length) throw new Error('无效的本机附件索引')
      this.invalid = false
      this.entries.unshift(...keys.map((key: string) => ({ key, saved: true })))
      if (keys.length) void this.restore()
    } catch {
      this.invalid = true
      this.report()
    }
  }

  private async restore(): Promise<void> {
    this.loading = true
    this.report()
    const { sessionId } = this.binding
    const pending = this.entries.filter(entry => !entry.id)
    const files = await Promise.allSettled(pending.map(entry => attachmentBytes.read(sessionId, entry.key)))
    await this.ready
    if (this.closed) return
    // This shell is owned by the original binding, never whichever session is now foreground.
    for (const [index, file] of files.entries()) {
      const entry = pending[index]
      if (!entry || file.status === 'rejected') continue
      try {
        const ordinary = this.binding.session.getSnapshot().subagent === null
        const [draft] = this.drafts().createDrafts(sessionId, [file.value], ordinary)
        if (draft) entry.id = draft.id
      } catch { /* A bad file does not block other copies. */ }
    }
    const ids = this.entries.flatMap(entry => entry.id ? [entry.id] : [])
    if (!this.shell.restoreAttachments(ids)) {
      for (const entry of pending) {
        if (entry.id) this.drafts().releaseDraftAttachment(entry.id)
        delete entry.id
      }
    }
    this.loading = false
    this.restored = pending.length === this.entries.length && pending.every(entry => entry.id !== undefined)
    this.report()
  }

  private changed(): void {
    if (this.closed) return
    const ids = this.shell.snapshot.attachmentIds
    const entries = this.entries.filter(entry => !entry.id || ids.includes(entry.id))
    for (const id of ids) {
      if (!entries.some(entry => entry.id === id)) entries.push({ key: randomUUID(), id, saved: false })
    }
    if (entries.length === this.entries.length && entries.every((entry, i) => this.entries[i] === entry)) return
    this.restored = false
    this.replace(entries)
  }

  private replace(entries: Entry[]): void {
    for (const old of this.entries) {
      if (!entries.includes(old)) this.deleting.set(old.key, 'pending')
    }
    this.entries = entries
    this.save()
  }

  private save(): void {
    const { sessionId } = this.binding
    if (!this.invalid) {
      try {
        if (this.entries.length) localStorage.setItem(this.index, JSON.stringify(this.entries.map(entry => entry.key)))
        else localStorage.removeItem(this.index)
        this.indexFailed = false
        flush()
      } catch {
        this.indexFailed = true
      }
    }
    for (const [key, state] of this.deleting) {
      if (state === 'running') continue
      this.deleting.set(key, 'running')
      void attachmentBytes.remove(sessionId, key).then(() => {
        this.deleting.delete(key)
        this.report()
      }, () => {
        this.deleting.set(key, 'failed')
        this.report()
      })
    }
    for (const entry of this.entries) {
      if (!entry.id || entry.saved || entry.writing) continue
      const [draft] = this.drafts().resolveDraftAttachments([entry.id])
      if (!draft) continue
      entry.writing = true
      void attachmentBytes.save(sessionId, entry.key, draft.file, () => this.entries.includes(entry))
        .then(() => { entry.saved = true }, () => { entry.saved = false })
        .finally(() => {
          entry.writing = false
          this.report()
        })
    }
    this.report()
  }

  private status(): Status {
    if (this.loading) return 'loading'
    if (this.blocked) return 'missing'
    if (this.indexFailed || [...this.deleting.values()].includes('failed')
      || this.entries.some(entry => !entry.saved && !entry.writing)) return 'unsaved'
    if (this.entries.some(entry => entry.writing)) return 'saving'
    return this.entries.length ? 'saved' : 'empty'
  }

  private report(): void {
    if (this.closed) return
    const status = this.status()
    if (this.state.getSnapshot() === status) return
    if (status === 'unsaved') this.shell.notify('error', '本机附件保存或清理失败。请检查磁盘空间并重试。')
    if (status === 'missing') this.shell.notify('error', '部分本机附件无法恢复。请重试或移除缺失的附件。')
    // The inline recovery controls replace this fallback toast in the assembled composer.
    if (status === 'missing' || status === 'unsaved') this.notice = this.shell.notices.getSnapshot()
    this.state.set(status)
  }
}
