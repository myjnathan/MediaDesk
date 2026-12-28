import { ProjectNotes } from './ProjectNotes.tsx'
/** Local editing is kept mounted when the creator returns to the conversation. */
import { CopyLibrary } from './CopyLibrary.tsx'
import { useStudioEvent } from './useStudioEvent.ts'
import { useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type ComponentProps, type ReactNode, type Ref } from 'react'
import { decodeMedia, media, png, readCopy, suffix, type Asset, type MediaFile } from './studio-media.ts'
import { PdfEditor } from './PdfEditor.tsx'
import { book, reviseBook } from './studio-pages.ts'
import type { AppFrameProps } from './AppFrame.tsx'
import { OfficeEditor, replacements, type Changes } from './OfficeEditor.tsx'
import { PictureEditor } from './PictureEditor.tsx'
import { adjustPicture, blankPicture, paint } from './studio-picture.ts'
import { MovieEditor } from './MovieEditor.tsx'
import { check, seconds, timeline, transition } from './studio-cuts.ts'
import { TextEditor } from './TextEditor.tsx'
import { documentDraft } from './studio-text.ts'
import type { Copy } from './studio-store.ts'
import css from './MediaEditor.module.css'

import type { WorkTarget } from './studio-store.ts'

export type MediaControl = { edit: (target: WorkTarget) => void }
type Selection = File | string | WorkTarget | null

type Props = {
  inline?: Asset
  control: Ref<MediaControl>
  startMovie?: (file:File,existing?:string) => void
  importing?: boolean
  startDraft: (copy: Copy) => void
  matches: (target: WorkTarget) => boolean
  substitute: (target: WorkTarget, file: string) => boolean
  layout: AppFrameProps
  visible: boolean
  onBack: () => void
  samples: ReactNode
  attach: (file: string) => void
  handoff: (file: string) => void
  current: string
}
function explain(error: unknown) {
  if (error instanceof TypeError || error instanceof DOMException) return '无法读取，请检查编码和文件完整性。'
  return error instanceof Error ? error.message : '无法处理素材，请重试。'
}

/** @param props - Stays local to the active profile. @returns A single-asset editor with a persistent copy library. */
export function MediaEditor({
  inline, control, startDraft, startMovie, importing, matches, substitute, layout, visible, onBack, samples, attach, handoff, current,
}: Props) {
  const input = useRef<HTMLInputElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const video = useRef<HTMLVideoElement>(null)
  const [asset, setAsset] = useState<Asset>()
  const [files, setFiles] = useState<MediaFile[]>([])
  const [error, fail] = useState('')
  const [busy, wait] = useState('')
  const [volume, arrangePages] = useState(() => book(0))
  const [frame, setFrame] = useState<HTMLCanvasElement>()
  const [changes, replace] = useState<Changes>({})
  const [epoch, reload] = useState(0)
  const [text, write] = useState('')
  const [picture, adjust] = useState(blankPicture)
  const [compare, toggle] = useState(false)
  const [painted, mark] = useState(false)
  const [sequence, arrange] = useState(() => timeline(0))
  const [cover, remember] = useState('')
  const [output, setOutput] = useState('')
  const [pending, queue] = useState<Selection>()
  const keepChanges = useRef<HTMLButtonElement>(null)
  const [loadedCopy, bindCopy] = useState('')
  const [origin, link] = useState<WorkTarget>()
  const [dirty, touch] = useState(false)
  const [libraryError, warn] = useState('')
  const [subtitles, locate] = useState('')
  const [size, measure] = useState('')
  const url = asset?.url
  const selection = check(sequence.current, asset?.kind === 'movie' ? asset.duration : 0)
  const valid = asset?.kind === 'pdf' ? !!frame : asset?.kind === 'document' ? asset.rows ? Object.values(changes).every(value => value.trim()) : !!text.trim()
    : asset?.kind === 'picture' ? painted && !compare : asset?.kind !== 'movie' || !selection.reason
  useEffect(() => () => { if (url && !inline) URL.revokeObjectURL(url) }, [url,inline])
  useEffect(() => {
    if (inline) return
    if (!visible) { video.current?.pause(); return }
    let alive = true
    void media({ op: 'list' }).then((result) => {
      if (alive) { setFiles(result.files ?? []); warn('') }
    }, (reason: unknown) => { if (alive) warn(explain(reason)) })
    return () => { alive = false }
  }, [visible, output, cover, subtitles, inline])
  useLayoutEffect(() => {
    if (asset?.kind !== 'picture' || !canvas.current) return
    try {
      paint(canvas.current, asset.image, picture.current)
      mark(true)
      measure(String(canvas.current.width) + ' × ' + String(canvas.current.height))
    } catch (reason) { mark(false); measure('请调整画幅或文字'); fail(explain(reason)) }
  }, [asset, picture])
  const stop = () => { video.current?.pause() }
  const compose = (source: string) => {
    if (!asset) return
    if (!current) { fail('请先返回创作，保存或取消正在编辑的草稿。'); return }
    try { const copy = documentDraft(asset.file.name, source); fail(''); startDraft(copy) }
    catch (reason) { fail(explain(reason)) }
  }
  const changed = (modified = true) => { touch(modified); locate(''); setOutput(''); fail(''); stop() }
  const reset = (item: Asset | undefined) => {
    arrangePages(book(item?.kind === 'pdf' ? item.count : 0)); setFrame(undefined)
    replace({}); reload(n => n + 1)
    setAsset(item); adjust(blankPicture); toggle(false); write(item?.kind === 'document' ? item.text : '')
    arrange(timeline(item?.kind === 'movie' ? item.duration : 0))
    remember(''); locate(''); setOutput(''); fail(''); touch(false); stop()
  }
  useLayoutEffect(() => {
    if (inline) reset(inline)
  }, [inline])
  const open = async (next: Selection, discard = false) => {
    if (busy) return
    if (dirty && !discard) { queue(next); return }
    queue(undefined)
    if (next === null) { bindCopy(''); link(undefined); reset(undefined); return }
    wait('正在读取素材…')
    try {
      const target = typeof next === 'string' || next instanceof File ? undefined : next
      const item = await decodeMedia(next instanceof File ? next : await readCopy(typeof next === 'string' ? next : next.source))
      reset(item); link(target); bindCopy(typeof next === 'string' ? next : target?.source ?? '')
      if (typeof next === 'string') setOutput(next)
    } catch (reason) { fail(explain(reason)) }
    finally { wait('') }
  }
  const importPreview = useStudioEvent((event: Event) => {
    const file = (event as CustomEvent<unknown>).detail
    if (!(file instanceof File)) return
    if (busy) { fail('上一份资料仍在处理，请稍后再试。'); return }
    void open(file)
  })
  useEffect(() => {
    if (inline) return
    window.addEventListener('mediadesk:edit-file', importPreview)
    return () => { window.removeEventListener('mediadesk:edit-file', importPreview) }
  }, [importPreview, inline])
  useImperativeHandle(control, () => ({
    edit: (target) => {
      if (busy) { fail('正在处理上一份素材，请完成后再次点击编辑此页。'); return }
      if (origin && origin.source === target.source && origin.position === target.position && matches(origin)) {
        queue(undefined); return
      }
      void open(target)
    },
  }))
  const save = async () => {
    if (!asset || !valid || busy) return
    wait('正在导出副本…'); fail(''); stop()
    try {
      const image = canvas.current
      if (asset.kind === 'picture' && !image) throw Error('无法读取画布，请重新载入图片。')
      const request = asset.kind === 'pdf' ? { op: 'pdf', bytes: asset.bytes, pages: volume.current.pages }
        : asset.kind === 'document' && asset.rows ? {
          op: 'office', bytes: new Uint8Array(await asset.file.arrayBuffer()), format: suffix(asset.file.name),
          edits: replacements(asset.rows, changes),
        } : asset.kind === 'document' ? { op: 'write', format: suffix(asset.file.name), text }
          : asset.kind === 'picture' ? { op: 'image', bytes: image ? await png(image) : undefined }
            : { op: 'clip', bytes: new Uint8Array(await asset.file.arrayBuffer()), cuts: selection.cuts, frame: sequence.current.frame, mute: sequence.current.mute }
      const result = await media(request)
      if (!result.file) throw Error('未收到导出结果。')
      setOutput(result.file); touch(false)
    } catch (reason) { fail(explain(reason)) }
    finally { wait('') }
  }
  const exportSubtitles = async () => {
    if (!asset || asset.kind !== 'movie' || !valid || busy) return
    wait('正在保存字幕…'); fail(''); stop()
    try {
      const result = await media({ op: 'subtitles', cuts: selection.cuts, frame: sequence.current.frame, mute: sequence.current.mute })
      if (!result.file) throw Error('字幕导出失败，请检查片段。')
      locate(result.file)
    } catch (reason) { fail(explain(reason)) }
    finally { wait('') }
  }
  const saveFrame = async (frame: HTMLCanvasElement) => {
    if (busy) return
    wait('正在保存封面…'); fail('')
    try {
      const result = await media({ op: 'image', bytes: await png(frame) })
      if (!result.file) throw Error('未收到封面文件。')
      remember(result.file)
    } catch (reason) { fail(explain(reason)) }
    finally { wait('') }
  }
  const composeText = useStudioEvent(compose)
  const saveStill = useStudioEvent((image: HTMLCanvasElement) => { void saveFrame(image) })
  const saveCues = useStudioEvent(() => { void exportSubtitles() })
  const editOffice = useStudioEvent((updates: Changes) => { changed(Object.keys(updates).length > 0); replace(updates) })
  const editText = useStudioEvent((next: string) => { changed(asset?.kind !== 'document' || next !== asset.text); write(next) })
  const editMovie: ComponentProps<typeof MovieEditor>['change'] = useStudioEvent((step) => {
    changed()
    arrange(previous => transition(previous, step))
  })
  const changePage: ComponentProps<typeof PdfEditor>['change'] = useStudioEvent((op) => {
    const next = reviseBook(volume, op)
    if (typeof op !== 'number') changed()
    if (next.current.pages[next.current.index] !== volume.current.pages[volume.current.index]) setFrame(undefined)
    arrangePages(next)
  })
  const adjustImage: ComponentProps<typeof PictureEditor>['apply'] = useStudioEvent((step, merge) => {
    changed()
    adjust((prev) => {
      const next = adjustPicture(prev, step)
      return merge ? { ...next, undo: prev.undo } : next
    })
  })
  const importFiles = (items: File[]) => {
    const file = items[0]
    if (!file) return
    if (items.length > 1 || suffix(file.name) === 'zip') {
      window.dispatchEvent(new CustomEvent('mediadesk:import-files', { detail:{ files:items } }))
    } else void open(file)
  }
  const openExport = useStudioEvent((file: string) => {
    if (suffix(file) === 'srt') void media({ op: 'reveal', file }).catch((error: unknown) => { fail(explain(error)) })
    else void open(file)
  })
  useLayoutEffect(() => {
    if (pending === undefined || !visible) return
    keepChanges.current?.scrollIntoView({ block: 'nearest' })
    keepChanges.current?.focus({ preventScroll: true })
  }, [pending, visible])
  if (!visible && !asset && !busy) return null
  return <div className={css.root} data-inline={!!inline || undefined} hidden={!visible}>
    {!inline && <div className={css.bar}>
      <h2>素材工作台</h2>
      <button type="button" disabled={!!busy} onClick={() => input.current?.click()}>＋ 选择素材</button>
      <input type="file" hidden ref={input} aria-label="选择本地素材" accept=".md,.txt,.docx,.pptx,.xlsx,.pdf,.jpeg,.jpg,.png,.webp,.mov,.mp4,.m4v,.zip" multiple
        onChange={(e) => { const selected = Array.from(e.target.files ?? []); e.target.value = ''; importFiles(selected) }} />
      <button type="button" onClick={onBack}>返回创作</button>
    </div>}
    <div className={css.scroll}>
      {!asset && <ProjectNotes />}
      {pending !== undefined && <div role="alert" className={css.confirm}>
        当前有未导出的修改。
        <button type="button" ref={keepChanges} onClick={() => { queue(undefined) }}>保留修改</button>
        <button type="button" onClick={() => { void open(pending, true) }}>放弃修改并继续</button>
      </div>}
      {error && <p role="alert" className={css.error}>{error}</p>}
      {busy && <p role="status">{busy}</p>}
      {!asset ? <button type="button" className={css.drop} disabled={!!busy} onClick={() => input.current?.click()}
        onDragOver={(e) => { e.preventDefault() }} onDrop={(e) => {
          e.preventDefault(); e.stopPropagation()
          importFiles(Array.from(e.dataTransfer.files))
        }}>
        <svg width="46" height="46" viewBox="0 0 48 48" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
          <rect x="6" y="10" width="36" height="29" rx="6" /><circle cx="18" cy="20" r="3" />
          <path d="m7 34 9-7 6 4 9-11 10 10M16 5h16" />
        </svg>
        <strong>把素材拖到这里，或点选文件</strong>
        <span>可多选配图或导入图文 ZIP，一次加入当前稿件</span>
        <span>图片裁切和调色　·　视频剪辑　·　文档改写</span>
        <small>PNG、JPG、WebP、MP4、MOV、M4V、TXT、MD、DOCX、PPTX、XLSX、PDF</small>
        <small>仅在本机处理，导出副本会保留原件</small>
      </button> : <fieldset className={css.editor} disabled={!!busy || pending !== undefined}>
        {origin && <div className={css.origin}>
          <b>编辑第 {origin.position + 1} 页 · 来自版本 {origin.version}</b>
          <span>{matches(origin) ? '导出后可单独替换这一页。' : '原作品或版本已改变。仍可导出副本，无法直接替换。'}</span>
        </div>}
        <div className={css.info}>
          <b title={asset.file.name}>{asset.file.name}</b>
          <span>{asset.kind === 'picture' ? size : asset.kind === 'movie' ? seconds(asset.duration) + ' 秒' : asset.kind === 'pdf' ?
            String(volume.current.pages.length) + ' 页' : asset.rows ? String(asset.rows.length) + ' 项' : String(text.length) + ' 字符'}</span>
          {!inline && <button type="button" onClick={() => { void open(null) }}>关闭素材</button>}
        </div>
        {asset.kind === 'pdf' ? (
          <PdfEditor key={epoch} layout={layout} bytes={asset.bytes} book={volume} frame={frame} ready={setFrame}
            capture={saveStill} change={changePage} />
        ) : asset.kind === 'document' && asset.rows ? (
          <OfficeEditor key={epoch} compose={composeText} rows={asset.rows} changes={changes} spreadsheet={suffix(asset.file.name) === 'xlsx'}
            apply={editOffice} />
        ) : asset.kind === 'document' ? <>
          <TextEditor key={epoch} layout={layout} text={text} markdown={suffix(asset.file.name) === 'md'}
            compose={composeText} fail={fail} change={editText} />
        </> : asset.kind === 'picture' ? <>
          <PictureEditor image={asset.image} canvas={canvas} state={picture} compare={compare} toggle={toggle}
            apply={adjustImage} />
        </> : <>
          <MovieEditor copy={loadedCopy} key={url} player={video} url={asset.url} duration={asset.duration} sequence={sequence}
            change={editMovie}
            subtitles={subtitles} exportSubtitles={saveCues}
            fail={fail} saveFrame={saveStill} />
        </>}
        {cover && <div className={css.controls}>
          <span role="status">{asset.kind === 'pdf' ? '已保存当前页 PNG' : '已保存 PNG 封面'}</span>
          <button type="button" onClick={() => { void media({ op: 'reveal', file: cover }).catch((e: unknown) => { fail(explain(e)) }) }}>在访达查看封面</button>
          {!inline && <button type="button" onClick={() => { void open(cover) }}>设计封面</button>}
          <button type="button" disabled={!current} onClick={() => { attach(cover) }}>把封面加入作品</button>
        </div>}
        <div className={css.controls}>
          <small>{dirty ? '修改尚未导出' : '原件保持不变'} · {asset.kind === 'movie' ? 'MP4' : asset.kind === 'picture' ? 'PNG' : suffix(asset.file.name).toUpperCase()}</small>
          {asset.kind === 'movie' && startMovie && <button type="button" disabled={dirty || !!importing}
            title={dirty ? '请先导出调整过的视频' : '保留当前稿件，另建短片暂存稿'}
            onClick={() => { stop(); startMovie(asset.file,output || undefined) }}>{importing ? '正在创建短片…' : '剪辑为新作品'}</button>}
          <button type="button" onClick={() => { reset(asset) }}>重置</button>
          <button type="button" className={css.primary} disabled={!valid} onClick={() => { void save() }}>导出副本</button>
        </div>
        {output && <div className={css.controls}>
          <span role="status">副本已保存在本机</span>
          <button type="button" onClick={() => { void media({ op: 'reveal', file: output }).catch((e: unknown) => { fail(explain(e)) }) }}>在访达显示</button>
          {!inline && output.endsWith('.mp4') && <button type="button" onClick={() => { handoff(output) }}>交给剪辑软件</button>}
          {origin ? <button type="button" className={css.primary} disabled={!matches(origin)}
            onClick={() => { if (substitute(origin, output)) link(undefined) }}>替换第 {origin.position + 1} 页</button>
            : (!inline || output.endsWith('.png')) && <button type="button" disabled={!current} title={current || '请先保存当前稿件'} onClick={() => { attach(output) }}>添加到当前作品</button>}
        </div>}
      </fieldset>}
      {libraryError && <p className={css.error}>{libraryError}</p>}
      {files.length > 0 && <CopyLibrary files={files} current={current} busy={!!busy} open={openExport} attach={attach} />}
      {!asset && samples}
    </div>
  </div>
}
