import { CreatorIntent } from './CreatorIntent.tsx'
import { EditionDesk } from './EditionDesk.tsx'
import { undoableExport, editorTicket, deferEditorPreview, canPrepareVideo, editorFields, editorOffers, planEditorDelivery } from './motion-delivery.ts'
import { editorLabels, editorPrompt } from './EditorHandoff.ts'
import { PhotoHandoffPanel } from './PhotoHandoffPanel.tsx'
import { EditorHandoffPanel } from './EditorHandoffPanel.tsx'
import { EditorHandoffVideo } from './EditorHandoffVideo.tsx'
import { MotionPreview } from './MotionPreview.tsx'
import { useFirstDraft } from './FirstDraft.tsx'
import { useRenumber } from './Renumber.tsx'
import { Reel,type ReelInfo } from './Reel.tsx'
import { available as canMakeReel } from './reel-plan.ts'
import './reel.css'
import { CoverRecovery, type RestorePort } from './CoverRecovery.tsx'
/** Local studio. The conversation is a sibling, so browsing never moves its editor. */
import { canResumeNote, emptyJournal, readJournal, restoreAttachments, writeJournal, type Note, type Snapshot } from './draft-journal.ts'
import { collectStyle } from './style-notebook.ts'
import { DraftShelf, WorkLibrary } from './WorkLibrary.tsx'
import { useStudioEvent } from './useStudioEvent.ts'
import { familyOf, latest } from './studio-store.ts'
import { randomUUID } from '@deepseek-ai/dsh-util-crypto'
import { useConversationPosts } from './useConversationPosts.ts'
import { CreatorSites, Publish } from './Publish.tsx'
import { TopicPair } from './TopicPair.tsx'
import { StudioIcon } from './StudioIcon.tsx'
import { RemovedTasks } from './ProjectNotes.tsx'
import { planStudio, projectDraft } from './studio-actions.ts'
import { renderCard } from './render-card.ts'
import { rememberCard } from './card-edit.ts'
import { EventDesk } from './EventDesk.tsx'
import { media as eventMedia } from './studio-media.ts'
import { ImageBatch, encodeStudioPhoto } from './ImageBatch.tsx'
import type { StudioTextEditor } from './studio-contract.ts'
import { StudioRequests, useStudioSession } from './StudioRequests.tsx'
import { Agenda } from './CreatorAgenda.tsx'
import { MediaEditor, type MediaControl } from './MediaEditor.tsx'
import { movieCopy, saveAdjustment } from './media-render.ts'
import { MediaAdjustment } from './MediaAdjustment.tsx'
import { requestMedia } from './studio-media-request.ts'
import { useMediaAdjustment } from './useMediaAdjustment.ts'
import mediaCss from './MediaAdjustment.module.css'
import { MediaPreview } from './MediaPreview.tsx'
import { CreatorContext, type ToolRun } from './StudioCompanion.tsx'
import { usePreferences, resolveTool } from './creator-tools.ts'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { AppFrameProps } from './AppFrame.tsx'
import { accountLabel, replaceAt, workTarget, matchesTarget, type WorkTarget, derivative, moveMedia, pagesOf, reorderMedia, variant, examples, persist, platforms, mainChannels, moreChannels, readShelf, reviseWork, selectWork, type Channel, type Copy, type Work } from './studio-store.ts'
import { galleryFor, sample } from './studio-gallery.ts'
import css from './MediaDesk.module.css'
import ui from './Studio.module.css'

// Local storage has already accepted the journal. Ask Electron to drain its disk
// queue without delaying keystrokes or turning a disconnected bridge into a failed edit.
function useJournalFlush() {
  const timer = useRef<number | undefined>(undefined)
  const flush = useCallback(async () => {
    window.clearTimeout(timer.current)
    timer.current = undefined
    try {
      const project = (window as Window & { mediaDeskProjects?: (args:object) => Promise<unknown> }).mediaDeskProjects
      await project?.({ op:'flush' })
    } catch { /* A closing bridge must not roll back the local journal. */ }
  },[])
  useEffect(() => {
    const drain = () => { if (timer.current !== undefined) void flush() }
    window.addEventListener('pagehide',drain)
    window.addEventListener('beforeunload',drain)
    return () => {
      window.removeEventListener('pagehide',drain)
      window.removeEventListener('beforeunload',drain)
      drain()
    }
  },[flush])
  return (typing:boolean) => {
    if (!('mediaDeskProjects' in window)) return
    if (!typing) void flush()
    else timer.current ??= window.setTimeout(() => { void flush() },150)
  }
}

function Gallery({ index, pick, large, enlarge, sample, edit, move }: {
  move: (delta: -1 | 1) => void
  edit: (() => void) | undefined
  sample: ReturnType<typeof galleryFor>
  index: number
  pick: (n: number) => void
  large: boolean
  enlarge: (value: boolean) => void
}) {
  const current = sample[index] ?? sample[0]
  return <div className={css.gallery}>
    <div className={css.canvas}>
      <button type="button" aria-label="上一页" onClick={() => { pick((index + sample.length - 1) % sample.length) }}>‹</button>
      <button type="button" className={css.poster} aria-label={large ? '显示配文' : '放大看图'}
        onClick={() => { enlarge(!large) }}><img src={current[0]} alt={current[1]} /></button>
      <button type="button" aria-label="下一页" onClick={() => { pick((index + 1) % sample.length) }}>›</button>
    </div>
    <div className={css.strip}>{sample.map(([src, title], n) => <button type="button" key={src}
      aria-pressed={index === n} aria-label={'第 ' + String(n + 1) + ' 页'} title={title} onClick={() => { pick(n) }}>
      <img src={src} alt="" /></button>)}</div>
    <div className={[css.count, ui.caption].join(' ')}>{index + 1} / {sample.length}　·　{current[1]}
      {edit && <button type="button" onClick={edit}><StudioIcon name="edit" />编辑此页</button>}
      {!large && <span className={ui.order}>
        <button type="button" disabled={!index} onClick={() => { move(-1) }}>前移</button>
        <button type="button" disabled={index + 1 >= sample.length} onClick={() => { move(1) }}>后移</button>
      </span>}
    </div>
  </div>
}

type DraftSource = Copy & { channel: string }
type Props = {
  page: string
  back: () => void
  agenda: () => void
  materials: () => void
  layout: AppFrameProps
  mediaHidden?: boolean
  running: number
  children: (workspace: ReactNode, source: DraftSource, onDraft: (text: DraftSource) => void,
    studio: { works:number; drafts:number; create:() => void }) => ReactNode
}
type Edit = { work: Work; text: Copy & { media?: string[] }; previous?: string }
function openJournal() {
  try {
    const snapshot = readJournal(localStorage)
    if ([...snapshot.entries, ...snapshot.removed].some(item => !platforms.includes(item.channel))) throw Error()
    return { snapshot, error: '' }
  } catch {
    return { snapshot: emptyJournal(), error: '无法读取临时稿，原数据已保留。请先备份本机资料。' }
  }
}

function resume(saved: Note, base: Work): Edit {
  const note = restoreAttachments(saved,base)
  const { title, body, tags } = note
  const text = { title, body, tags, ...(note.media ? { media:note.media } : {}) }
  if (note.kind === 'fresh' || base.id !== note.base || latest(base).version !== note.version) {
    const id = note.kind === 'fresh' ? note.id : randomUUID()
    const family = note.kind === 'fresh' ? note.family ?? id : id
    const work = { id, family, channel: note.channel, revisions: [], ...editorFields(note) }
    return { work, text }
  }
  if (note.kind === 'current') return { work: base, text }
  const derived = derivative(base, note.channel)
  return { work: { ...derived.work, id: note.id }, text: { ...derived.text, ...text } }
}
function load() {
  try { return { shelf: readShelf(), error: '' } }
  catch { return { shelf: examples(), error: '无法读取本地作品。原数据已保留，请检查存储权限。' } }
}

/**
 * @param props - Current destination and shell integration.
 * @returns Creator documents, version history, and explicit platform handoff.
 */
export function Studio({ page, mediaHidden, back, running, layout, materials, agenda, children }: Props) {
  const picker = useRef<HTMLInputElement>(null)
  const mixedPicker = useRef<HTMLInputElement>(null)
  const moviePicker = useRef<HTMLInputElement>(null)
  const [eventOpen,openEvent]=useState(false)
  const closeEvent=useCallback(()=>{ openEvent(false) },[])
  const eventWrite=useRef(false)
  const [importing,setImporting] = useState(false)
  const importOwner = useRef(false)
  useEffect(() => {
    importOwner.current = true
    return () => { importOwner.current = false }
  },[])
  const [reviewing, review] = useState(false)
  const [comparingText, setComparingText] = useState(false)
  const [receiving,setReceiving] = useState(() => typeof window !== 'undefined' && 'mediaDeskProjects' in window && typeof window.mediaDeskProjects === 'function')
  const { current: session, cwd } = useStudioSession(layout)
  const sessionRunning = layout.useSessions(state => !!session && !!state.byId[session]?.running)
  const [batch, setBatch] = useState<{
    session: typeof session
    cwd: typeof cwd
    files: File[]
    selected: boolean
    stamp: string
    token: string | null
  }>()
  useLayoutEffect(() => {
    if (batch && (batch.session !== session || batch.cwd !== cwd)) setBatch(undefined)
  }, [batch, session, cwd])
  const mediaControl = useRef<MediaControl>(null)
  const platformList = useRef<HTMLDivElement>(null)
  const revealSites = () => {
    const list = platformList.current
    const section = list?.querySelector('[data-creator-sites]')
    if (list && section) list.scrollTop += section.getBoundingClientRect().top - list.getBoundingClientRect().top - 12
  }
  const [handoff, transfer] = useState<{ file: string }>()
  const [initial] = useState(load)
  const [run, execute] = useState<ToolRun>()
  const [proposal, preview] = useState<{ scope: string; id: string; copy: Copy }>()
  const [undo, retain] = useState<{ id: string; version: number }>()
  const { state: tools } = usePreferences()
  const [shelf, setShelf] = useState(initial.shelf)
  const [error, fail] = useState(initial.error)
  const [notice, report] = useState('')
  const [recovery] = useState(openJournal)
  const cache = useRef<Snapshot>(recovery.snapshot)
  const [storageError, warnStorage] = useState(recovery.error)
  const [consent, allowLearning] = useState(false)
  const [draft, setDraft] = useState<Edit | undefined>(() => {
    const { entries, active } = recovery.snapshot
    const note = entries.find(d => d.id === active)
    const base = initial.shelf.works.find(w => w.id === initial.shelf.current)
    if (!note || !base || initial.error) return
    return resume(note, base)
  })
  const [resumed, markResumed] = useState(!!draft)
  const [mode, select] = useState<'view' | 'history' | 'check' | 'publish'>('view')
  const [positions, remember] = useState<Record<string, number>>(recovery.snapshot.positions)
  const [large, enlarge] = useState(false)
  const work = shelf.works.find(w => w.id === shelf.current)
  if (!work) throw Error('无法找到当前作品，请检查本机数据。')
  const current = latest(work)
  const scope = work.id + '/' + work.channel + '/' + String(current.version) + '/' + shelf.stamp
  const pending = proposal?.scope === scope && resolveTool(tools, proposal.id) ? proposal.copy : undefined
  const blocked = !!(recovery.error || initial.error || storageError)
  const prepare = useStudioEvent((args: unknown) => planStudio(args, {
    shelf, journal: cache.current,
    changed: (next, journal, delivered) => {
      setShelf(next)
      if (journal) {
        cache.current = journal
        const active = journal.entries.find(d => d.id === journal.active)
        const base = next.works.find(w => w.id === next.current)
        setDraft(active && base ? resume(active,base) : undefined)
        markResumed(false)
        allowLearning(false)
      }
      preview(undefined); execute(undefined); retain(undefined); select('view'); enlarge(false)
      fail('')
      if (delivered) {
        remember(prev => ({ ...prev,[next.current]:0 }))
        report(delivered.channel + ' · 已保存' + (journal ? '临时稿' : '到本机') + ' · ' + String(delivered.total) + ' 份素材，尚未发布')
        back()
        window.dispatchEvent(new Event('mediadesk:work-ready'))
      } else report(journal ? '临时稿已更新' : '作品库已更新')
    },
  }))
  const recover = (id: string, area: 'creation' | 'works') => {
    if (blocked) return
    try {
      const list = prepare({ area,action:'list' })
      if (!('data' in list) || !Array.isArray(list.data)) throw Error()
      const rows: unknown[] = list.data
      const old = rows.find(row => row && typeof row === 'object' && 'id' in row && row.id === id && 'removed' in row && row.removed)
      if (!old || typeof old !== 'object' || !('revision' in old) || typeof old.revision !== 'string') throw Error()
      const plan = prepare({ area,action:'restore',id,revision:old.revision })
      const result = 'commit' in plan ? plan.commit() : plan
      if (result.ok) report(result.message)
      else fail(result.message)
    } catch { fail('未能恢复，请重新核对当前版本。') }
  }
  const flushJournal = useJournalFlush()
  const track = (entries: Note[], active: string | null, pages = cache.current.positions,
    typing = false, trash = cache.current.removed) => {
    if (recovery.error || initial.error) return false
    // An untouched new editor is local to the open pane. Existing entries must still record erasures.
    const selected = entries.find(entry => entry.id === active)
    if (selected && !canResumeNote(selected) && !cache.current.entries.some(entry => entry.id === active)) return true
    try {
      // A new edit of a saved work can reuse its id. Keep its older removed copy restorable as a separate draft.
      const removed = trash.map(d => entries.some(e => e.id === d.id)
        ? { ...d, id: randomUUID(), kind: 'fresh' as const } : d)
      cache.current = writeJournal(localStorage, cache.current, entries, active, pages, removed)
      flushJournal(typing)
      warnStorage('')
      return true
    } catch {
      warnStorage('暂存失败，可能有其他窗口修改或空间不足。请先复制文字或保存版本。')
      return false
    }
  }
  // Keep selection private to each live conversation. The library and journal remain shared.
  const cursors = useRef(new Map<string, { work:string; active:string|null; index:number }>())
  const owner = useRef<typeof session>(undefined)
  useLayoutEffect(() => {
    if (!session || blocked) return
    const { entries, active, positions:pages } = cache.current
    if (!owner.current || owner.current === session) {
      owner.current = session
      cursors.current.set(session, { work:work.id, active, index:pages[active ?? work.id] ?? 0 })
      return
    }
    const cursor = cursors.current.get(session)
    // An imported draft may have been saved in another conversation while this one was away.
    const saved = shelf.works.find(w => w.id === cursor?.active)
    const base = saved ?? shelf.works.find(w => w.id === cursor?.work) ?? work
    const note = entries.find(d => d.base === base.id && d.id === cursor?.active && canResumeNote(d))
      ?? entries.find(d => d.base === base.id && d.kind === 'current' && d.id === base.id)
    const next = note?.id ?? null
    const id = next ?? base.id
    const index = cursor && (cursor.active ?? cursor.work) === id ? cursor.index : pages[id] ?? 0
    const updated = (pages[id] ?? 0) === index ? pages : { ...pages,[id]:index }
    try {
      const selected = base.id === work.id ? shelf : persist(shelf,selectWork(shelf,base))
      if ((next !== active || updated !== pages) && !track(entries,next,updated)) {
        if (selected !== shelf) setShelf(persist(selected,shelf))
        return
      }
      if (selected !== shelf) setShelf(selected)
      if (updated !== pages) remember(updated)
    } catch (reason) { fail(reason instanceof Error ? reason.message : '切换作品失败'); return }
    if (base.id !== work.id || active !== next || (draft && !active)) {
      setDraft(note ? resume(note,base) : undefined)
      markResumed(!!note)
      allowLearning(false)
    }
    execute(undefined); preview(undefined); retain(undefined); select('view'); enlarge(false); report(''); fail('')
    cursors.current.set(session, { work:base.id, active:next, index })
    owner.current = session
  })
  const record = (editor: Edit, base: Work, pages = cache.current.positions, typing = false) => {
    const { title, body, tags } = editor.text
    const media = editor.text.media ?? editor.work.revisions[0]?.media
    const note: Note = {
      ...editorFields(editor.work),
      ...(media ? { media } : {}),
      id: editor.work.id, base: base.id, version: latest(base).version, channel: editor.work.channel, title, body, tags,
      kind: editor.work.revisions.length ? 'current' : 'fresh',
    }
    if (editor.work.origin && !editor.work.revisions.length) note.kind = 'derived'
    if (note.kind === 'fresh') note.family = familyOf(editor.work)
    const keep = cache.current.entries.filter(d => d.id !== note.id)
    return track([...keep, note], note.id, pages, typing)
  }
  const edit = (editor: Edit, pages = cache.current.positions, typing = false) => {
    record(editor, work, pages, typing)
    markResumed(false)
    setDraft(editor)
  }
  const discard = useStudioEvent(() => {
    const { entries, active } = cache.current
    const remaining = entries.filter(d => d.id !== active)
    // An imported document is independent. Resume the underlying draft before another keystroke can overwrite it.
    const prior = remaining.findLast(d => d.base === work.id && canResumeNote(d) && (d.id === work.id || d.id === draft?.previous))
    if (!track(remaining, prior?.id ?? null) && !recovery.error) return
    allowLearning(false)
    markResumed(!!prior)
    setDraft(prior ? resume(prior, work) : undefined)
    fail(''); report(''); select('view')
  })
  const visibleId = draft?.work.id ?? work.id
  const pick = (n: number, id = visibleId) => {
    const next = { ...positions, [id]: n }
    remember(next)
    if (storageError && draft) record(draft, work, next)
    else track(cache.current.entries, cache.current.active, next)
  }
  const isSample = work.id.startsWith('sample-') && current.version === 1
  const attachments = draft ? draft.text.media ?? draft.work.revisions[0]?.media : current.media
  const files = attachments ?? []
  const artwork = galleryFor(draft?.work ?? work)
  const gallery = attachments === undefined && visibleId.startsWith('sample-')
  const total = gallery ? artwork.length : files.length
  const index = Math.min(positions[visibleId] ?? 0, Math.max(0, total - 1))
  const hasPreview = !!files.length || gallery
  const message = (reason: unknown) => {
    fail(reason instanceof Error && !(reason instanceof DOMException) ? reason.message : '未能写入本机，请保留编辑内容并检查可用空间。')
  }
  const save = (next: Work, text: string, destination: 'view' | 'publish' = 'view') => {
    try {
      const result = persist(shelf, selectWork(shelf, next))
      setShelf(result)
      execute(undefined)
      preview(undefined)
      retain(undefined)
      if (draft) {
        if (consent && draft.work.id === work.id && next.id === work.id && next.channel === work.channel
          && next.edition?.account === work.edition?.account && current.version !== latest(next).version) {
          try { collectStyle(work.id, work.channel, current.body, latest(next).body, work.edition?.account) }
          catch { text += '。风格线索未能保存。' }
        }
        const { entries, active } = cache.current
        if (!track(entries.filter(d => d.id !== active), null)) {
          select('view')
          fail('版本已保存，但暂存记录未能更新。请核对本机记录后重新准备。')
          return false
        }
        setDraft(undefined); markResumed(false); allowLearning(false)
      }
      report(text)
      select(destination)
      fail('')
      enlarge(false)
      back()
      return true
    } catch (reason) { message(reason); return false }
  }
  const saveDraft = (destination: 'view' | 'publish') => {
    if (!draft || comparingText) return
    try { save(reviseWork(draft.work, draft.text), '已保存到本机', destination) }
    catch (reason) { message(reason) }
  }
  const browse = (base: Work, target: Channel) => {
    if (draft && !record(draft, work)) return
    const entries = cache.current.entries
    const prior = entries.find((d) => {
      if (d.channel !== target || !canResumeNote(d)) return false
      // An explicit library selection must never match an import anchored to this saved work.
      if (target === base.channel) return d.kind === 'current' && d.id === base.id && d.base === base.id
      if (d.kind === 'current') return false
      if (d.kind === 'fresh') return (d.family ?? d.id) === familyOf(base)
      const source = shelf.works.find(x => x.id === d.base)
      return !!source && familyOf(source) === familyOf(base)
    })
    const source = prior ? shelf.works.find(x => x.id === prior.base) ?? base : base
    let next: Edit | undefined
    if (prior) next = resume(prior, source)
    else if (target !== base.channel) next = derivative(base, target)
    try {
      if (source.id !== shelf.current) setShelf(persist(shelf, selectWork(shelf, source)))
    } catch (reason) { message(reason); return }
    if (prior) track(entries, prior.id)
    else if (next) {
      if (track(entries, null)) record(next, source)
    } else track(entries, null)
    setDraft(next); markResumed(!!prior); allowLearning(false)
    execute(undefined); preview(undefined); retain(undefined); enlarge(false); select('view'); fail('')
    report(draft && entries.some(d => d.id === draft.work.id && canResumeNote(d)) ? '离开前已在本机暂存，返回可继续。' : '')
    back()
  }
  const choose = (next: Work) => { browse(next, next.channel) }
  const reopen = useStudioEvent((note: Note) => {
    const base = shelf.works.find(w => w.id === note.base)
    if (!base) { fail('原作品已移除，请先恢复作品。'); return }
    if (draft && !record(draft,work)) return
    try {
      if (shelf.current !== base.id) setShelf(persist(shelf,selectWork(shelf,base)))
      if (!track(cache.current.entries,note.id)) return
      setDraft(resume(note,base)); markResumed(canResumeNote(note)); allowLearning(false)
      execute(undefined); preview(undefined); select('view'); enlarge(false); fail(''); report(''); back()
    } catch (reason) { message(reason) }
  })
  const create = (channel: Channel, text: Copy = { title: '', body: '', tags: '' }) => {
    if (navigating) return
    if (draft) {
      if (!record(draft, work) || !track(cache.current.entries, null)) return
    }
    select('view'); preview(undefined); execute(undefined); retain(undefined); allowLearning(false)
    edit({ work: { channel, id: randomUUID(), revisions: [] }, text })
    back(); enlarge(false); fail(''); report('')
  }
  const switchTo = (channel: Channel) => {
    if (channel === (draft?.work.channel ?? work.channel)) return
    if (draft && !draft.work.revisions.length && !draft.work.origin) {
      const existing = variant(shelf, draft.work, channel)
      if (existing) { browse(existing, channel); return }
      if (!record(draft,work)) return
      const family = familyOf(draft.work)
      const saved = cache.current.entries
      const prior = saved.find(d => d.kind === 'fresh' && (d.family ?? d.id) === family && d.channel === channel && canResumeNote(d))
      const next = prior ?? { id:randomUUID(), family, base:work.id, version:current.version, channel, kind:'fresh' as const,
        title:draft.text.title, body:draft.text.body, tags:draft.text.tags, ...(draft.text.media ? { media:[...draft.text.media] } : {}) }
      if (track(prior ? saved : [...saved,next],next.id)) {
        setDraft(resume(next, work)); markResumed(!!prior); allowLearning(false); fail('')
        if (canResumeNote(next)) report(prior ? '已找回这个平台的临时稿。' : '已带入稿件。各平台分别暂存。')
        else report('')
      }
      return
    }
    browse(variant(shelf, work, channel) ?? work, channel)
  }
  const end = () => { execute(undefined); preview(undefined) }
  const text = draft?.text ?? current
  const active = draft?.work.channel ?? work.channel
  const change = (patch: Partial<Copy>) => {
    end()
    const { title, body, tags } = text
    const next = { ...draft, work:draft?.work ?? work, text:{ title,body,tags,...(attachments && { media:attachments }),...patch } }
    edit(next, cache.current.positions, true)
    report(''); fail(''); select('view')
  }
  const publishText = [active === 'X 英文' ? '' : text.title, text.body, text.tags].filter(Boolean).join('\n\n')
  const copy = async () => {
    try { await navigator.clipboard.writeText(publishText); report('已复制到剪贴板') }
    catch { fail('剪贴板不可用，请选中正文手动复制。') }
  }
  const note = error ? <p role="alert" className={ui.error}>{error}</p>
    : notice && <p role="status" className={ui.note}>{notice}</p>
  const beginBatch = useStudioEvent((items: File[], selected: boolean = false) => {
    if (!items.length || batch || reviewing) return
    if (blocked) { back(); fail('请先处理作品或临时稿的存储问题，再添加配图。'); return }
    back()
    setBatch({ session, cwd, files:items, selected, stamp:shelf.stamp, token:cache.current.token })
  })
  useEffect(() => {
    const receive = (event: Event) => {
      if (!(event instanceof CustomEvent)) return
      const detail: unknown = event.detail
      if (!detail || typeof detail !== 'object' || !('files' in detail)) return
      const items = detail.files
      if (Array.isArray(items) && items.every(file => file instanceof File)) beginBatch(items,'selected' in detail && detail.selected === true)
    }
    window.addEventListener('mediadesk:import-files', receive)
    return () => { window.removeEventListener('mediadesk:import-files', receive) }
  }, [beginBatch])
  const append = (ids: string[], summary: string) => {
    const media = [...files,...ids]
    if (blocked || !ids.length || media.length > 12 || media.length !== new Set(media).size) return false
    if (!draft) return save(reviseWork(work, { ...current, media }),summary)
    const next = { ...draft, text:{ ...draft.text, media } }
    if (!record(next,work)) return false
    setDraft(next); markResumed(false); end(); enlarge(false); select('view')
    fail(''); report(summary); back()
    return true
  }
  const cancelBatch = useCallback(() => { setBatch(undefined) }, [])
  const commitBatch = useStudioEvent((ids: string[]) => {
    if (!batch || batch.session !== session || batch.cwd !== cwd
      || batch.stamp !== readShelf().stamp || batch.token !== readJournal(localStorage).token) {
      throw Error('稿件已变化，请重新核对后添加。')
    }
    const summary = '已加入 ' + String(ids.length) + ' 张配图' + (draft ? '，已暂存，请保存版本。' : '，已保存新版本。')
    if (!append(ids,summary)) throw Error('配图未加入稿件，请核对本机存储和版本。')
    setBatch(undefined)
  })
  const add = (file: string) => {
    if (files.includes(file)) { back(); report('这份素材已在作品中。'); return }
    if (files.length >= 12) { back(); fail('单个版本最多保留 12 份素材。'); return }
    if (!append([file], draft ? '副本已加入临时稿，请保存版本。' : '副本已加入新版本')) { back(); fail('副本未加入，请检查本机存储和稿件。') }
  }
  const pages = gallery ? artwork.map(pair => pair[1]) : files.map(file => '导出副本 · ' + (file.split('.').pop()?.toUpperCase() ?? '素材'))
  const invoke = (id: string) => {
    back()
    if (draft) { fail('请先保存或取消正在编辑的内容。'); return }
    preview(undefined); execute({ id, scope }); enlarge(false); select('view'); report(''); fail('')
  }
  const editPage = () => {
    const target = workTarget(shelf, index)
    if (!target || draft || !mediaControl.current) return
    end(); materials()
    mediaControl.current.edit(target)
  }
  const matches = useCallback((target: WorkTarget) => !draft && matchesTarget(shelf, target), [draft, shelf])
  const substitute = (target: WorkTarget, file: string) => {
    const next = replaceAt(shelf, target, file)
    if (draft || !next) { back(); fail('作品已有变化。新副本仍在资料中，请重新选择。'); return false }
    const saved = save(next, '已替换第 ' + String(target.position + 1) + ' 页 · 已保存新版本')
    if (saved) pick(target.position)
    else back()
    return saved
  }
  const selectPage = useStudioEvent(pick)
  const replacePage = useStudioEvent(substitute)
  const attachCopy = useStudioEvent(add)
  const selectTarget = useStudioEvent(choose)
  const createHere = useStudioEvent(() => { create(active) })
  const importDraft = useStudioEvent(({ title, body, tags, channel }: DraftSource, media?: string[]) => {
    if (blocked || batch || reviewing) { back(); fail('请先完成核对或解决暂存问题，再导入文案。'); return }
    const id = randomUUID()
    const note: Note = {
      id, family:id, base: work.id, version: current.version, kind: 'fresh',
      channel: platforms.find(item => item === channel) ?? active, title, body, tags, ...(media?.length ? { media } : {}),
    }
    if (!canResumeNote(note)) return
    if (!track([...cache.current.entries, note], note.id)) { back(); return }
    setDraft({ ...resume(note, work), ...(draft && { previous: draft.work.id }) })
    markResumed(false); allowLearning(false)
    end(); retain(undefined); enlarge(false); select('view'); fail(''); report(''); back()
    return true
  })
  // Project ownership is available at mount, even before a first conversation exists.
  const firstSession = useRef(session)
  useEffect(() => { firstSession.current ??= session }, [session])
  const destination = useStudioEvent(() => ({ session, scope,
    writable: !blocked && !batch && !reviewing && !cache.current.entries.length }))
  useEffect(() => {
    const project = (window as Window & { mediaDeskProjects?: (args: object) => Promise<unknown> }).mediaDeskProjects
    if (!project) return
    let live = true
    const start = destination()
    const writable = () => {
      const now = destination()
      return live && start.writable && now.writable && start.scope === now.scope && firstSession.current === now.session
    }
    const mount = async () => {
      const media: string[] = []
      let imported = false
      try {
        const seed = await project({ op: 'initialDraft' })
        if (!seed || !writable()) return
        const draft = projectDraft(seed)
        if (!draft) return
        const cards = draft.cards ?? []
        for (const [index, card] of cards.entries()) {
          const image = await renderCard(card, index, cards.length)
          const bytes = new Uint8Array(await image.arrayBuffer())
          if (!writable()) return
          const result = await project({ op: 'seedImage', index, bytes })
          if (!writable() || !result || typeof result !== 'object' || !('ok' in result) || result.ok !== true
            || !('file' in result) || typeof result.file !== 'string' || !/^MediaDesk-[a-f0-9-]{36}\.png$/.test(result.file)
            || media.includes(result.file)) return
          await rememberCard(image)
          if (!writable()) return
          media.push(result.file)
        }
        imported = importDraft(draft, media) === true
      } finally {
        if (live) {
          setReceiving(false)
          await project({ op: 'mounted', imported, media: imported ? media : [] })
        }
      }
    }
    void mount().catch(() => { if (live) fail('项目载入中断，请重试。') })
    return () => { live = false }
  }, [destination, importDraft])
  const fromText = useStudioEvent((copy: Copy) => { importDraft({ ...copy, channel: active }) })
  const useInEditor = useCallback((file: string) => { transfer({ file }) }, [])
  const exitPanel = useCallback(() => { enlarge(false); select('view') }, [])
  const move = useStudioEvent((delta: -1 | 1) => {
    if (draft) {
      const media = reorderMedia(gallery ? pagesOf(work) : files, index, delta)
      const next = { ...positions, [visibleId]: index + delta }
      edit({ ...draft, text: { ...draft.text, media } }, next)
      remember(next)
    } else if (save(moveMedia(work, index, delta), '已调整素材顺序，另存为新版本')) pick(index + delta)
  })
  const ordered = gallery ? pagesOf(draft?.work ?? work) : files
  const journalToken = cache.current.token
  const currentMediaOwner = useStudioEvent(() => JSON.stringify([session,cwd,page,visibleId,mode,mediaHidden,index]))
  const eventOwner=useStudioEvent(()=>eventOpen && !mediaHidden && page==='创作' && importOwner.current)
  const eventDraft=useStudioEvent(async(channel:'小红书'|'抖音'|'公众号',title:string,body:string,photos:File[],movie?:File)=>{
    if(eventWrite.current||importing||blocked||batch||reviewing||!eventOwner())throw Error('请回到活动制作台后再试。')
    if(photos.length>12 || (photos.length && movie))throw Error('请选择一条视频或最多 12 张图。')
    eventWrite.current=true
    const owner=currentMediaOwner()
    const verify=()=>{
      if(!eventOwner()||owner!==currentMediaOwner()||readShelf().stamp!==shelf.stamp||readJournal(localStorage).token!==journalToken){
        throw Error('项目或稿件已变更，未写入。请回到原活动重试。')
      }
    }
    try{
      verify()
      const ids:string[]=[]
      if(movie)ids.push(await movieCopy(movie))
      for(const photo of photos){
        const bytes=await encodeStudioPhoto(photo)
        verify()
        const result=await eventMedia({ op:'image',bytes })
        if(!result.file)throw Error('配图未导入，请检查后重试。')
        ids.push(result.file)
      }
      verify()
      if(!importDraft({ channel,title,body,tags:'' },ids))throw Error('未保存新稿，请检查暂存空间。')
      openEvent(false)
    }finally{eventWrite.current=false}
  })
  const startMovie = useStudioEvent(async (file:File,existing?:string) => {
    if (importing || batch || reviewing || mediaHidden || blocked) return
    const owner = currentMediaOwner()
    setImporting(true)
    fail('')
    try {
      const movie = await movieCopy(file,existing)
      if (!importOwner.current) return
      if (owner !== currentMediaOwner() || readShelf().stamp !== shelf.stamp || readJournal(localStorage).token !== journalToken) {
        throw Error('已切换稿件或编辑内容，视频副本保留在资料中')
      }
      const title = file.name.replace(/\.[^.]*$/,'').slice(0,120)
      importDraft({ channel:active, title, body:'', tags:'' },[movie])
    } catch (reason) { message(reason) }
    finally { setImporting(false) }
  })
  const importMedia = useStudioEvent((items:File[]) => {
    if (items.some(file => /\.(?:mp4|mov|m4v)$/i.test(file.name))) {
      if (items.length !== 1 || !items[0]) { fail('一次只能导入一条视频，请单独选择视频'); return }
      void startMovie(items[0])
    } else beginBatch(items)
  })
  const editing = page === '创作' && (mode === 'view' || mode === 'publish') && !batch && !reviewing && !pending && !receiving
  const visibleMedia = editing && mode === 'view'
  const enabled = editing && !mediaHidden && !blocked && !importing
  // A project can return with its renderer still mounted and identical editor state.
  const [activation,renew] = useState(0)
  useLayoutEffect(() => {
    const invalidate = () => { renew(value => value+1) }
    window.addEventListener('mediadesk:projects-changed',invalidate)
    return () => { window.removeEventListener('mediadesk:projects-changed',invalidate) }
  },[])
  const editorScope = JSON.stringify([session,cwd,activation,work.id,current.version,visibleId,active])
  const order = JSON.stringify(ordered)
  const revision = useMemo(() => randomUUID(),[editorScope,scope,index,order,enabled])
  const [removal,rememberRemoval] = useState<{ scope:string; after:string; position:number; file:string }>()
  const canRestore = removal && removal.scope === editorScope && removal.after === order && draft
  const currentDraft = useCallback(() => cache.current.token === journalToken && readShelf().stamp === shelf.stamp
    && readJournal(localStorage).token === journalToken,[journalToken,shelf.stamp])

  // Only the latest mounted editor can snapshot the author's intervening changes.
  const applyText = useStudioEvent((patch:Partial<Copy>) => {
    if (!enabled) return false
    try {
      if (!currentDraft()) return false
      const { title,body,tags } = text
      const next:Edit = { ...draft,work:draft?.work ?? work,
        text:{ title,body,tags,...(attachments && { media:attachments }),...patch } }
      if (!record(next,work)) return false
      setDraft(next)
      markResumed(false)
      end()
      select('view')
      enlarge(false)
      fail('')
      report('')
      return true
    } catch { return false }
  })
  const textEditor:StudioTextEditor = { id:visibleId,scope:editorScope,text,apply:applyText }
  const textProps = enabled ? { textEditor } : {}

  const writeMedia = useCallback((media:string[],position:number) => {
    const nextPositions = { ...positions,[visibleId]:Math.max(0,Math.min(position,media.length-1)) }
    const { title,body,tags } = text
    const next:Edit = { ...draft, work:draft?.work ?? work, text:{ title,body,tags,media } }
    if (!record(next,work,nextPositions)) throw Error('暂存失败，请检查可用空间')
    remember(nextPositions)
    setDraft(next)
    markResumed(false)
    end()
    select('view')
    fail('')
    report('已更新暂存稿，原件和已保存版本保持不变')
  },[positions,visibleId,text,draft,work,record,remember,setDraft,markResumed,end,select,fail,report])
  const replaceMedia = useStudioEvent((position:number,file:string|undefined,output?:Parameters<typeof saveAdjustment>[0]) => {
    const original = ordered[position]
    if (!original || !enabled || !currentDraft()) throw Error('作品或暂存稿已变化，请重新打开后再试')
    const media = [...ordered]
    if (file) media[position] = file
    else media.splice(position,1)
    if (output) saveAdjustment(output)
    writeMedia(media,position)
    if (!file) {
      rememberRemoval({ scope:editorScope,after:JSON.stringify(media),position,file:original })
      report('已从暂存稿移除第 ' + String(position+1) + ' 张，原件保留。')
    } else rememberRemoval(undefined)
  })
  const restoreRemoved = useStudioEvent(() => {
    if (!canRestore || !enabled) return
    try {
      if (!currentDraft()) throw Error('稿件已变化，请重新打开后核对')
      const media = [...ordered]
      media.splice(removal.position,0,removal.file)
      writeMedia(media,removal.position)
      rememberRemoval(undefined)
      report('已撤销移除，文字保持不变。')
    } catch (reason) { message(reason) }
  })
  const [motion,offer]=useState<{
    file:string
    title:string
    scope:string
    draftId?:string | undefined
    editor?:boolean
    weak:string
    bright:string
    dark:string
    sample?:number | undefined
  }>()
  const [dismissed,dismiss]=useState(0)
  const adjustment = useMediaAdjustment({
    scope:editorScope,
    sessionId:session, files:receiving ? [] : ordered, index, pick:selectPage,
    enabled:enabled&&!motion, revision,
    openPicker:() => { mixedPicker.current?.click() },
    replace:replaceMedia,
  })
  const recoveryPort = useRef<RestorePort | null>(null)
  const prepareRequest = useStudioEvent((args:unknown) => {
    if (receiving) return { ok:false,code:'busy',message:'正在接收首稿，请稍后重新读取。' }
    if (!args || typeof args !== 'object' || !('area' in args) || args.area !== 'media') return prepare(args)
    if (storageError) return { ok:false,code:'storage',message:'暂存不可用，无法核实修改。请检查本机空间和右侧暂存状态，勿重复提交。' }
    // The write is already journaled but React may not have committed the new view yet.
    // Only a read may wait for that exact foreground draft. Never send stale metadata.
    if (enabled && 'action' in args && args.action === 'get' && Object.keys(args).length === 2 &&
        cache.current.token !== journalToken && cache.current.active === visibleId &&
        readShelf().stamp === shelf.stamp && readJournal(localStorage).token === cache.current.token) {
      return { ok:true,message:'正在同步当前暂存稿。',data:{ id:visibleId,status:'applying' } }
    }
    if (!enabled || !currentDraft()) {
      return { ok:false,code:'conflict',message:'当前稿件不可用，请返回创作后重新读取。' }
    }
    const request = args as Record<string,unknown>
    const motionRequest = request.action === 'motion' || request.action === 'motionProgress'
    const toolArgs:Record<string,unknown> = motionRequest && matchesGrant(request.revision) ? { ...request,revision:ticket } : request
    if (toolArgs.action === 'motionProgress') {
      const { job,stage,progress,shot,total }=toolArgs
      if (!canStage || toolArgs.id!==visibleId || toolArgs.revision!==ticket ||
          typeof job!=='string' || typeof progress!=='number' || typeof shot!=='number' || typeof total!=='number' ||
          (meter?.scope===ticket && (meter.job===job ? meter.progress>progress : progress!==0))) {
        return { ok:false,code:'conflict',message:'不在当前任务。' }
      }
      setMeter(stage==='running'||stage==='failed'?{ job,progress,shot,total,scope:ticket,failed:stage==='failed' }:undefined)
      return { ok:true,message:'进度已更新。' }
    }
    if (toolArgs.action === 'motion' && canStage) {
      const plan = planEditorDelivery(toolArgs,deliveryTarget)
      if (plan?.kind === 'conflict') {
        return { ok:false,code:'conflict',message:editorLabels.conflict }
      }
      if (plan) {
        if (plan.kind === 'append') {
          if (!track([...cache.current.entries,plan.note],cache.current.active)) {
            return { ok:false,code:'storage',message:editorLabels.storage }
          }
        }
        const id = plan.kind === 'append' ? plan.note.id : plan.offer.id
        const returning = toolArgs.auto === true && grant.current?.key !== ticket
        const defer = deferEditorPreview(document.activeElement,document.hidden || !document.hasFocus() || returning)
        if (plan.kind === 'append' && previewMotion) {
          offer({ ...previewMotion,scope:motionScope() })
        } else if (plan.kind === 'append' && defer) {
          dismiss(n=>n+1)
          report(editorLabels.saved)
        } else if (!defer && (plan.kind === 'append' || !toolArgs.auto)) openExport(id)
        return { ok:true,message:editorLabels.offered,data:{ status:'offered' } }
      }
    }
    if (toolArgs.action === 'motion') {
      if (!canStage || toolArgs.id !== visibleId || toolArgs.revision !== ticket ||
          typeof toolArgs.mediaId !== 'string' || !/^MediaDesk-[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}\.mp4$/u.test(toolArgs.mediaId)
          || typeof toolArgs.title !== 'string' || !toolArgs.title.trim() || toolArgs.title.length > 128) {
        return { ok:false,code:'conflict',message:'右侧已切换，视频仍在项目文件中。' }
      }
      setMeter(undefined)
      const file = toolArgs.mediaId
      let saved = cache.current.entries.find(note => note.kind === 'fresh' &&
        note.media?.length === 1 && note.media[0] === file)
      if (!saved && toolArgs.auto === true && !toolArgs.sample && typeof toolArgs.job === 'string') {
        // Write a sibling without changing the author's current editor or its undo history.
        const id = randomUUID()
        saved = { id, family:id, base:work.id, version:current.version, kind:'fresh',
          title:toolArgs.title, channel:active, body:'', tags:'', media:[file] }
        if (!canResumeNote(saved) || !track([...cache.current.entries, saved], cache.current.active)) {
          return { ok:false,code:'storage',message:'未能暂存，成片仍在项目文件中。' }
        }
      }
      offer({ file, title:toolArgs.title, scope:motionScope(), draftId:saved?.id, sample:typeof toolArgs.sample==='number'?toolArgs.sample:undefined, dark:typeof toolArgs.dark==='string'?toolArgs.dark:'', bright:typeof toolArgs.bright==='string'?toolArgs.bright:'', weak:typeof toolArgs.weak==='string'?toolArgs.weak:'' })
      return { ok:true,message:saved?'已暂存独立视频稿，原稿保持不变。':'已送至当前工作区，原稿保持不变。',data:{ status:'offered' } }
    }
    if(previewMotion){
      const message=previewMotion.editor
        ? editorLabels.preview
        : '当前正在预览动态视频。剪辑请用视频助手，返回原稿后可以继续编辑原素材。'
      if(toolArgs.action!=='get'||Object.keys(toolArgs).length!==2)return { ok:false,code:'conflict',message }
      return { ok:true,message,data:{
        id:visibleId,revision:ticket,draftKey:readTicket(),title:previewMotion.title,channel:active,
        source:'motion',status:'preview',selected:1,mediaCount:1,media:[previewMotion.file],
        ...(!previewMotion.editor && { clipCode:previewMotion.file.slice(10,18) }),
        sample:!!previewMotion.sample,handoff:[],reelUnavailable:true,message,
      } }
    }
    const batchResult=renumber.dispatch(toolArgs)
    if(batchResult)return batchResult
    if(toolArgs.action==='create'){
      const reel = reelPort.current
      const times = reelTimes(toolArgs.instruction,ordered.length,reel?.durations)
      if(!times || !canExport || !!reel!==showing || reel && reel.status!=='preview' ||
         toolArgs.id!==visibleId || toolArgs.mediaId!==ordered[0] ||
         Object.keys(args).length!==6 || toolArgs.revision!==(reel?.token??opener)){
        return { ok:false,code:'conflict',message:'图组或节奏已变化，请保留当前预览。' }
      }
      setMovieScope({ scope:revision,key:showing?movieScope.key:randomUUID(),initial:times,origin:reel?.token??opener })
      return { ok:true,message:'正在准备短片预览，未导出。',data:{ status:'applying' } }
    }
    const recovery = recoveryPort.current?.dispatch(toolArgs)
    if (recovery) return recovery
    const response = requestMedia(args, {
      id: visibleId, revision: adjustment.toolRevision, media: ordered, title: text.title, channel: active, draft: !!draft,
    }, adjustment)
    const result = recoveryPort.current?.dispatch(toolArgs,response) ?? response
    if (result.ok && toolArgs.action==='get' && result.data && typeof result.data==='object'){
      return { ...result,data:{ ...result.data,...renumber.read(),...(canStage?{ draftKey:readTicket() }:{}),
        ...(canExport && !renumber.busy ? { reelKey:opener,reel:reelPort.current??undefined } : { reelUnavailable:true }) } }
    }
    if (result.ok && 'action' in args && args.action === 'update') {
      select('view')
      enlarge(false)
    }
    return result
  })
  const inEditor = adjustment.supported && (mode === 'view' && !pending)
  const locked = importing || (inEditor && adjustment.locked)
  const [movieScope,setMovieScope] = useState<{ scope:string;key:string;initial:number[];origin:string }>()
  const reelPort=useRef<ReelInfo|null>(null)
  const opener=useMemo(()=>randomUUID(),[movieScope,revision,adjustment.toolRevision])
  const canExport = enabled && visibleMedia && !large && !locked && !adjustment.preview && canMakeReel(ordered)
  const showing = canExport && movieScope?.scope===revision
  const renumber=useRenumber({ scope:editorScope,
    owner:JSON.stringify([cwd,work.id,current.version,visibleId,active,work.edition?.account]),
    files:ordered,position:index,id:visibleId,revision:adjustment.toolRevision,
    enabled:enabled&&visibleMedia&&!large&&!locked&&!adjustment.preview&&!adjustment.requested&&!adjustment.busy&&!showing,
    current:currentDraft,write:(files,i)=>{writeMedia(files,i);report('')} })
  const selectedPhoto = ordered[index]
  const canStage=enabled&&visibleMedia&&!large&&!locked&&!adjustment.preview&&!adjustment.requested&&!adjustment.busy&&
    !showing&&!renumber.busy&&!comparingText
  const [meter,setMeter]=useState<{ job:string;progress:number;shot:number;total:number;scope:string;failed:boolean }>()
  useEffect(()=>{
    if(!meter)return
    const timer=setTimeout(() => { setMeter(current=>current===meter?undefined:current) },meter.failed?12000:180000)
    return () => { clearTimeout(timer) }
  },[meter])
  const ticket=useMemo(()=>randomUUID(),[editorScope,adjustment.toolRevision,journalToken,canStage,shelf.stamp,dismissed])
  // Reopening an unchanged source can recover an accepted export. A fresh foreground
  // read still has to bind that durable UUID to the current live editor.
  const grant = useRef<{ live:string;key:string } | undefined>(undefined)
  const readTicket = () => {
    if (grant.current?.live === ticket) return grant.current.key
    const key = editorTicket(localStorage,{
      session,cwd,id:visibleId,base:work.id,channel:active,version:current.version,
      draftRevision:draft ? cache.current.revision : undefined,
    },ticket)
    grant.current = { live:ticket,key }
    return key
  }
  function matchesGrant(key:unknown) {
    return grant.current?.live === ticket && grant.current.key === key
  }
  const deliveryTarget = {
    session,cwd, id:visibleId, revision:ticket, base:work.id, version:current.version,
    title:text.title, body:text.body, tags:text.tags,
    entries:cache.current.entries, works:shelf.works, removed:[...cache.current.removed,...(shelf.removed ?? [])],
  }
  const exportsForWork = useMemo(()=>editorOffers(deliveryTarget),
    [session,cwd,visibleId,journalToken,shelf.works])
  const linked = editorFields(draft?.work ?? work).editorDelivery
  const editorMovie = linked && active === '抖音'
  const newest = exportsForWork[0]
  function openExport(id:string) {
    const item = editorOffers({ ...deliveryTarget,entries:cache.current.entries }).find(row=>row.id===id)
    if (!item) return
    offer({ file:item.file, title:item.copy, scope:motionScope(), draftId:id, editor:true, weak:'', dark:'', bright:'' })
  }
  // Validate incoming messages against the original ticket, then bind the preview
  // to the post-write revision. Any subsequent edit or navigation invalidates it.
  function motionScope() {
    return JSON.stringify([editorScope,adjustment.toolRevision,cache.current.revision,shelf.stamp,dismissed])
  }
  const previewMotion = motion?.scope === motionScope() && canStage ? motion : undefined
  useLayoutEffect(()=>{
    if(motion&&!previewMotion)offer(undefined)
  },[motion,previewMotion])
  const exportIndex = previewMotion?.editor ? exportsForWork.findIndex(item=>item.id===previewMotion.draftId) : -1
  const viewed = exportsForWork[exportIndex]
  const earlier = exportIndex >= 0 ? exportsForWork[exportIndex+1] : undefined
  const [undoNotice,setUndoNotice] = useState<{ file:string;message:string }>()
  const closeMotion = useStudioEvent(()=>{offer(undefined);setUndoNotice(undefined);dismiss(n=>n+1)})
  const removable = viewed && undoableExport(deliveryTarget,viewed.id)
  const undoDelivery = useStudioEvent(()=>{
    if (!removable) return
    try {
      if (!currentDraft()) { fail(editorLabels.conflict); return }
    } catch { fail(editorLabels.storage); return }
    const { entries,active,positions,removed } = cache.current
    if (!track(entries.filter(item=>item.id !== removable.id),active,positions,false,[...removed,removable])) return
    closeMotion()
    report(editorLabels.undone)
  })
  const closeReel = useStudioEvent(() => { setMovieScope(undefined) })
  const clipCode = previewMotion?.file.slice(10,18)
  const renderExcerpt = useCallback((first:number,last:number)=>layout.renderSlot('shell.prompt',{
    label:'交给小雀',
    prompt:'请截取视频（片号 '+(clipCode ?? '当前片段')+'）第 '+String(first)+' 帧到第 '+String(last)+' 帧，结束帧不含在内。另存为新片段，保留原稿。',
    completed:(ok) => { report(ok?'选段已填入对话，发送后另存。':'请保留选段，稍后重试。') },
  }),[layout,clipCode,report])
  const stageMotion = useStudioEvent((file:string) => {
    if (!previewMotion || previewMotion.file !== file || !currentDraft()) return false
    if (previewMotion.draftId) {
      const note = cache.current.entries.find(entry => entry.id === previewMotion.draftId)
      if (!note && previewMotion.editor) {
        const saved = shelf.works.find(item=>item.id===previewMotion.draftId)
        if (!saved || latest(saved).media?.[0] !== file) return false
        choose(saved)
        offer(undefined)
        return true
      }
      if (!note) return false
      reopen(note)
      if (cache.current.active !== note.id) return false
    } else if (!importDraft({ title:previewMotion.title, body:'', tags:'', channel:active }, [file])) return false
    offer(undefined)
    return true
  })
  const firstDraft=useFirstDraft({ id:visibleId,ticket,enabled:canStage,channel:active,token:journalToken,
    current:currentDraft,discard,
    duplicate:copy=>cache.current.entries.some(d=>d.channel===copy.channel&&d.title.trim()===copy.title.trim()),
    accept:({ title,body,tags,channel },files)=>{
      if(!importDraft({ title,body,tags,channel },files)||!cache.current.active)return
      return { id:cache.current.active,token:cache.current.token }
    } })
  const hasDraftContent = !!draft && cache.current.entries.some(n => n.id === visibleId && canResumeNote(n))
  const navigating = blocked || locked || !!adjustment.preview || comparingText || receiving || !!batch || reviewing
  const posts = useConversationPosts(session ?? owner.current,
    page === '创作' && !receiving && !blocked && (!owner.current || owner.current === session)
      && (draft ? hasDraftContent : !isSample) ? visibleId : undefined, shelf.works, cache.current.entries)
  const previous = posts.find(item => item.id !== visibleId)
  const openTopic = useStudioEvent((id: string) => {
    if (navigating || visibleId === id) return
    const note = cache.current.entries.find(item => item.id === id)
    const target = shelf.works.find(item => item.id === (note?.base ?? id))
    if (!target || (note && note.kind !== 'fresh' && latest(target).version !== note.version)) {
      fail('稿件的来源或版本已变化，请从暂存作品或作品库核对。')
      return
    }
    if (note) reopen(note)
    else choose(target)
  })
  const remove = (file:string) => {
    const media = files.filter(item => item !== file)
    if (draft) {
      const next = { ...draft,text:{ ...draft.text,media } }
      if (!record(next,work)) return
      setDraft(next)
    } else if (!save(reviseWork(work, { ...current, media }), '已从新版本移除，副本仍在资料中')) return
    pick(Math.max(0, Math.min(index, media.length-1)))
  }
  const selected = ordered[adjustment.index]
  useLayoutEffect(() => {
    if (large && !/\.(jpg|png)$/i.test(selected ?? '')) enlarge(false)
  },[large,selected])
  const movieTitle = inEditor && selected?.endsWith('.mp4')
  const setTitle = useStudioEvent((title:string) => { change({ title }) })
  const removeSelected = useStudioEvent(() => { if (selected) remove(selected) })
  const editMovie = useStudioEvent((file:File,existing?:string) => { void startMovie(file,existing) })
  const visual = inEditor ? <MediaAdjustment state={adjustment} files={ordered} title={text.title} setTitle={setTitle}
    index={adjustment.index} pick={selectPage} move={move} large={large} enlarge={enlarge} sample={gallery}
    edit={draft ? undefined : editPage}
    remove={gallery || !selected ? undefined : removeSelected}/> : <>
    {!!files.length && <MediaPreview layout={layout} large={large} enlarge={enlarge} files={files}
      index={index} pick={selectPage} move={move} {...(draft ? {} : { edit:editPage, remove })} />}
    {gallery && <Gallery edit={draft ? undefined : editPage} sample={artwork} index={index}
      pick={selectPage} move={move} large={large} enlarge={enlarge} />}
  </>
  const album = !!files.length && files.every(item => /\.(?:png|jpg)$/i.test(item))
  const pin = (draft?.work ?? work).edition
  const openEdition = useStudioEvent((next: Work) => { browse(next, next.channel) })
  const createEdition = useStudioEvent((next: Work) => save(next, '已建立独立账号稿，原稿保留。'))
  const appendExercise = useStudioEvent((next: Work) => save(next, '已将补充内容加入新版本。'))
  const editorStatus = () => {
    if (draft) {
      if (storageError) return '尚未暂存'
      if (resumed) return '已恢复上次暂存的修改'
      return cache.current.active === draft.work.id ? '已在本机暂存' : '新建作品'
    }
    if (album) return active + ' · 图文'
    return isSample ? '示例作品 · 配文' : '发布文案'
  }
  const extra = moreChannels.find(channel => channel === active)
  const saveControls = <div className={ui.line}>
    <button type="button" disabled={locked} onClick={discard}>取消</button>
    <button type="button" disabled={locked || comparingText} onClick={() => { saveDraft('view') }}>保存版本</button>
    <button type="button" className={ui.primary} disabled={locked || comparingText} onClick={() => { saveDraft('publish') }}>保存并准备</button>
  </div>
  const checkControl = <button type="button" aria-pressed={mode === 'check'} aria-label="发布前检查" disabled={locked}
    onClick={() => { select(mode === 'check' ? 'view' : 'check') }}><StudioIcon name="check" />检查</button>
  const versionControls = <div className={ui.line}>
    <button type="button" disabled={locked} onClick={() => { select('history'); report('') }}><StudioIcon name="history" />版本 {current.version}</button>
    {inEditor && checkControl}
    <button type="button" className={ui.primary} disabled={locked || comparingText} onClick={() => { select('publish'); report('') }}>发布准备</button>
  </div>
  const prepareCurrent = useStudioEvent(() => {
    back()
    if (draft) saveDraft('publish')
    else { select('publish'); report('') }
  })
  const retireVideo = useStudioEvent(()=>{
    exitPanel()
    report(editorLabels.stale)
  })
  const currentVideo = useStudioEvent(()=>{
    const library = readShelf()
    const journal = readJournal(localStorage)
    return canPrepareVideo(work,{
      ...deliveryTarget,id:library.current,entries:journal.entries,works:library.works,
      removed:[...journal.removed,...(library.removed ?? [])],
    })
  })
  const preparation = () => {
    if (!editorMovie) return <Publish key={editorScope} work={work} stamp={shelf.stamp} journalToken={journalToken}
      exit={exitPanel} materials={materials} />
    if (!enabled || !canPrepareVideo(work,deliveryTarget)) return <div className={ui.check}>
      <p role="alert">{editorLabels.stale}</p>
      <button type="button" onClick={exitPanel}>{editorLabels.back}</button>
    </div>
    return <EditorHandoffVideo key={editorScope} work={work} stamp={editorScope}
      current={currentVideo} exit={exitPanel} retire={retireVideo}/>
  }
  const workspace = () => {
    if(eventOpen&&page==='创作'){
      const key=JSON.stringify([cwd,session])
      return <div style={{ gridRow:'1 / -1',height:'100%',minHeight:0,minWidth:0,overflow:'auto' }}>
        <EventDesk key={key} scope={key} onClose={closeEvent} onDraft={eventDraft}/>
      </div>
    }
    const editor = <MediaEditor startDraft={fromText} startMovie={editMovie} importing={importing} control={mediaControl} matches={matches} substitute={replacePage} layout={layout} visible={page === '资料'} onBack={back} attach={attachCopy} handoff={useInEditor} current={draft ? draft.text.title || '当前临时稿' : current.title}
      samples={<><h3>示例作品 · 山水摄影</h3>
        <div className={ui.thumbs}>{sample.map(([src, title], n) => <button key={src} type="button"
          aria-label={title} onClick={() => {
            const target = shelf.works.find(w => w.id === 'sample-0')
            if (target && !draft) { choose(target); pick(n, target.id) } else back()
          }}><img alt="" src={src} /></button>)}</div>
      </>} />
    if (page === '资料') return <>{editor}</>
    if (page !== '创作') {
      return <>
        {editor}
        {page === '任务' && <div className={css.row}><strong>{page}</strong>
          <div className={ui.actions}>
            <button type="button" onClick={revealSites}>平台管理</button>
          </div>
          <button type="button" onClick={back}>返回创作</button></div>}
        <div ref={platformList} data-site-area="" className={ui.list}>
          {page === '暂存作品' && <DraftShelf entries={cache.current.entries} reopen={reopen} blocked={blocked} />}
          {(page === '任务' || page === '运营日历') && <Agenda hasDraft={!!draft} key={page} tasks={page === '任务'} work={work} works={shelf.works} choose={selectTarget} />}
          {page === '任务' && running > 0 && <p>小雀进行中 · {running}</p>}
          {page === '作品' && <WorkLibrary works={shelf.works} current={work.id} choose={selectTarget} create={createHere} />}
          {page === '任务' && <RemovedTasks />}
          {((page === '作品' && !!shelf.removed?.length) || (page === '暂存作品' && !!cache.current.removed.length)) &&
            <details className={ui.removed}><summary>已移除 · 可恢复</summary>
              {page === '作品' && shelf.removed?.map(w => <p key={w.id}>作品 · {w.channel} · {latest(w).title}
                <button type="button" disabled={blocked} onClick={() => { recover(w.id,'works') }}>恢复作品</button></p>)}
              {page === '暂存作品' && cache.current.removed.map(d => <p key={'draft-' + d.id}>临时稿 · {d.channel} · {d.title || '未命名'}
                <button type="button" disabled={blocked} onClick={() => { recover(d.id,'creation') }}>恢复临时稿</button></p>)}
            </details>}
          {page === '任务' && <CreatorSites works={shelf.works}
            channel={active} prepare={!navigating && (draft ? hasDraftContent : !isSample) ? prepareCurrent : undefined} />}
          {note}
        </div>
      </>
    }
    return <>
      {!previewMotion && editor}
      {previewMotion ? <div className={ui.bar}>
        {previewMotion.editor ? <>
          <strong>{editorLabels.delivery} {viewed?.order}</strong>
          <small>{editorLabels.version} {viewed?.version} · {editorLabels.original}</small>
          {viewed && viewed === newest && viewed.version === current.version && session && !sessionRunning && layout.renderSlot('shell.prompt',{
            label:editorLabels.undo,prompt:editorPrompt('undo',{ copy:viewed.copy,a:'',b:'' }),
            completed:(ok) => { setUndoNotice({ file:viewed.file,message:ok ? editorLabels.undoDraft : editorLabels.failed }) },
          })}
          {undoNotice?.file === previewMotion.file && <small role="status">{undoNotice.message}</small>}
          {removable && <button type="button" onClick={undoDelivery}>{editorLabels.undoDelivery}</button>}
          {earlier && <button type="button" onClick={() => { openExport(earlier.id) }}>{editorLabels.previous}</button>}
          {session && sessionRunning && layout.renderSlot('shell.stop',{ conversation:session })}
        </> : <><strong>动态视频预览</strong><small>{previewMotion.draftId?'已自动暂存 · 原稿保留':'本机生成 · 尚未写入作品'}</small></>}
      </div> : <div className={ui.bar}>
        {meter?.scope===ticket && <div role="status" className={ui.line} style={{ flexBasis:'100%',fontSize:13 }}>
          {meter.failed ? <span>视频生成中断，分镜已保留。可让小雀重试。</span> : <>
            <span>正在生成视频 · 镜头 {meter.shot} / {meter.total}</span>
            <progress aria-label="视频生成进度" value={meter.progress} max={100} style={{ flex:1,minWidth:64 }}/>
            <span>{meter.progress}% · 可继续编辑</span>
          </>}
        </div>}
        <div className={ui.switcher}>
          {mainChannels.map(ch => <button type="button" key={ch}
            aria-pressed={active === ch} onClick={() => { switchTo(ch) }}>
            <i className={ui.platform} aria-hidden="true" data-name={ch}>{ch === '小红书' ? '红' : ch === 'X 英文' ? '𝕏' : '♪'}</i>{ch}</button>)}
          <select aria-label="更多平台" value={extra ?? ''} data-current={!!extra || undefined}
            onChange={(e) => {
              const next = moreChannels.find(ch => ch === e.target.value)
              if (next) switchTo(next)
            }}>
            <option value="" disabled>更多</option>
            {moreChannels.map(ch => <option key={ch}>{ch}</option>)}
          </select>
        </div>
        <div className={ui.line}>
          <button type="button" disabled={locked} onClick={()=>{ openEvent(true) }}>活动制作台</button>
          <button type="button" disabled={locked} onClick={() => { picker.current?.click() }} aria-description="选择一组图片或 ZIP 发布包">添加配图</button>
          {canStage && layout.renderSlot('shell.prompt', {
            label:'生成动态视频',
            prompt:'请用小雀导演生成一条竖屏动态视频。' +
              (text.title.trim() ? '主题参考稿件标题「'+text.title.trim().slice(0,120)+'」。' : '主题和动作：') +
              '用主体动作、场景变化和镜头调度展现主题，按镜头编排，在右侧预览。保留原稿，仅在本地生成。' +
              (text.title.trim() ? '' : '请先向我了解主题。'),
            completed:(ok) => { report(ok?'已加入对话草稿，可以补充场景和动作后发送。':'无法加入对话，请稍后重试。') },
          })}
          {canStage && layout.renderSlot('shell.prompt',{
            label:'试拍一镜',
            prompt:'请先试拍竖屏动态视频的第一个镜头，用主体动作来表现主题。'+
              (text.title.trim()?'主题参考「'+text.title.trim().slice(0,120)+'」。':'请先向我了解主题。')+
              '先看低清动作样片，暂不做整条。在右侧预览，保留原稿。',
            completed:(ok) => { report(ok?'已加入对话草稿，可补充动作后发送。':'请稍后重试。') },
          })}
          {canExport && !showing && <button type="button" onClick={() => { setMovieScope({ scope:revision,key:randomUUID(),initial:ordered.map(()=>3),origin:opener }) }}>图集轮播</button>}
          <button type="button" disabled={locked} onClick={() => { moviePicker.current?.click() }}>
            {importing ? '正在创建短片…' : '导入视频'}</button>
          <button type="button" aria-label="导入素材" title="导入素材" onClick={materials}><StudioIcon name="folder" /></button>
          <button type="button" aria-label="＋ 新建" title="新建作品" disabled={navigating || (!!draft && !hasDraftContent)} onClick={createHere}><StudioIcon name="plus" /></button></div>
        {session && sessionRunning && layout.renderSlot('shell.stop',{ conversation:session })}
        {canStage && session && !editorMovie && (!draft || hasDraftContent) && <EditorHandoffPanel key={editorScope}
          layout={layout} conversation={session} running={sessionRunning}/>}
        {canStage && session && selectedPhoto && /^MediaDesk-[a-f0-9-]{36}\.png$/.test(selectedPhoto) &&
          <PhotoHandoffPanel key={JSON.stringify([editorScope,index])} file={selectedPhoto} position={index}
            binding={JSON.stringify([session,visibleId,current.version,active,index])}
            layout={layout} running={sessionRunning} replace={replaceMedia}/>}
        {canStage && newest && <button type="button" onClick={() => { openExport(newest.id) }}>
          {editorLabels.view} {newest.order}
        </button>}
        {canStage && linked && linked.session === session && (!linked.cwd || linked.cwd === cwd) && editorMovie &&
          <button type="button" onClick={() => { openTopic(linked.source) }}>{editorLabels.source}</button>}
        {previous && <div className={ui.postNav}>
          <button type="button" title={previous.label} disabled={navigating}
            onClick={() => { openTopic(previous.id) }}>返回上篇</button>
          <select aria-label="本次对话的稿件" disabled={navigating} value=""
            onChange={(e) => { openTopic(e.currentTarget.value) }}>
            <option value="" disabled>本次对话 · {posts.length} 篇</option>
            {posts.map(item => <option key={item.id} value={item.id} disabled={item.id === visibleId}>
              {item.id === visibleId ? '当前 · ' : ''}{item.label}
            </option>)}
          </select>
          <span title={previous.label}>{previous.label}</span>
        </div>}
      </div>}
      <div data-site-area="" data-media={inEditor ? selected?.split('.').pop() : undefined}
        style={previewMotion?{ gridTemplateRows:'minmax(0,1fr)',gridTemplateColumns:'minmax(0,1fr)',alignContent:'stretch',alignItems:'stretch',minHeight:0 }:undefined} className={[css.creation, inEditor ? mediaCss.board : '', (mode === 'publish' || album) && hasPreview ? ui.publish : gallery ? ui.starter : ''].join(' ')} data-large={large || !!previewMotion || !hasPreview || undefined}>
        {previewMotion ? <MotionPreview saved={!!previewMotion.draftId} key={previewMotion.file} file={previewMotion.file}
          editor={!!previewMotion.editor} title={previewMotion.title} weak={previewMotion.weak} dark={previewMotion.dark}
          bright={previewMotion.bright} sample={previewMotion.sample}
          excerpt={renderExcerpt}
          adjust={(() => {
            const issue=previewMotion.weak||previewMotion.bright||previewMotion.dark
            const position=previewMotion.sample||Number(issue.split(',')[0])
            if(!position)return null
            const help=previewMotion.weak?'让主体动作更明显，保持轮廓清晰':previewMotion.dark?'加亮主体和环境，保留暗部细节':'减少大片高亮，让主体更清楚'
            return layout.renderSlot('shell.prompt',{
              label:'调整此镜',
              prompt:previewMotion.sample
                ? '请只调整刚才试拍所用原分镜的第 '+String(position)+' 镜，再试拍这一镜。其他镜头保持不变。我的修改是：'
                : '请只重做刚才预览的视频第 '+String(position)+' 镜，'+help+'。保持其他镜头不变，保留上一版。',
              completed:(ok) => { report(ok?'已加入对话草稿，可继续补充后再发送。':'请稍后重试。') },
            })
          })()}
          next={previewMotion.sample ? layout.renderSlot('shell.prompt',{
            label:'生成正式版',prompt:'请按刚才试拍所用的原分镜生成正式视频，保留原稿。',completed:(ok) => { report(ok?'已加入对话草稿，发送后开始生成。':'请稍后重试。') },
          }) : null}
          close={closeMotion} useClip={stageMotion}/> : showing ?
          <Reel key={movieScope.key} port={reelPort} initial={movieScope.initial} origin={movieScope.origin}
            files={ordered} close={closeReel}
            current={currentDraft}/> : visual}
        {!large && !previewMotion && <aside className={[css.copy, ui.panel].join(' ')} data-text={!hasPreview || undefined}>
          {pending ? <>
            <strong>修改预览 · 版本 {current.version}</strong>
            <h2>{pending.title === current.title ? current.title : '换个标题'}</h2>
            <del className={ui.previous}>{pending.title === current.title ? current.body : current.title}</del>
            <ins className={ui.next}>{pending.title === current.title ? pending.body : pending.title}</ins>
            <div className={ui.line}><button type="button" onClick={() => { preview(undefined) }}>保留原稿</button>
              <button type="button" className={ui.primary} onClick={() => {
                const next = reviseWork(work, pending)
                if (save(next, '已另存一个版本')) retain({ id: work.id, version: latest(next).version })
              }}>采纳修改</button>
            </div>
          </> : !draft && mode === 'publish' ? preparation()
            : !draft && mode === 'history' ? <>
              <div className={ui.line}><strong>版本记录</strong><button type="button" onClick={() => { select('view') }}>返回文案</button></div>
              <p>当前版本 {current.version}。恢复旧稿会另存一个版本。</p>
              {work.revisions.slice(1).map(r => <div key={r.version} className={ui.entry}>
                <b>{r.title}</b><p>{r.body.slice(0, 76)}</p>
                <button type="button" onClick={() => save(reviseWork(work, r), '已恢复到选定内容')}>恢复版本 {r.version}</button></div>)}
              {current.version === 1 && <p>暂时没有历史版本。</p>}
            </> : <form className={ui.manuscript} onSubmit={(e) => {
              e.preventDefault()
              if (!locked) saveDraft('view')
            }} onKeyDown={(e) => {
              if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
                e.preventDefault()
                if (draft) e.currentTarget.requestSubmit()
              }
            }}>
              <div className={ui.line}>
                <strong>{editorStatus()}</strong>
                {pin && <small>{accountLabel(pin.account,pin.name)}</small>}
                <button type="button" aria-label="复制" title="复制" onClick={() => { void copy() }}><StudioIcon name="copy" /></button>
              </div>
              {session && (!isSample || draft) && <CreatorIntent key={'brief:' + editorScope} layout={layout} movie={editMovie}
                identity={JSON.stringify([session,cwd,draft?.work.id,work.id,current.version,active,pin?.account])}
                work={draft?.work ?? work} text={text} media={files} locate={selectPage} disabled={navigating || sessionRunning}/>}
              {!isSample && (!draft || draft.work.id === work.id) && (active === '小红书' || active === '抖音') &&
                <EditionDesk key={editorScope} work={work} shelf={shelf} disabled={navigating} editing={!!draft}
                  open={openEdition} create={createEdition} update={appendExercise} />}
              {!movieTitle && <textarea className={ui.headline} aria-label="标题" placeholder="标题" rows={1} maxLength={120}
                value={text.title} onChange={(e) => { change({ title: e.target.value }) }} />}
              {album && <small className={ui.albumStatus}>{files.length} 张配图 · {draft ? '临时稿' : '版本 ' + String(current.version)} · 本地稿</small>}
              <textarea className={ui.bodyText} aria-label="正文" placeholder="写下正文…" rows={hasPreview ? 7 : 12} maxLength={50000}
                value={text.body} onChange={(e) => { change({ body: e.target.value }) }} />
              <textarea className={ui.topics} aria-label="话题" placeholder="#添加话题" rows={1} maxLength={240}
                value={text.tags} onChange={(e) => { change({ tags: e.target.value }) }} />
              {draft ? <>
                {draft.work.origin && !draft.work.revisions.length && <div className={ui.check}>
                  来自{work.channel} · 版本 {current.version}。已带入原文和素材，保存后两端独立修改。
                  {draft.work.channel === 'X 英文' && <p>尚未翻译。可自行调整，或请小雀准备英文稿。</p>}
                  {layout.renderSlot('shell.prompt', { label: '请小雀改写', prompt: '请将下方内容改写为适合' + draft.work.channel
                    + '的文案，保留事实与语气，只返回建议，不发布。\n' + [draft.text.title, draft.text.body, draft.text.tags].join('\n'),
                  completed: (ok) => { report(ok ? '已加入对话草稿，尚未发送。' : '暂时无法写入对话。') } })}
                </div>}
                {!!draft.work.revisions.length && <label className={ui.learn}><input type="checkbox" checked={consent}
                  onChange={(e) => { allowLearning(e.target.checked) }} />允许分身从这次改稿学习</label>}
                {!inEditor && saveControls}
              </> : <>
                {!inEditor && <div className={ui.actions}>{checkControl}</div>}
                {mode === 'check' && <div className={ui.check}>
                  <b>正文 {Array.from(current.body).length} 字符 · {gallery ? String(artwork.length) + ' 张示例图' : String(files.length) + ' 份素材'} · {current.tags.match(/#[^\s#]+/g)?.length ?? 0} 个话题</b>
                  <p>{gallery || files.some(file => file.startsWith('Sample-')) ? '示例图片仅供练习，发布前请换上自己的素材。'
                    : files.some(file => !/\.(mp4|png)$/.test(file)) ? '参考文档仅供校对，交接时不附带。'
                      : files.length ? '请核对导出副本和排列顺序。' : '目前是纯文字稿，检查目标平台是否需要配图或视频。'}</p>
                  {layout.renderSlot('shell.prompt', { label: '请小雀检查', prompt: '请检查以下' + work.channel + '草稿，只提建议，不发布。\n' + publishText,
                    completed: (ok) => { report(ok ? '已加入对话，尚未发送' : '当前会话不可写') } })}
                </div>}
                {!inEditor && versionControls}
              </>}
            </form>}
          {storageError && <div role="alert" className={ui.error}>{storageError}</div>}
          {undo?.id === work.id && undo.version === current.version && !draft && work.revisions[1] &&
            <button type="button" onClick={() => { const prev = work.revisions[1]; if (prev) save(reviseWork(work, prev), '已恢复修改前的内容') }}>撤销修改</button>}

          {draft && visibleMedia && <CoverRecovery port={recoveryPort} toolRevision={adjustment.toolRevision}
            key={JSON.stringify([editorScope,shelf.stamp,current.media])}
            original={{ id:work.id,channel:work.channel,version:current.version,media:current.media }}
            note={cache.current.entries.find(v=>v.id===visibleId)}
            revision={revision} position={index} files={ordered}
            disabled={locked || !enabled || !!adjustment.preview || adjustment.busy || adjustment.requested}
            current={currentDraft} write={writeMedia}/>}
          {firstDraft.controls}
          {visibleMedia && renumber.controls}
          {canRestore && <button type="button" disabled={locked} onClick={restoreRemoved}>撤销移除</button>}
          {note}
        </aside>}
        {!previewMotion && inEditor && !large && !adjustment.preview && !adjustment.busy && <footer className={mediaCss.footer}>
          {draft ? saveControls : versionControls}
        </footer>}
      </div>
    </>
  }
  const showComparison = useCallback((visible:boolean) => {
    setComparingText(visible)
    if (visible) { select('view'); enlarge(false) }
  }, [])
  const showReview = useCallback((visible: boolean) => {
    review(visible)
    if (visible) back()
  }, [back])
  const source = { channel: active, title: text.title, body: text.body, tags: text.tags }
  const stage = useStudioEvent((...[args, target, live]: Parameters<typeof firstDraft.stage>) => firstDraft.stage(args,
    matchesGrant(target.key) ? { ...target, key: ticket } : target, live))
  const pane = <>
    {receiving && <p role="status">正在载入项目…</p>}
    <div className={ui.authoring}
      style={previewMotion && !batch && !reviewing && !receiving ? {
        display:'grid', gridRow:'1 / -1', gridTemplateRows:'auto minmax(0, 1fr)', height:'100%', minHeight:0, minWidth:0,
      } : undefined} hidden={!!batch || reviewing || receiving}>{workspace()}</div>
    {batch && <ImageBatch source={batch.files} preselected={batch.selected} existing={files}
      commit={commitBatch} cancel={cancelBatch}
      title={'添加配图到' + (draft ? '临时稿' : '作品') + '「' + (draft ? draft.text.title || '未命名' : current.title) + '」'}
      detail={(draft?.work.channel ?? work.channel) + (draft ? ' · 保留当前编辑，配图将随稿件暂存。' : ' · 保留原稿，另存新版本。')} />}
    <StudioRequests stage={stage} {...textProps} layout={layout} prepare={prepareRequest}
      blocked={receiving || blocked || !!batch || locked}
      onComparison={showComparison} onReview={showReview} onFailure={fail} />
  </>
  return <CreatorContext.Provider value={{ agenda, handoff, fromDocument: fromText, work, scope, run, invoke, end, layout, pages,
    receiving, index:adjustment.index,
    related: visibleMedia && !mediaHidden && <TopicPair current={visibleId} works={shelf.works} notes={cache.current.entries}
      blocked={blocked || locked || !!adjustment.preview}
      open={openTopic} />,
    mediaPreview: visibleMedia && adjustment.enabled && !adjustment.requested && adjustment.preview ? {
      steps: adjustment.preview.steps, label: adjustment.label, rendering: adjustment.busy,
    } : undefined,
    draft: !!draft, unsaved: !!storageError,
    editing: draft ? { edition: draft.work.edition, channel: draft.work.channel, title: draft.text.title } : undefined,
    showPage: (n) => { back(); enlarge(false); select('view'); pick(n) }, materials, create: createHere, open: back,
    propose: (copy) => {
      if (!run || run.scope !== scope || draft || !resolveTool(tools, run.id)) return
      back(); enlarge(false); preview({ scope, id: run.id, copy })
    },
  }}>{children(pane, source, importDraft, { works:shelf.works.length, drafts:cache.current.entries.length, create:createHere })}
    <input type="file" ref={mixedPicker} multiple hidden aria-label="导入图片或视频" accept=".png,.jpg,.jpeg,.webp,.zip,.mp4,.m4v,.mov"
      onChange={(e) => { const items = Array.from(e.target.files ?? []); e.target.value = ''; importMedia(items) }} />
    <input type="file" ref={moviePicker} hidden aria-label="选择视频" accept=".mp4,.m4v,.mov"
      onChange={(e) => { const items = Array.from(e.target.files ?? []); e.target.value = ''; importMedia(items) }} />
    <input type="file" ref={picker} multiple hidden aria-label="选择配图或图文包" accept=".png,.jpg,.jpeg,.webp,.zip"
      onChange={(e) => { const items = Array.from(e.target.files ?? []); e.target.value = ''; beginBatch(items) }} />
  </CreatorContext.Provider>
}

const units=['零','一','二','三','四','五','六','七','八','九','十','十一','十二','十三','十四','十五']
function numberOf(word:string){
  if(word==='两')return 2
  return /^\d{1,2}$/.test(word)?Number(word):units.indexOf(word)
}
function reelRequest(text:unknown){
  if(typeof text!=='string'||text.length>80)return
  const phrase=text.replace(/[ \u3000]/g,'')
  const all=new RegExp(
    String.raw`^(?:请)?(?:帮我)?(?:把|将)?(?:这组图(?:片)?|这(?:些|组)配图|当前图文|当前图片|右侧图文|这套图文)`+
    String.raw`(?:做成|生成|转成|剪成)(?:一条|一个)?(?:竖屏)?(?:短片|视频)(?:[，,]?每[张页](?:停留|展示)?([0-9零一二两三四五六七八九十]{1,3})秒)?[。！!]?$`,'u').exec(phrase)
  const one=/^(?:请)?(?:把)?第([0-9一二两三四五六七八九十]{1,3})[张页](?:停留|展示|时长改成|改为)([0-9一二两三四五六七八九十]{1,3})秒[。！!]?$/u.exec(phrase)
  if(all)return { page:0,seconds:all[1]?numberOf(all[1]):3 }
  if(one)return { page:numberOf(one[1]??'')||-1,seconds:numberOf(one[2]??'') }
}
function reelTimes(text:unknown,size:number,old?:number[]):number[]|undefined{
  const r=reelRequest(text)
  if(!Number.isSafeInteger(size)||size<1||size>12||!r||r.page<0||r.page>size||r.seconds<1||r.seconds>15)return
  if(r.page&&(!old||old.length!==size))return
  const times=r.page&&old?old.map((v,i)=>r.page===i+1?r.seconds:v):Array<number>(size).fill(r.seconds)
  if(!times.every(n=>Number.isSafeInteger(n)&&n>0&&n<=15)||times.reduce((a,b)=>a+b,0)>60)return
  return times
}
