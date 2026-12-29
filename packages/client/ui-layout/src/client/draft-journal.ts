/** A project profile owns its own storage. Do not duplicate attachments or revision bodies here. */
import { pagesOf, type Channel, type Copy, type Work } from './studio-store.ts'

const key = 'mediadesk.local-drafts.v1'
type Store = Pick<Storage, 'getItem' | 'setItem'>
export type Note = Copy & {
  id: string
  base: string
  family?: string
  media?: string[]
  version: number
  channel: Channel
  kind: 'current' | 'fresh' | 'derived'
}
// Older drafts only referenced the original revision. Preserve its media when editing or appending.
export function restoreAttachments(note: Note, source: Work | undefined): Note {
  if (note.media || note.kind === 'fresh' || source?.id !== note.base) return note
  const revision = source.revisions.find(r => r.version === note.version)
  if (!revision) return note
  const media = pagesOf({ ...source, revisions: [revision] })
  return media.length || revision.media ? { ...note, media } : note
}

type Journal = { revision: string; removed: Note[]; entries: Note[]; active: string | null; positions: Record<string, number> }
export type Snapshot = Journal & { token: string | null }
export function emptyJournal(): Snapshot { return { revision: '', removed: [], entries: [], active: null, positions: {}, token: null } }

function assertJournal(s: Journal) {
  const positions: unknown = s.positions
  if (!Array.isArray(s.removed) || typeof s.revision !== 'string' || !Array.isArray(s.entries) || !positions || typeof positions !== 'object' || Array.isArray(positions)
      || Object.values(s.positions).some(x => !Number.isSafeInteger(x) || x < 0)
      || [...s.entries, ...s.removed].some(d => !['current', 'fresh', 'derived'].includes(d.kind)
        || typeof d.id !== 'string' || !d.id || typeof d.base !== 'string' || !d.base
        || d.family !== undefined && (typeof d.family !== 'string' || !d.family)
        || typeof d.channel !== 'string' || !Number.isSafeInteger(d.version) || d.version < 1
        || d.media !== undefined && (!Array.isArray(d.media) || d.media.length > 12 ||
          !d.media.every(f => typeof f === 'string' && /^(MediaDesk-[a-f0-9-]{36}\.(png|mp4|txt|md|docx|pptx|xlsx|pdf)|Sample-(zh-[0-4]|en-[0-3])\.jpg)$/.test(f)))
        || typeof d.title !== 'string' || typeof d.body !== 'string' || typeof d.tags !== 'string')
      || new Set([...s.entries, ...s.removed].map(x => x.id)).size !== s.entries.length + s.removed.length
      || s.active !== null && !s.entries.some(x => x.id === s.active)) {
    throw Error('无法识别本机暂存内容，已保留原始数据。')
  }
}

/**
 * @param note - A local edit or an independent draft.
 * @returns Whether there is work to resume. Clearing an existing edition is itself an edit.
 */
export function canResumeNote(note: Note): boolean {
  return note.kind !== 'fresh' || !!(note.title.trim() || note.body.trim() || note.tags.trim() || note.media?.length)
}

function resumeSelection(journal: Journal) {
  const note = journal.entries.find(entry => entry.id === journal.active)
  return note && canResumeNote(note) ? note.id : null
}

/** Restore a validated local snapshot. Never silently reset unreadable input. */
export function readJournal(storage: Store): Snapshot {
  const token = storage.getItem(key)
  if (token === null) return emptyJournal()
  const value = { revision: '', removed: [], ...JSON.parse(token) } as Journal
  assertJournal(value)
  // Keep the original token for conflict detection. Only a subsequent edit persists this selection.
  return { ...value, active: resumeSelection(value), token }
}

/** Only replace the revision this editor has actually seen. */
export function writeJournal(storage: Store, seen: Snapshot, entries: Note[], active: string | null,
  positions: Record<string, number>, removed = seen.removed): Snapshot {
  if (storage.getItem(key) !== seen.token) throw Error('其他窗口已更新临时稿。请先复制当前修改，再重新打开。')
  const value = { entries, active, positions, removed, revision: globalThis.crypto.randomUUID() }
  assertJournal(value)
  value.active = resumeSelection(value)
  const token = JSON.stringify(value)
  storage.setItem(key, token)
  return { ...value, token }
}
