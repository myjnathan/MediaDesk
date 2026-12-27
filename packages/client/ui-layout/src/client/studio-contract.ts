/** Model input stays declarative. Identity and time limits come from the host transport only. */
export type StudioInput = {
  area: 'creation' | 'materials' | 'works' | 'tasks'
  action: 'list' | 'get' | 'create' | 'update' | 'delete' | 'restore'
  id?: string
  revision?: string
  title?: string
  body?: string
  tags?: string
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
  commit: () => StudioResult
}
