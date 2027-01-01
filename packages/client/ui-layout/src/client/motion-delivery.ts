/** Separate project-local Jianying exports from the director's independently named renders. */
import type { Note } from './draft-journal.ts'
import type { Copy, Work } from './studio-store.ts'

type Link = { cwd?:string; session:string; source:string; version:number; copy:string; order:number }
type Item = Note | Work
type Target = Copy & {
  cwd?:string | undefined
  session:string | undefined
  id:string
  base:string
  version:number
  revision:string
  entries:Note[]
  works:Work[]
  removed:Item[]
}
type Offer = Link & { id:string; file:string }
type Decision = { kind:'conflict' } | { kind:'append'; note:Note & { editorDelivery:Link } } |
  { kind:'existing'; offer:Offer }

const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/u
const movie = /^MediaDesk-([a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12})\.mp4$/u

type Source = Pick<Target,'session'|'cwd'|'id'|'base'|'version'> & {
  channel:string
  draftRevision:string | undefined
}

/** Reuse the specialist's UUID across activation and restart, never across a source edit.
 * @param storage - Project profile. Only identifiers are retained.
 * @param source - Saved edition or the exact staged revision.
 * @param fresh - New UUID for a first read or a changed edition.
 * @returns A ticket for this session and version only.
 */
export function editorTicket(storage:Pick<Storage,'getItem'|'setItem'>,source:Source,fresh:string):string {
  if (!source.session) return fresh
  const name = 'alca.editor.v1.'+JSON.stringify([source.cwd,source.session,source.id])
  const version = JSON.stringify([source.base,source.channel,source.version,source.draftRevision])
  const saved = storage.getItem(name)
  if (saved && saved.slice(36) === version && uuid.test(saved.slice(0,36))) {
    return saved.slice(0,36)
  }
  storage.setItem(name,fresh+version)
  return fresh
}

function hasText(value:unknown):value is string {
  return typeof value === 'string' && value.trim().length > 0
}

function validVersion(value:unknown):value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 1
}

function belongs(link:Link,target:Target) {
  return link.session === target.session && link.source === target.id &&
    link.cwd === target.cwd
}

/** Carry the source reference through editing, saving and reopening a sibling.
 * @param item - Local journal or library entry.
 * @returns Validated optional metadata. Older entries have none.
 */
export function editorFields(item:Item) {
  if (!('editorDelivery' in item) || !item.editorDelivery || typeof item.editorDelivery !== 'object') return {}
  const link = item.editorDelivery as Partial<Link>
  if ((link.cwd !== undefined && !hasText(link.cwd)) ||
      !hasText(link.session) || !hasText(link.source) ||
      !hasText(link.copy) || link.copy.length > 128 ||
      !validVersion(link.version) || !validVersion(link.order)) return {}
  return { editorDelivery:link as Link }
}

function available(target:Target) {
  const drafts = new Map(target.entries.map(note => [note.id,note]))
  return [...drafts.values(),...target.works.filter(work => !drafts.has(work.id))]
}

/** @param target - Current project storage and foreground conversation.
 * @returns Original exports still attached to their own video edition, newest first.
 */
export function editorOffers(target:Target):Offer[] {
  return available(target).flatMap((item) => {
    const link = editorFields(item).editorDelivery
    if (!link || !belongs(link,target) || item.channel !== '抖音') return []
    const media = 'revisions' in item ? item.revisions[0]?.media : item.media
    const file = media?.[0]
    if (!file || media?.length !== 1 || movie.exec(file)?.[1] !== item.id) return []
    return [{ ...link, id:item.id, file }]
  }).sort((a,b) => b.order-a.order)
}

// Removing a sibling must not make an older export current again.
function lastOrder(target:Target) {
  let order = 0
  for (const item of [...target.entries,...target.works,...target.removed]) {
    const link = editorFields(item).editorDelivery
    if (link && belongs(link,target)) order = Math.max(order,link.order)
  }
  return order
}

/** @param video - Saved or staged video edition.
 * @param target - Foreground project and original conversation.
 * @returns Whether this is the latest attached export for its source.
 */
export function currentEditorVideo(video:Item,target:Target) {
  const link = editorFields(video).editorDelivery
  if (!link) return false
  const source = { ...target,id:link.source }
  if (!belongs(link,source)) return false
  return link.order === lastOrder(source) && editorOffers(source)[0]?.id === video.id
}

/** @param video - Saved edition the author opened for platform preparation.
 * @param target - Latest profile snapshot, including any intervening staged edits.
 * @returns Whether this same video, text and version may still receive a platform result.
 */
export function canPrepareVideo(video:Work,target:Target) {
  if (target.id !== video.id || target.entries.some(note=>note.id === video.id)) return false
  const live = target.works.find(work=>work.id === video.id)
  const expected = video.revisions[0]
  const actual = live?.revisions[0]
  if (!live || !expected || !actual || !currentEditorVideo(live,target)) return false
  return expected.version === actual.version && expected.title === actual.title &&
    expected.body === actual.body && expected.tags === actual.tags &&
    expected.media?.length === 1 && expected.media[0] === actual.media?.[0]
}

/** Never infer a project from the copy title. Only the specialist uses the export UUID as the job and file stem.
 * @param args - Desktop media offer after the foreground check.
 * @param target - Current Studio ticket, text and project storage.
 * @returns One sibling write, a read-only replay, a refusal, or undefined for ordinary director clips.
 */
export function planEditorDelivery(args:Record<string,unknown>,target:Target):Decision | undefined {
  const conflict = { kind:'conflict' } as const
  const id = typeof args.mediaId === 'string' && movie.exec(args.mediaId)?.[1]
  if (!id || args.id !== target.id || args.revision !== target.revision) return conflict
  const known = [...target.entries,...target.works,...target.removed].some(item => item.id === id)
  if (!known && args.job !== id) return
  if (!hasText(target.session) || !hasText(target.id) || !hasText(target.base) ||
      !hasText(target.revision) || (target.cwd !== undefined && !hasText(target.cwd)) ||
      !validVersion(target.version) || args.sample !== undefined || !hasText(args.title) ||
      args.title.length > 128 || (args.job !== undefined && args.job !== id)) return conflict
  if (known) {
    const offer = editorOffers(target).find(entry => entry.id === id)
    if (!offer || offer.copy !== args.title) return conflict
    return { kind:'existing',offer }
  }
  if (args.auto !== true || args.job !== id) return conflict
  const editorDelivery = { ...(target.cwd !== undefined && { cwd:target.cwd }),
    session:target.session, source:target.id, version:target.version,
    copy:args.title, order:lastOrder(target)+1 }
  return { kind:'append',note:{
    id, base:target.base, family:id, version:target.version, kind:'fresh', channel:'抖音',
    title:target.title.trim() || args.title, body:target.body, tags:target.tags,
    media:['MediaDesk-'+id+'.mp4'], editorDelivery,
  } }
}

const interactive =
  'input, textarea, select, button, summary, [contenteditable=""], [contenteditable=true], [contenteditable=plaintext-only], [role=textbox]'

// A selection can remain in an editor while focus moves to the document body.
function editable(node:Node | null) {
  const element = node?.nodeType === 1 ? node as Element : node?.parentElement
  const host = element?.closest?.('[contenteditable], [role=textbox]')
  return !!host && host.getAttribute('contenteditable') !== 'false'
}

export function deferEditorPreview(active: Element | null, background = false): boolean {
  if (background) return true
  if (!active) return false
  const composer = active.matches('[data-composer-input]')
  const selection = active.ownerDocument?.getSelection()
  if (selection?.rangeCount) {
    for (const node of [selection.anchorNode, selection.focusNode]) {
      if (node && !(composer && active.contains(node)) && editable(node)) return true
    }
  }
  if (!composer) return active.matches(interactive) || editable(active)
  const text = 'value' in active && typeof active.value === 'string' ? active.value : active.textContent
  return !!text
}

/** @param target - Source currently in the editor.
 * @param id - Delivery open in the right pane.
 * @returns The latest unmodified draft only. Saved editions and manual edits are retained.
 */
export function undoableExport(target:Target,id:string) {
  const matches = target.entries.filter(entry=>entry.id === id)
  const note = matches.length === 1 ? matches[0] : undefined
  if (!note || note.kind !== 'fresh' || note.base !== target.base || note.version !== target.version ||
      target.works.some(work=>work.id === id) || !currentEditorVideo(note,target)) return
  const link = editorFields(note).editorDelivery
  if (link && belongs(link,target) && note.title === (target.title.trim() || link.copy) &&
      note.body === target.body && note.tags === target.tags) return note
}

/** @param file - Verified export name from the original delivery.
 * @param read - Read-only project media bridge.
 * @param signal - Cancel on replacement, navigation or unmount.
 * @returns Original file, or no result after cancellation or a bounded wait.
 */
export async function readEditorMovie(file:string,read:(file:string)=>Promise<Blob>,signal:AbortSignal) {
  if (!movie.test(file) || signal.aborted) return
  const stop = Promise.withResolvers<undefined>()
  const cancel = () => stop.resolve(undefined)
  const deadline = setTimeout(cancel,8000)
  signal.addEventListener('abort',cancel,{ once:true })
  try {
    for (const delay of [0,250,750]) {
      if (delay) {
        const wait = Promise.withResolvers<boolean>()
        const timer = setTimeout(()=>wait.resolve(true),delay)
        const resume = await Promise.race([wait.promise,stop.promise])
        clearTimeout(timer)
        if (!resume) return
      }
      if (signal.aborted) return
      try {
        const clip = await Promise.race([read(file),stop.promise])
        if (!clip || signal.aborted) return
        if (clip.size) return clip
      } catch (_readFailed) {
        // The original file may still be flushing. No retry can submit a new export.
      }
    }
  } finally {
    signal.removeEventListener('abort',cancel)
    clearTimeout(deadline)
  }
}
