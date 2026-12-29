/** One retained renderer per project. A newer selection supersedes focus, never the Host's startup. */
export class ProjectWindows<T> {
  private readonly entries = new Map<string, T>()
  private readonly pending = new Map<string, Promise<T>>()
  private selected: string
  private intent: { id: string; ticket: number; ready: boolean } | undefined
  private sequence = 0
  private foregroundTicket = 0
  private readonly transfers = new Map<number, { source: T; target: T; id: string; choices: Set<string> }>()
  private readonly choices = new Map<T, Set<string>>()
  private readonly parked = new Map<string, string>()
  private readonly drafts = new Map<number, { target: T; text: string }>()
  private closing = false
  private initialMount: { id: string; ready: Promise<void> } | undefined
  private initialLaunch: PromiseWithResolvers<void> | undefined
  private warmQueue: string[] = []
  private warmTimer: ReturnType<typeof setTimeout> | undefined
  private readonly open: (id: string) => Promise<T>
  private readonly show: (previous: T, target: T) => void

  constructor(
    id: string, initial: T, open: (id: string) => Promise<T>, show: (previous: T, target: T) => void,
    initialReady?: Promise<void>,
  ) {
    this.selected = id
    if (initialReady) this.initialMount = { id, ready: initialReady }
    this.entries.set(id, initial)
    this.open = open
    this.show = show
  }

  get current() { return this.selected }
  get opening() { return this.intent?.id }
  get active(): T { return this.entries.get(this.selected) as T }
  get all(): T[] { return [...this.entries.values()] }

  private start(id: string) {
    const pending = this.pending.get(id)
    if (pending) return pending
    const opening = this.open(id).then((next) => {
      this.entries.set(id, next)
      return next
    }).finally(() => {
      this.pending.delete(id)
      this.scheduleWarmup()
    })
    this.pending.set(id, opening)
    return opening
  }

  /** Load a previously selected project without assigning a foreground intent or launching a second Host. */
  async prepare(id: string): Promise<void> {
    if (!this.closing && !this.entries.has(id)) await this.start(id)
  }

  /** Start at most one retained Host per quiet interval, only when no project is opening.
   * @param ids - Previously used profiles eligible for speculative startup.
   */
  warmWhenIdle(ids: readonly string[]): void {
    this.warmQueue = [...ids]
    this.scheduleWarmup()
  }

  /** After restoring a child, give the default Host the next idle slot unless selected first. */
  waitForInitialLaunch(): Promise<void> {
    if (this.closing || !this.initialMount || this.selected === this.initialMount.id || this.opening === this.initialMount.id) {
      return Promise.resolve()
    }
    this.initialLaunch ??= Promise.withResolvers<void>()
    this.scheduleWarmup()
    return this.initialLaunch.promise
  }

  private startInitial(): void {
    this.initialLaunch?.resolve()
    this.initialLaunch = undefined
  }

  private scheduleWarmup(): void {
    clearTimeout(this.warmTimer)
    if (this.closing || this.intent || this.pending.size || (!this.initialLaunch && !this.warmQueue.length)) return
    // Delay only speculative work. An explicit choice always starts immediately.
    this.warmTimer = setTimeout(() => {
      if (this.initialLaunch) { this.startInitial(); return }
      const id = this.warmQueue.shift()
      if (id === undefined) return
      if (this.entries.has(id)) { this.scheduleWarmup(); return }
      void this.prepare(id).catch(() => { /* A foreground selection can retry this profile. */ })
    }, 5000)
    this.warmTimer.unref()
  }

  /** Selecting the visible project also revokes an outstanding foreground request.
   * @param id - Project to activate after authenticated startup and mount.
   * @returns False when a later selection took precedence.
   */
  async select(id: string): Promise<boolean> {
    return (await this.request(id, false)) !== 0
  }

  /** Reserve a manual switch without moving focus away from the typing surface. */
  stage(id: string, ready?: (pane: T) => Promise<void>): Promise<number> {
    const choices = this.choices.get(this.active) ?? new Set<string>()
    choices.add(id)
    this.choices.set(this.active, choices)
    return this.request(id, true, ready)
  }

  private async request(id: string, deferred: boolean, ready?: (pane: T) => Promise<void>): Promise<number> {
    if (this.closing) throw Error('正在退出工作室。')
    const intent = { id, ticket: ++this.sequence, ready: false }
    this.intent = intent
    clearTimeout(this.warmTimer)
    try {
      if (this.selected === id) return deferred ? 0 : intent.ticket
      const next = this.entries.get(id) ?? await this.start(id)
      if (this.initialMount?.id === id) {
        this.startInitial()
        await waitForProject(this.initialMount.ready)
        this.initialMount = undefined
      }
      if (ready && this.intent === intent) await ready(next)
      if (this.closing) throw Error('正在退出工作室。')
      if (this.intent !== intent) return 0
      if (deferred) intent.ready = true
      else {
        this.show(this.active, next)
        this.selected = id
        this.foregroundTicket = 0
      }
      return intent.ticket
    } finally {
      if (this.intent === intent && !intent.ready) this.clearIntent()
    }
  }

  private clearIntent() {
    this.intent = undefined
    this.scheduleWarmup()
  }

  /** Only the latest staged selection may take focus, even across A → B → A → B. */
  activate(id: string, ticket: number): boolean {
    if (this.closing || !this.intent?.ready || this.intent.ticket !== ticket || this.intent.id !== id) return false
    const source = this.active
    const target = this.entries.get(id)
    try {
      if (!target) return false
      this.show(source, target)
      this.selected = id
      this.foregroundTicket = ticket
      this.transfers.set(ticket, { source, target, id, choices: this.choices.get(source) ?? new Set() })
      this.choices.delete(source)
      return true
    } finally { this.clearIntent() }
  }

  /** Final text is sampled after focus moves, never from the project list or a broadcast. */
  deliver(sender: T, ticket: number, text: string, parked: unknown = []): boolean {
    const transfer = this.transfers.get(ticket)
    if (this.closing || !transfer || transfer.source !== sender) return false
    if (!Array.isArray(parked) || parked.length > transfer.choices.size) return false
    const held = new Map<string, string>()
    for (const row of parked as unknown[]) {
      if (!row || typeof row !== 'object' || !('id' in row) || !('text' in row) || typeof row.id !== 'string' || typeof row.text !== 'string' ||
        row.id === transfer.id || !transfer.choices.has(row.id)) return false
      held.set(row.id, row.text)
    }
    this.transfers.delete(ticket)
    // The next source never sees prior text. Only the final destination receives the joined draft.
    for (const [id, value] of held) {
      if (value) this.parked.set(id, [this.parked.get(id), value].filter(Boolean).join('\n'))
    }
    const combined = [this.parked.get(transfer.id), text].filter(Boolean).join('\n')
    this.parked.delete(transfer.id)
    if (combined) this.drafts.set(ticket, { target: transfer.target, text: combined })
    return true
  }

  /** A late arrival is recoverable explicitly but cannot auto-append to a later session. */
  incoming(sender: T) {
    if (this.closing || this.active !== sender) return
    for (const [ticket, draft] of this.drafts) {
      if (draft.target === sender) return { ticket, text: draft.text, auto: this.foregroundTicket === ticket }
    }
  }

  /** Receipts may arrive just after a switch. They can only release the sender’s own draft. */
  accept(sender: T, ticket: number): boolean {
    if (this.drafts.get(ticket)?.target !== sender) return false
    return this.drafts.delete(ticket)
  }

  /** Include all projects, even a background view whose startup finishes during shutdown. */
  async drain(): Promise<T[]> {
    this.closing = true
    this.startInitial()
    clearTimeout(this.warmTimer)
    await Promise.allSettled(this.pending.values())
    return this.all
  }
}

/** Bound the complete startup even if a renderer signals mount before all the other steps finish.
 * @param loading - Combined Host authentication, navigation and renderer mounting.
 * @param deadlineMs - Milliseconds until the source editor must become available again.
 */
export async function waitForProject(loading: Promise<unknown>, deadlineMs = 30_000): Promise<void> {
  const timeout = Promise.withResolvers<never>()
  const timer = setTimeout(() => { timeout.reject(Error('项目载入超时，原稿已保留。请重试。')) }, deadlineMs)
  try { await Promise.race([loading, timeout.promise]) }
  finally { clearTimeout(timer) }
}

/** A project can mount before its conversation. An inaccessible session must not trap the user. */
export class ProjectComposer {
  private readonly gate = Promise.withResolvers<void>()
  private settled = false
  private session: string | undefined
  activation: { ticket: number; session: string | undefined } | undefined

  get warm() { return this.settled }

  activate(ticket: number) {
    this.activation = { ticket, session: this.session }
  }

  ready(session?: string) {
    this.session = session
    this.settled = true
    this.gate.resolve()
  }

  async wait(limit = 3000) {
    if (this.settled) return
    const timeout = setTimeout(() => { this.ready() }, limit)
    try { await this.gate.promise }
    finally { clearTimeout(timeout) }
  }
}
