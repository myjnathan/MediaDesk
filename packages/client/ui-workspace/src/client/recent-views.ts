/** Recently viewed Sessions that keep their history stream after leaving the main view. */
import type {
  ISessions, SessionListState, SessionReference,
} from '@deepseek-ai/dsh-api-session-controller/client'
import type { IWorkspaces, WorkspaceSnapshot } from '@deepseek-ai/dsh-api-workspace-controller/client'
import type { SessionStatusSnapshot } from '@deepseek-ai/dsh-client-ui-session-status/client'
import type { ObservableSnapshot } from '@deepseek-ai/dsh-client-store'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import { orderByRecency, visibleSessionIds } from './tree.ts'

/**
 * Attention-ordered retention of non-blank Sessions outside the main view.
 *
 * The candidate order starts with at most one visible alternate history in Studio, then follows the order
 * in which Sessions left the main view. {@link RecentSessionViews.sync} derives which Sessions to hold from this order and the Session,
 * Workspace, and status snapshots, then retains the missing ones before releasing the rest. Each held Session has
 * one `recentViews` reference. With recent views enabled, Studio keeps a running conversation
 * and one ordinary alternate assembled while its editor is open.
 *
 * A Session that is running, awaits the user, or has an unread completion is neither counted nor evicted; beyond
 * the limit, the least recently left unpinned Session is evicted first, then the least recently left pinned one.
 * An evicted, removed, archived, or blank Session also leaves the order, so it returns only when the main view
 * leaves it again.
 */
export class RecentSessionViews {
  /** Candidates in most-recent-first order. */
  private order: SessionId[] = []
  private current: SessionId | undefined
  private readonly held = new Map<SessionId, { reference: SessionReference; conversation: boolean }>()
  private alternate: SessionId | undefined
  private waiting: (() => void) | undefined
  private idle: number | undefined
  private navigation = 0
  private syncing = false
  /** Incremented by every sync request, so a running pass repeats while requests arrive during it. */
  private requests = 0

  /**
   * @param sessions - Session Controller that owns the references.
   * @param workspaces - Workspace Controller whose archived Sessions leave the list and whose pins order eviction.
   * @param status - unified Session UI status deciding which Sessions need attention.
   * @param limit - Host-synced count of Sessions needing no attention kept besides the main-view Session;
   * absent until a value arrives.
   * @param studio - Enable bounded Conversation reuse in Alca.
   * @param prepare - Materialize the alternate's session sources without mounting its editor.
   */
  constructor(
    private readonly sessions: Pick<ISessions, 'list' | 'retain' | 'subagentAddress'>,
    private readonly workspaces: Pick<IWorkspaces, 'list'>,
    private readonly status: ObservableSnapshot<SessionStatusSnapshot>,
    private readonly limit: ObservableSnapshot<number | undefined>,
    private readonly studio = false,
    private readonly prepare?: (reference: SessionReference) => void,
  ) {}

  /**
   * Record the Session the main view shows now and sync; call after retaining its main-view reference and before
   * releasing the previous one, so the previous Session is retained here first.
   * @param sessionId - Session the main view shows, or undefined when it shows none.
   */
  show(sessionId: SessionId | undefined): void {
    const previous = this.current
    if (previous !== sessionId) this.cancelStartup()
    if (previous !== undefined && previous !== sessionId) {
      if (this.studio && !needsAttention(previous, this.sessions.list.getSnapshot().byId, this.status.getSnapshot())) {
        this.alternate = previous
      }
      this.order = [previous, ...this.order.filter(id => id !== previous)]
    }
    if (sessionId !== undefined) this.order = this.order.filter(id => id !== sessionId)
    this.current = sessionId
    this.sync()
  }

  private cancelStartup(): void {
    this.navigation++
    this.waiting = undefined
    if (this.idle !== undefined) window.cancelIdleCallback(this.idle)
    this.idle = undefined
  }

  /**
   * Start one alternate history beside the restored Session, never ahead of it.
   * @param mainReady - Wait for the foreground history before spending idle time on assembly.
   */
  prepareNext(mainReady?: Promise<unknown>): void {
    if (!this.current || this.order.length) return
    const navigation = this.navigation
    const limit = this.limit.getSnapshot()
    if (this.studio && limit === undefined) this.waiting = () => { this.prepareNext(mainReady) }
    if (!limit) return
    const list = this.sessions.list.getSnapshot()
    const workspace = this.workspaces.list.getSnapshot()
    if (list.phase !== 'ready' || workspace.phase !== 'ready') return
    const visible = visibleSessionIds(list, workspace.archivedSessionIds, 'default')
    const next = orderByRecency(visible, list.byId).find(id => id !== this.current && !list.byId[id]?.blank)
    if (!next) return
    this.order.push(next)
    this.sync()
    const reference = this.held.get(next)?.reference
    if (!reference) return
    const stillCurrent = () => this.navigation === navigation && this.held.get(next)?.reference === reference
      && !!this.limit.getSnapshot()
    if (this.studio && typeof window !== 'undefined' && typeof window.requestIdleCallback === 'function') {
      void Promise.all([mainReady, reference.ready]).then(() => {
        if (!stillCurrent()) return
        this.idle = window.requestIdleCallback(() => {
          this.idle = undefined
          if (!stillCurrent()) return
          this.alternate = next
          this.sync()
          const candidate = this.held.get(next)
          if (!candidate?.conversation || this.navigation !== navigation) return
          try {
            this.prepare?.(candidate.reference)
          } catch {
            // An unavailable projection should not turn a speculative read into a navigation failure.
            this.order = this.order.filter(id => id !== next)
            this.sync()
          }
        })
      }, () => { /* Each history handles its own failure. */ })
    }
    void reference.ready.catch(() => {
      if (this.held.get(next)?.reference !== reference) return
      this.order = this.order.filter(id => id !== next)
      this.sync()
    })
  }

  /**
   * Sync whenever the Session list, Workspace list, Session UI status, or recent-view limit changes.
   * @returns disposer that stops syncing and releases every held Session.
   */
  start(): () => void {
    const sync = (): void => { this.sync() }
    const stops = [
      this.sessions.list.subscribe(sync),
      this.workspaces.list.subscribe(sync),
      this.status.subscribe(sync),
      this.limit.subscribe(() => {
        const pending = this.waiting
        this.waiting = undefined
        this.sync()
        pending?.()
      }),
    ]
    return () => {
      for (const stop of stops) stop()
      this.cancelStartup()
      this.order = []
      this.current = undefined
      this.sync()
    }
  }

  /**
   * Hold exactly the Sessions the current state selects, retaining before releasing. Retaining publishes the
   * Session list synchronously, so a re-entrant call only records its request and the running sync repeats.
   */
  sync(): void {
    this.requests++
    if (this.syncing) return
    this.syncing = true
    try {
      let handled: number
      do {
        handled = this.requests
        this.order = this.selected()
        const wanted = new Set(this.order)
        if (!this.current || !this.limit.getSnapshot() || (this.alternate && !wanted.has(this.alternate))) {
          this.alternate = undefined
        }
        const running = this.runningConversation()
        for (const sessionId of this.order) {
          const previous = this.held.get(sessionId)
          const conversation = sessionId === running || (sessionId === this.alternate
            && !needsAttention(sessionId, this.sessions.list.getSnapshot().byId, this.status.getSnapshot()))
          if (previous?.conversation === conversation) continue
          this.acquire(sessionId, conversation)
          previous?.reference.release()
        }
        for (const [sessionId, { reference }] of [...this.held]) {
          if (wanted.has(sessionId)) continue
          this.held.delete(sessionId)
          reference.release()
        }
      } while (this.requests !== handled)
    } finally {
      this.syncing = false
    }
  }

  /**
   * The candidates to keep, in order: every eligible Session needing attention plus the first `limit` others.
   * No limit keeps every counted Session, which reaches the same result as the main view alone being loaded before
   * the Host sends one.
   */
  private selected(): SessionId[] {
    const { byId } = this.sessions.list.getSnapshot()
    const workspaces = this.workspaces.list.getSnapshot()
    const status = this.status.getSnapshot()
    const eligible = this.order.filter(id => id !== this.current && isEligible(id, byId, workspaces))
    // A Session the main view already retains, but has not shown yet, takes no recent-view slot.
    const counted = eligible.filter(id => !needsAttention(id, byId, status) && (byId[id]?.retainedBy.mainView ?? 0) === 0)
    const countedIds = new Set(counted)
    const pinned = new Set(workspaces.pinnedSessionIds)
    // Pinned Sessions take the limit first, so eviction reaches them only after every unpinned Session.
    const kept = new Set([
      ...counted.filter(id => pinned.has(id)),
      ...counted.filter(id => !pinned.has(id)),
    ].slice(0, this.limit.getSnapshot() ?? Number.POSITIVE_INFINITY))
    return eligible.filter(id => kept.has(id) || !countedIds.has(id))
  }

  private runningConversation(): SessionId | undefined {
    if (!this.studio || !this.current || !this.limit.getSnapshot()) return
    const { byId } = this.sessions.list.getSnapshot()
    const status = this.status.getSnapshot()
    return this.order.find(id => status.get(id)?.running ?? byId[id]?.running)
  }

  private acquire(sessionId: SessionId, conversation: boolean): void {
    const target = this.sessions.subagentAddress(sessionId) ?? sessionId
    try {
      const reference = this.sessions.retain(target, {
        source: 'recentViews',
        ...(conversation ? { facets: { conversation: true } } : {}),
      })
      this.held.set(sessionId, { reference, conversation })
    } catch (error: unknown) {
      // Without the reference the Session is released with its main-view reference; navigation continues.
      console.warn('recent Session view retention failed:', error)
      this.held.delete(sessionId)
      this.order = this.order.filter(id => id !== sessionId)
      this.requests++
    }
  }
}

/** Whether a left Session may be kept: it is listed, not blank, and not archived. */
function isEligible(sessionId: SessionId, byId: SessionListState['byId'], workspaces: WorkspaceSnapshot): boolean {
  const row = byId[sessionId]
  return row !== undefined && !row.blank && !workspaces.archivedSessionIds.includes(sessionId)
}

/** Whether the user is likely to return to a Session: it runs, awaits the user, or has an unread completion. */
function needsAttention(sessionId: SessionId, byId: SessionListState['byId'], status: SessionStatusSnapshot): boolean {
  const current = status.get(sessionId)
  return byId[sessionId]?.running === true || current?.running === true
    || current?.pendingInteraction !== undefined || current?.completionUnread === true
}
