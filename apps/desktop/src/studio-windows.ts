/** One desktop process owns the retained project views. Never redirect an existing renderer to another project. */
export class ProjectWindows<T> {
  private readonly entries = new Map<string,T>()
  private selected: string
  private pending: Promise<T> | undefined
  private closing = false
  private readonly open: (id: string) => Promise<T>
  private readonly show: (previous:T, target:T) => void

  constructor(id: string, initial: T, open: (id:string) => Promise<T>, show:(previous:T,target:T)=>void) {
    this.selected = id
    this.entries.set(id, initial)
    this.open = open
    this.show = show
  }

  get busy() { return this.closing || this.pending !== undefined }
  get current() { return this.selected }
  get active(): T { return this.entries.get(this.selected) as T }
  get all(): T[] { return [...this.entries.values()] }

  /** Commit the switch only after the new Host and the authenticated window are ready. */
  async select(id: string): Promise<void> {
    if (this.closing || this.pending) throw Error('项目正在切换，请稍后重试。')
    if (this.selected === id) return
    const known = this.entries.get(id)
    try {
      this.pending = known === undefined ? this.open(id) : Promise.resolve(known)
      const next = await this.pending
      this.entries.set(id, next)
      if (this.closing) throw Error('正在退出工作室。')
      const previous = this.active
      this.show(previous,next)
      this.selected = id
    } finally { this.pending = undefined }
  }

  /** Include all projects, even a background view whose startup finishes during shutdown. */
  async drain(): Promise<T[]> {
    this.closing = true
    await this.pending?.catch(() => undefined)
    return this.all
  }
}
