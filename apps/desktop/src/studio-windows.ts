/** One retained renderer per project. A newer selection supersedes focus, never the Host's startup. */
export class ProjectWindows<T> {
  private readonly entries = new Map<string, T>()
  private readonly pending = new Map<string, Promise<T>>()
  private selected: string
  private intent: { id: string } | undefined
  private closing = false
  private initialMount: { id: string; ready: Promise<void> } | undefined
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

  private scheduleWarmup(): void {
    clearTimeout(this.warmTimer)
    if (this.closing || this.intent || this.pending.size || !this.warmQueue.length) return
    // Delay only speculative work. An explicit choice always starts immediately.
    this.warmTimer = setTimeout(() => {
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
    if (this.closing) throw Error('正在退出工作室。')
    const intent = { id }
    this.intent = intent
    clearTimeout(this.warmTimer)
    try {
      if (this.selected === id) return true
      const next = this.entries.get(id) ?? await this.start(id)
      if (this.initialMount?.id === id) {
        await waitForProject(this.initialMount.ready)
        this.initialMount = undefined
      }
      if (this.closing) throw Error('正在退出工作室。')
      if (this.intent !== intent) return false
      this.show(this.active, next)
      this.selected = id
      return true
    } finally {
      if (this.intent === intent) {
        this.intent = undefined
        this.scheduleWarmup()
      }
    }
  }

  /** Include all projects, even a background view whose startup finishes during shutdown. */
  async drain(): Promise<T[]> {
    this.closing = true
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
