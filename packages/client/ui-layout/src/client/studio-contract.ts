/** Model input stays declarative. Identity and time limits come from the host transport only. */
export type StudioInput = {
  area: 'creation' | 'materials' | 'works' | 'tasks'
  action: 'list' | 'get' | 'create' | 'update' | 'delete' | 'restore'
  id?: string
  revision?: string
  title?: string
  body?: string
  tags?: string
  images?: string[]
  cards?: string[]
  channel?: string
  at?: string
  done?: boolean
  workId?: string
}

export type StudioResult = { ok: boolean; message: string; code?: string; data?: unknown }
/** Build without side effects. Commit synchronously, after a separate, expiring author decision. */
export type StudioChange = {
  title: string
  detail: string
  batch?: {
    newProject?: true
    cards?: string[]
    paths: string[]
    existing: string[]
    channel: string
    copy: { title:string; body:string; tags:string }
  }
  /** Only a new same-project card work can outlive its tool. Checks both original snapshots. */
  canSaveCards?: () => boolean
  commit: (copies?: string[]) => StudioResult
}

/** The mounted editor owns the journal write. A failed write leaves all fields intact. */
export type StudioTextEditor = {
  id:string
  scope:string
  text:{ title:string; body:string; tags:string }
  apply:(patch:Partial<StudioTextEditor['text']>) => boolean
}
