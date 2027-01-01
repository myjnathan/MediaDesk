/** Shared with the manual editor. No file handles, executable strings or workspace selectors. */
import { randomUUID } from '@deepseek-ai/dsh-util-crypto'
import { latest, pagesOf, platforms, persist, readShelf, reviseWork, type Shelf, type Work, type Channel, type Copy } from './studio-store.ts'
import { readJournal, writeJournal, restoreAttachments, type Snapshot, type Note } from './draft-journal.ts'
import { planAuxiliary } from './studio-auxiliary.ts'
import type { StudioChange, StudioInput, StudioResult, StudioTextEditor } from './studio-contract.ts'

export type EditorState = {
  shelf: Shelf
  journal: Snapshot
  changed: (shelf: Shelf, journal?: Snapshot, delivered?: { channel: Channel; total: number }) => void
}
type Plan = StudioResult | StudioChange
const version = randomUUID()
const verbs = { create: '新建', update: '修改', delete: '移除', restore: '恢复' }
const fields = {
  creation: ['title','body','tags','images','cards'], works: ['title','body','tags','images','cards'],
  materials: ['title','body'], tasks: ['title','body','at','done','workId'],
}
const fail = (message: string, code = 'invalid'): StudioResult => ({ ok: false, code, message })
const ok = (message: string, data: unknown): StudioResult => ({ ok: true, message, data })
const conflict = () => fail('内容已变化，请重新读取目标及版本。','conflict')

function validCards(value: unknown): value is string[] {
  return Array.isArray(value) && value.length > 0 && value.length <= 12 &&
    value.every(card => typeof card === 'string' && !/[\u0000-\u0009\u000b-\u001f\u2028-\u202e\u2066-\u2069]/u.test(card)
      && /^[^\n]{1,24}\n[^\n]{1,120}$/u.test(card) && card.split('\n').every(line => line.trim()))
}

/**
 * @param value - New project proposal or its confirmed initial draft.
 * @returns Text and ordered card content only, never source project paths or media IDs.
 */
export function projectDraft(value: unknown) {
  if (!value || typeof value !== 'object') return
  const { channel, title, body, tags = '', cards } = value as Record<string, unknown>
  if (Object.keys(value).some(key => !['area','action','projectName','channel','title','body','tags','cards'].includes(key))
    || typeof channel !== 'string' || !platforms.some(name => name === channel)
    || typeof title !== 'string' || !title.trim() || typeof body !== 'string' || !body.trim()
    || typeof tags !== 'string' || (cards !== undefined && !validCards(cards))) return
  return { channel, title, body, tags, cards }
}

function validImages(value: unknown) {
  return Array.isArray(value) && value.length > 0 && value.length <= 12 && new Set(value).size === value.length &&
    value.every(path => typeof path === 'string' && path.length <= 1024 && !/[\\:\u0000-\u001f\u202a-\u202e\u2066-\u2069]/u.test(path)
      && !path.split('/').some(part => !part || part.startsWith('.'))
      && /\.(?:png|jpe?g|webp)$/i.test(path))
}

function decode(raw: unknown) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return
  const input = raw as StudioInput
  const { area, action, id, revision } = input
  if (typeof area !== 'string' || !Object.hasOwn(fields,area) || typeof action !== 'string'
    || !['list','get','create','update','delete','restore'].includes(action)) return
  const allowed = new Set(['area','action'])
  if (action !== 'list' && action !== 'create') {
    if (!id || id.length > 128) return
    allowed.add('id')
    if (action !== 'get') {
      if (!revision || revision.length > 128) return
      allowed.add('revision')
    }
  }
  if (action === 'update' || action === 'create') {
    for (const key of fields[area]) allowed.add(key)
    if (action === 'create' && (area === 'works' || area === 'creation')) allowed.add('channel')
  }
  if (Object.entries(raw).some(([k,v]) => !allowed.has(k) ||
      (k === 'cards' ? input.images !== undefined || !validCards(v) : k === 'images' ? !validImages(v) : k === 'done'
        ? typeof v !== 'boolean' : typeof v !== 'string' || v.length > 32000 || v.includes('\0')))) return
  if (input.channel !== undefined && !platforms.includes(input.channel as Channel)) return
  if (input.title !== undefined && (input.title.length > 120 || /[\r\n]/.test(input.title))) return
  if ((input.tags?.length ?? 0) > 240) return
  return input
}

function record(shelf: Shelf, row: Work | Note, removed: boolean, revision: string, active: string | null, full = false) {
  const text = 'revisions' in row ? latest(row) : row
  const media = 'revisions' in row ? pagesOf(row) : row.media ?? []
  const attachmentCount = media.filter(file => !file.startsWith('Sample-')).length
  const parent = 'revisions' in row ? row : shelf.works.find(w => row.kind === 'current' && w.id === row.id && w.id === row.base)
  const pinned = parent?.edition
  let source = 'draft'
  if ('revisions' in row) source = row.id.startsWith('sample-') ? 'sample' : 'work'
  return { id: row.id, channel: row.channel, title: text.title, removed, revision, active: !removed && active === row.id,
    mediaCount: media.length, media, source, attachmentCount,
    ...(pinned && { edition: { account: pinned.account, source: pinned.source, version: pinned.version } }),
    ...(full ? { body: text.body, tags: text.tags, version: text.version } : {}) }
}
const display = (text: Copy) => [text.title || '未命名',text.body,text.tags].filter(Boolean).join('\n')

/** Read or propose changes to this mounted project only. Recheck both editor snapshots at confirmation. */
export function planStudio(raw: unknown, state: EditorState): Plan {
  const input = decode(raw)
  if (!input) return fail('参数无效，请使用支持的工作区、操作、记录 ID 和版本。')
  const { shelf, journal, changed } = state
  const { action, area, id } = input
  const valid = () => readShelf().stamp === shelf.stamp && readJournal(localStorage).token === journal.token
  if (!valid()) return conflict()
  if (area === 'tasks' || area === 'materials') return planAuxiliary(input,shelf)
  const drafts = area === 'creation'
  const name = drafts ? '临时稿' : '作品'
  const resolveNote = (note: Note) => restoreAttachments(note,shelf.works.find(work => work.id === note.base))
  const live = drafts ? journal.entries.map(resolveNote) : shelf.works
  const trash = drafts ? journal.removed.map(resolveNote) : shelf.removed ?? []
  const active = drafts ? journal.active : shelf.current
  const stamp = (drafts ? journal.revision : shelf.stamp) || version
  if (action === 'list') return ok('本项目的' + name,[
    ...live.map(x => record(shelf,x,false,stamp,active)), ...trash.map(x => record(shelf,x,true,stamp,active)),
  ])
  const archived = trash.find(row => row.id === id)
  const previous = archived ?? live.find(row => row.id === id)
  if (action !== 'create' && !previous) return fail('本项目没有该记录。','missing')
  if (action === 'get' && previous) return ok(name,record(shelf,previous,!!archived,stamp,active,true))
  if (action === 'get') return fail('找不到目标。')
  if (previous && (input.revision !== stamp || !!archived !== (action === 'restore'))) return conflict()
  const base = shelf.works.find(w => w.id === shelf.current)
  if (!base) return conflict()
  const channel = previous?.channel ?? (input.channel as Channel | undefined) ?? base.channel
  const prior = previous && ('revisions' in previous ? latest(previous) : previous)
  const copy = { title: input.title ?? prior?.title ?? '', body: input.body ?? prior?.body ?? '', tags: input.tags ?? prior?.tags ?? '' }
  const incoming = (input.cards ?? input.images)?.length ?? 0
  const batch = incoming ? { paths: input.images ?? [], ...(input.cards ? { cards: input.cards } : {}),
    existing: prior?.media ?? [], channel, copy } : undefined
  if (batch && journal.active && (!drafts || journal.active !== id)) {
    return fail('当前还有未保存的临时稿。请先处理该稿，或在确认后向这个临时稿追加配图。','busy')
  }
  if (batch && previous && !('revisions' in previous) && previous.base !== base.id) {
    return fail('请先回到这篇临时稿所在的作品。','busy')
  }
  const delivered = batch ? { channel, total: batch.existing.length + incoming } : undefined
  if (batch && incoming + batch.existing.length > 12) {
    return fail('每篇最多 12 份素材，请先调整已有素材。')
  }
  // Only the approval dialog may supply identifiers minted by this project's export bridge.
  const attached = (copies: string[] | undefined) => {
    if (!batch) return copy
    if (!copies?.length || copies.length !== incoming
        || copies.some(f => !/^MediaDesk-[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}\.png$/.test(f))) return
    const media = [...batch.existing,...copies]
    if (media.length > 12 || new Set(media).size !== media.length) return
    return { ...copy, media }
  }
  if (!batch && action === 'update' && prior && copy.title === prior.title && copy.body === prior.body && copy.tags === prior.tags) return fail('没有修改内容。')
  if ((action === 'create' || action === 'update') && (drafts ? !(copy.title.trim() || copy.body.trim()) : !copy.title.trim() || !copy.body.trim())) return fail('请填写作品标题和正文，临时稿至少填写一项。')
  const removing = action === 'delete'
  const title = verbs[action] + name + '《' + (copy.title || '未命名') + '》'
  const detail = channel + (prior && action === 'update' ? '\n原内容\n' + display(prior) + '\n\n改为' : '')
    + '\n' + display(copy) + (removing ? '\n\n移到作品页的「已移除」，可以恢复。不会删除原文件。' : '')
  if (drafts) {
    if (action === 'create' && journal.active) return fail('已有临时稿，请先读取并更新，或请作者切换作品。','busy')
    if (previous && 'revisions' in previous) return conflict()
    return { title, detail, ...(batch ? { batch } : {}), commit: (copies) => {
      if (!valid()) return conflict()
      const fields = attached(copies)
      if (!fields) return fail('图片不完整或重复，未写入。')
      const row: Note = previous ? { ...previous, ...fields } :
        { ...fields, id: randomUUID(), kind:'fresh', channel, version: latest(base).version, base: base.id }
      const entries = journal.entries.filter(d => d.id !== row.id)
      const removed = journal.removed.filter(d => d.id !== row.id)
      if (removing) removed.push(row)
      else entries.push(row)
      const next = removing && active === id ? null : active ?? (row.base === base.id && !removing ? row.id : null)
      const saved = writeJournal(localStorage,journal,entries,next,journal.positions,removed)
      changed(shelf,saved,delivered)
      return ok('已' + title,record(shelf,row,removing,saved.revision,next,true))
    } }
  }
  if (previous && !('revisions' in previous)) return conflict()
  if (previous && !archived && [...journal.entries,...journal.removed].some(d => d.base === previous.id || d.id === previous.id)) return fail('关联临时稿尚未保存，请先处理它。','busy')
  if (removing && live.length <= 1) return fail('请至少保留一篇作品。')
  const local = action === 'create' && input.cards ? { canSaveCards: valid } : {}
  return { title, detail, ...local, ...(batch ? { batch } : {}), commit: (copies) => {
    if (!valid()) return conflict()
    const fields = attached(copies)
    if (!fields) return fail('图片不完整或重复，未写入。')
    const row = action === 'create' || action === 'update'
      ? reviseWork(previous ?? { id: randomUUID(), channel, revisions: [] },fields) : previous
    if (!row) return conflict()
    if (row === previous && action === 'update') return fail('没有修改内容。')
    const works = shelf.works.filter(d => d.id !== row.id)
    const removed = (shelf.removed ?? []).filter(d => d.id !== row.id)
    if (removing) removed.push(row)
    else works.unshift(row)
    const current = (batch || action === 'create') && !journal.active ? row.id
      : removing && active === id ? works[0]?.id : shelf.current
    if (!current) return conflict()
    const saved = persist(shelf,{ ...shelf, works, removed, current })
    changed(saved,undefined,delivered)
    return ok('已' + title,record(shelf,row,removing,saved.stamp,current,true))
  } }
}

/** Only pure text updates may use the reversible draft route. */
export function textUpdate(raw:unknown):Partial<Copy> | undefined {
  const input = decode(raw)
  if (!input || input.action !== 'update' || input.images || input.cards ||
      (input.area !== 'creation' && input.area !== 'works')) return
  const patch:Partial<Copy> = {}
  for (const field of ['title','body','tags'] as const) {
    const value = input[field]
    if (value !== undefined) patch[field] = value
  }
  if (Object.keys(patch).length) return patch
}

type TextRead = { id:string; scope:string; token:string; revision:string; base:Copy }

/** One foreground editor owns at most one current read per area. A fresh read or a
 * switch retires the previous token even when the shelf revision stayed the same. */
export class StudioTextReads {
  private readonly reads = new Map<string,TextRead>()

  clear() { this.reads.clear() }

  observe(raw:unknown, result:StudioResult, editor:StudioTextEditor, prepare:(args:unknown) => Plan):StudioResult {
    const input = decode(raw)
    if (!result.ok || !input || (input.area !== 'creation' && input.area !== 'works') ||
        (input.action !== 'get' && input.action !== 'list')) return result
    const { area, action } = input
    const bind = (row:unknown) => {
      if (!row || typeof row !== 'object' || !('id' in row) || row.id !== editor.id ||
          !('active' in row) || !row.active || !('revision' in row) || typeof row.revision !== 'string') return row
      // List rows omit the body. Capture it now at that same revision, never at update time.
      let full:unknown = row
      if (action === 'list') {
        const read = prepare({ area, action:'get', id:editor.id })
        if ('commit' in read || !read.ok) return row
        full = read.data
      }
      if (!full || typeof full !== 'object' || !('id' in full) || full.id !== editor.id ||
          !('revision' in full) || full.revision !== row.revision || !('active' in full) || !full.active ||
          !('title' in full) || typeof full.title !== 'string' || !('body' in full) || typeof full.body !== 'string' ||
          !('tags' in full) || typeof full.tags !== 'string') return row
      const token = randomUUID()
      const { title, body, tags } = full
      this.reads.set(area,{ id:editor.id, scope:editor.scope, revision:row.revision, token, base:{ title, body, tags } })
      return { ...row, revision:token }
    }
    const data:unknown = result.data
    return { ...result, data:Array.isArray(data) ? data.map(bind) : bind(data) }
  }

  consume(raw:unknown,editor:StudioTextEditor):TextRead | undefined {
    const input = decode(raw)
    if (!input?.revision || !input.id) return
    const read = this.reads.get(input.area)
    if (!read || input.revision !== read.token || read.id !== input.id || read.id !== editor.id ||
        read.scope !== editor.scope) return
    this.reads.delete(input.area)
    return read
  }
}
