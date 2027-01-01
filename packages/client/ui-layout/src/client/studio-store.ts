import { randomUUID } from '@deepseek-ai/dsh-util-crypto'
/** Local, profile-scoped works. A platform revision is immutable once committed. */
export const mainChannels = ['小红书', 'X 英文', '抖音'] as const
const overseas = ['TikTok', 'Instagram', 'YouTube'] as const
/** Additional channels available in the destination picker. */
export const moreChannels = ['哔哩哔哩', '快手', '视频号', '公众号', ...overseas] as const
/** Destinations supported by the local work library. */
export const platforms = [...mainChannels, ...moreChannels] as const
/** Destination of a single independent draft history. */
export type Channel = typeof platforms[number]
/** Editable text shared by revisions and unsaved suggestions. */
export type Copy = { title: string; body: string; tags: string }
/** Saved content with ordered media. Keep the legacy reviewed field for M10 readers only. */
export type Revision = Copy & { version: number; reviewed: boolean; media?: string[] }
/** A destination-specific piece with the most recent revision first. */
export type Work = {
  id: string
  channel: Channel
  revisions: Revision[]
  /** A separate editorial family pinned to a local platform profile, never a login credential. */
  edition?: { source: string; version: number; account: string; name: string }
  /** Unsaved siblings can become independent works before their first source revision exists. */
  family?: string
  origin?: { family: string; work: string; version: number }
}
// Keep local identifiers intact for matching, but distinguish same-name profiles in narrow menus.
/**
 * @param account - Local profile identifier.
 * @param name - Display name.
 * @returns Short local label, never used as a record key.
 */
export function accountLabel(account: string, name: string) {
  let suffix = account.slice(-8)
  if (account === 'default') suffix = '默认账号'
  if (account === 'project') suffix = '项目专用'
  return name === suffix ? name : name + ' · ' + suffix
}

/** Local library snapshot including the selected work and write guard. */
export type Shelf = { removed?: Work[]; works: Work[]; current: string; stamp: string }
/** Storage key for the original profile library. */
export const shelfKey = 'mediadesk.shelf.v1'
const extendedShelfKey = 'mediadesk.shelf.v2'
const artShelfKey = 'mediadesk.shelf.v3'
// Older clients reject the entire shelf when one work has an unknown destination.
const globalShelfKey = 'mediadesk.shelf.v4'
const owned = /^MediaDesk-[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}\.(txt|md|docx|pptx|xlsx|pdf|png|mp4)$/
const samplePage = /^Sample-(?:zh-[0-4]|en-[0-3])\.jpg$/
/** Exact page and version from which the single-image editor was opened. */
export type WorkTarget = { stamp: string; id: string; version: number; position: number; source: string }

/**
 * Access the newest saved content only after the work has been validated.
 * @param work - A persisted work, never an unsaved creation.
 * @returns Its latest revision.
 */
export function latest(work: Work): Revision {
  const current = work.revisions[0]
  if (!current) throw Error('这篇作品没有保存版本，请先检查本机数据。')
  return current
}

/** Resolve an implicit starter album to the same page ids used by the media editor. */
export function pagesOf(work: Work) {
  const list = latest(work).media
  if (list !== undefined || !work.id.startsWith('sample-')) return list ?? []
  const en = work.channel === 'X 英文'
  return Array.from({ length: en ? 4 : 5 }, (_, i) => 'Sample-' + (en ? 'en-' : 'zh-') + String(i) + '.jpg')
}

/**
 * Resolve the page currently shown in a saved work.
 * @param shelf - Current durable state.
 * @param position - Selected page index.
 * @returns An edit request bound to one immutable origin, or undefined for a text-only work.
 */
export function workTarget(shelf: Shelf, position: number): WorkTarget | undefined {
  const work = shelf.works.find(item => item.id === shelf.current)
  if (!work) return
  const source = pagesOf(work)[position]
  if (!source) return
  return { stamp: shelf.stamp, id: work.id, version: latest(work).version, position, source }
}

/**
 * Revalidate the source identity before replacing a page.
 * @param shelf - Active scope.
 * @param target - Captured original.
 * @returns Whether the same page is still current.
 */
export function matchesTarget(shelf: Shelf, target: WorkTarget): boolean {
  const live = workTarget(shelf, target.position)
  return !!live && live.stamp === target.stamp && live.id === target.id && live.version === target.version && live.source === target.source
}

/**
 * Create a single-page replacement only if the original target is still current.
 * @param shelf - Current state.
 * @param target - Original position and identity.
 * @param file - Newly exported copy.
 * @returns One new revision on exact match. No alteration to the historical row.
 */
export function replaceAt(shelf: Shelf, target: WorkTarget, file: string): Work | undefined {
  if (!matchesTarget(shelf, target) || !owned.test(file)) return
  const work = shelf.works.find(item => item.id === shelf.current)
  if (!work) return
  const ext = samplePage.test(target.source) ? 'png' : target.source.split('.').pop()
  const media = [...pagesOf(work)]
  if (!ext || media.includes(file) || !file.endsWith('.' + ext)) return
  media[target.position] = file
  return reviseWork(work, { ...latest(work), media })
}

const zh = {
  title: '山水之间，留白的艺术',
  body: '照片里最安静的地方，有时最能留住目光。\n\n拍山水时，我会先看三处：山与山之间的雾，船头前方的水面，还有画面边缘多出来的枝叶。\n\n试着少拍一点，让目光有地方停留。',
  tags: '#山水摄影　#留白构图　#摄影笔记',
}
const captions: Copy[] = [zh, {
  title: 'The art of quiet space',
  body: 'Before you zoom in, look at the space around your subject. Mist separates the ridges. Open water gives a boat somewhere to go. What would you leave out?',
  tags: '#LandscapePhotography',
}, { ...zh, title: '用三秒钟，跟着小船看留白', body: '别急着拉近镜头。看一眼船头的水面，再看一眼山间的雾。你会把小船放在哪里？' }]

/**
 * Create independent sample works for a fresh profile.
 * @returns An editable starter set, never a claim of AI generation.
 */
export function examples(): Shelf {
  return { current: 'sample-0', stamp: '', works: mainChannels.map((channel, i) => ({
    id: 'sample-' + String(i), channel, revisions: [{ ...(captions[i] ?? zh), version: 1, reviewed: false }],
  })) }
}

/**
 * Restore saved works without silently overwriting unreadable data.
 * @returns A validated snapshot. Unreadable data must not be overwritten by samples.
 */
export function readShelf(): Shelf {
  const raw = localStorage.getItem(globalShelfKey) ?? localStorage.getItem(artShelfKey)
    ?? localStorage.getItem(extendedShelfKey) ?? localStorage.getItem(shelfKey)
  if (raw === null) return examples()
  const shelf = JSON.parse(raw) as Shelf
  const records = [...shelf.works, ...shelf.removed ?? []]
  if (typeof shelf.stamp !== 'string' || new Set(records.map(w => w.id)).size !== records.length || !shelf.stamp || !shelf.works.some(w => w.id === shelf.current)
      || !records.every(w => typeof w.id === 'string' && platforms.includes(w.channel) && w.revisions.length > 0
        && (w.edition === undefined || !!w.edition && (w.channel === '小红书' || w.channel === '抖音')
          && typeof w.edition.source === 'string' && !!w.edition.source && w.edition.source !== w.id
          && Number.isSafeInteger(w.edition.version) && w.edition.version > 0
          && typeof w.edition.account === 'string' && !!w.edition.account.trim()
          && typeof w.edition.name === 'string' && !!w.edition.name.trim())
        && (w.family === undefined || typeof w.family === 'string' && !!w.family)
        && (!w.origin || typeof w.origin.family === 'string' && !!w.origin.family && typeof w.origin.work === 'string'
          && !!w.origin.work && Number.isSafeInteger(w.origin.version) && w.origin.version > 0)
        && w.revisions.every(r => typeof r.title === 'string' && typeof r.body === 'string' && typeof r.tags === 'string'
          && (r.media === undefined || Array.isArray(r.media) && r.media.length <= 12
            && r.media.every((file: unknown) => typeof file === 'string' && (owned.test(file) || samplePage.test(file))))
          && typeof r.reviewed === 'boolean' && Number.isSafeInteger(r.version)))) throw Error('资料格式不兼容')
  return shelf
}

/**
 * Reject stale snapshots before storing a replacement library.
 * @param base - Snapshot the writer observed.
 * @param next - Candidate changes. Publish to the view only after storage succeeds.
 * @returns The saved snapshot or a recoverable failure.
 */
export function persist(base: Shelf, next: Shelf): Shelf {
  if (readShelf().stamp !== base.stamp) throw Error('作品已在其他窗口更新。请先复制编辑内容，再重新打开作品。')
  const value = { ...next, stamp: randomUUID() }
  const extended = localStorage.getItem(extendedShelfKey) !== null || next.works.some(w => moreChannels.some(c => c === w.channel)
    || w.revisions.some(r => r.media?.some(file => /\.(pptx|xlsx|pdf)$/.test(file))))
  const art = localStorage.getItem(artShelfKey) !== null
    || next.works.some(work => work.revisions.some(r => r.media?.some(file => samplePage.test(file))))
  const globalShelf = localStorage.getItem(globalShelfKey) !== null
    || [...next.works, ...next.removed ?? []].some(work => overseas.some(channel => work.channel === channel))
  let key = shelfKey
  if (extended) key = extendedShelfKey
  if (art) key = artShelfKey
  if (globalShelf) key = globalShelfKey
  localStorage.setItem(key, JSON.stringify(value))
  return value
}

/**
 * Select a work and keep the rest of the library intact.
 * @param shelf - All local works.
 * @param work - Selected platform revision chain.
 * @returns A new snapshot.
 */
export function selectWork(shelf: Shelf, work: Work): Shelf {
  return { ...shelf, current: work.id, works: [work, ...shelf.works.filter(w => w.id !== work.id)] }
}

/**
 * Save changed content as a new revision.
 * @param original - Current work or new work with no saved revisions.
 * @param copy - Text selected by its author.
 * @returns The next work. Restoring old text is also a new revision.
 */
export function reviseWork(original: Work, copy: Copy & { media?: string[] }): Work {
  const title = copy.title.trim(), body = copy.body.trim(), tags = copy.tags.trim()
  if (!title || !body) throw Error('请填写标题和正文')
  const old = original.revisions[0]
  const media = 'version' in copy || 'media' in copy ? copy.media : old?.media
  if (old && old.media?.join() === media?.join() && old.title === title && old.body === body && old.tags === tags) return original
  const version = (old?.version ?? 0) + 1
  return { ...original, revisions: [
    { title, body, tags, version, reviewed: false, ...(media ? { media } : {}) }, ...original.revisions.slice(0, 12),
  ] }
}

/** @param work - Saved or fresh work. @returns Platform family, including pre-family profile data. */
export function familyOf(work: Work) {
  return work.origin?.family ?? work.family ?? (work.id.startsWith('sample-') ? 'sample' : work.id)
}

/**
 * Find the saved draft for a related platform.
 * @param shelf - All works.
 * @param source - Active thread.
 * @param channel - Target channel.
 * @returns The sibling if it exists, regardless of most recently opened works on other topics.
 */
export function variant(shelf: Shelf, source: Work, channel: Channel): Work | undefined {
  return shelf.works.find(w => w.channel === channel && familyOf(w) === familyOf(source))
}

/**
 * Start an uncommitted platform draft from another work.
 * @param source - Active work.
 * @param channel - Destination.
 * @returns An unsaved draft with immutable references and no version history.
 */
export function derivative(source: Work, channel: Channel): { work: Work; text: Copy & { media: string[] } } {
  const { title, body, tags, media, version } = latest(source)
  const work: Work = {
    id: randomUUID(), channel, revisions: [],
    origin: { family: familyOf(source), work: source.id, version },
  }
  return { work, text: { title, body, tags, media: [...media ?? []] } }
}

/** Shift one adjacent pair without revising the work or mutating the draft's array. */
export function reorderMedia(media: string[], index: number, delta: -1 | 1): string[] {
  const other = index + delta
  const a = media[index], b = media[other]
  if (!a || !b) return media
  const next = [...media]
  next[index] = b
  next[other] = a
  return next
}

/**
 * Reorder a media reference within the current version.
 * @param source - Active work.
 * @param index - Selected item.
 * @param delta - One adjacent position.
 * @returns A new version or the unchanged original at either boundary.
 */
export function moveMedia(source: Work, index: number, delta: -1 | 1): Work {
  const before = pagesOf(source)
  const media = reorderMedia(before, index, delta)
  return media === before ? source : reviseWork(source, { ...latest(source), media })
}
