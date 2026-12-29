/** Inline adjustment shares one preview between composer commands and manual controls. */
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { frames } from './studio-cuts.ts'
import { Photo } from './MediaPreview.tsx'
import { MediaTimeline } from './MediaTimeline.tsx'
import { drawPhoto } from './media-render.ts'
import { neutral, splice, type Grade, type PhotoEdit } from './media-adjustment.ts'
import type { MediaAdjustmentState } from './useMediaAdjustment.ts'
import css from './MediaAdjustment.module.css'

const sliders = [
  ['light','亮度',-50,50], ['warm','冷暖',-60,60], ['saturation','饱和度',-80,80], ['zoom','放大',100,180],
] as const

function FineTune({ state }:{ state:MediaAdjustmentState }) {
  const { edit, range, propose } = state
  if (!edit) return null
  let value = neutral
  if (edit.kind === 'picture') value = edit.grade
  else if (range) value = edit.cuts.find(c => c.end > range.start && c.start < range.end)?.grade ?? neutral
  const adjust = (key:keyof Grade,n:number, label:string) => {
    const tune = (grade:Grade) => ({ ...grade, [key]:n })
    try {
      if (edit.kind === 'picture') propose({ ...edit, grade:tune(edit.grade) },label)
      else if (range) propose(splice(edit,range,{ tune }),label)
    } catch (reason) { state.fail(reason instanceof Error ? reason.message : '无法调整选段') }
  }
  return <fieldset className={css.tuning} disabled={state.compare || state.busy || state.requested || !state.enabled}>
    {edit.kind === 'picture' && <div className={css.row}>居中裁切
      {frames.map(shape => <button type="button" key={shape} aria-pressed={edit.shape === shape}
        onClick={() => { propose({ ...edit, shape },'裁切为' + shape) }}>{shape}</button>)}
    </div>}
    <div className={css.sliders}>{sliders.map(([key,label,min,max]) => <label key={key}>{label}
      <input type="range" min={min} max={max} aria-label={label} value={value[key]}
        onChange={(e) => { adjust(key,e.target.valueAsNumber,label + ' ' + e.target.value) }} />
      <output>{value[key]}</output>
    </label>)}</div>
  </fieldset>
}

function Picture({ image,edit }:{ image:HTMLImageElement; edit:PhotoEdit }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const [failure,report] = useState('')
  useEffect(() => {
    if (!ref.current) return
    try { drawPhoto(ref.current,image,edit); report('') }
    catch (reason) { report(reason instanceof Error ? reason.message : '请重新加载配图') }
  },[image,edit])
  return <>
    <canvas ref={ref} role="img" aria-label="作品配图" hidden={!!failure}/>
    {failure && <span role="alert">{failure}</span>}
  </>
}

type Props = {
  state:MediaAdjustmentState
  files:string[]
  index:number
  large:boolean
  title:string
  setTitle:(title:string) => void
  enlarge:(large:boolean) => void
  pick:(i:number) => void
  edit:(() => void) | undefined
  remove:(() => void) | undefined
  move:(delta:1|-1) => void
  sample:boolean
}

/** @param props - Current scoped editor and media list. @returns Media, tuning and adoption controls in one grid. */
export function MediaAdjustment({ state, files, index, title, setTitle, large, enlarge, pick, edit, remove, move, sample }:Props) {
  const { loaded,visible,range,locked,busy,enabled } = state
  const preview = state.requested ? undefined : state.preview
  const movie = files[index]?.endsWith('.mp4')
  const count = files.length
  const multiple = count > 1
  const strip = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const row = strip.current
    if (!row) return
    // A restored project can mount before its pane has a width. Only scroll the filmstrip.
    const reveal = () => {
      const item = row.children.item(index)?.getBoundingClientRect()
      const viewport = row.getBoundingClientRect()
      if (!viewport.width || !item) return
      if (item.left < viewport.left) row.scrollLeft += item.left - viewport.left
      else if (item.right > viewport.right) row.scrollLeft += item.right - viewport.right
    }
    reveal()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(reveal)
    observer.observe(row)
    return () => { observer.disconnect() }
  }, [index, count])
  const blocked = locked || !enabled
  const pageLabel = sample ? '页' : '张配图'
  const actions = <>
    {edit && <button type="button" disabled={blocked} onClick={edit}>编辑此页</button>}
    {remove && <button type="button" disabled={blocked} onClick={remove}>从作品移除</button>}
  </>
  const navigate = (delta:number) => { if (!locked && multiple) pick((index+count+delta)%count) }
  const onPageKey = (e:{ key:string }) => {
    if (e.key === 'ArrowLeft') navigate(-1)
    if (e.key === 'ArrowRight') navigate(1)
  }
  const pictureReady = visible?.kind === 'picture' && loaded?.kind === 'picture'
  const transport = <div className={css.row}>
    {movie ? <textarea className={css.title} rows={1} value={title} maxLength={120} placeholder="视频标题" aria-label="标题"
      onChange={(e) => { setTitle(e.target.value) }} /> : <div className={css.pager} onKeyDown={onPageKey}>
      {multiple && <button type="button" aria-label={sample ? '上一页' : '上一张'} disabled={locked} onClick={() => { navigate(-1) }}>‹</button>}
      <output>{pictureReady && <>{index+1} / {count}</>}</output>
      {multiple && <button type="button" aria-label={sample ? '下一页' : '下一张'} disabled={locked} onClick={() => { navigate(1) }}>›</button>}
      {preview && <span>修改预览</span>}
    </div>}
    <div className={css.grow}/>
    {movie && !multiple && actions}
    <button type="button" disabled={blocked || !state.canUndo} aria-label="撤销上次采用" title="撤销上次采用"
      onClick={() => { void state.commit('undo') }}>撤销</button>
    <button type="button" disabled={blocked || !state.canRedo} onClick={() => { void state.commit('redo') }}>重做</button>
    <button type="button" aria-expanded={state.open} disabled={!enabled || !loaded || busy || state.requested}
      onClick={() => { state.expand(!state.open) }}>{state.open ? '收起微调' : '微调'}</button>
    {preview && !preview.remove && <button type="button" aria-pressed={state.compare} disabled={busy}
      onClick={() => { state.toggle(!state.compare) }}>{state.compare ? '看修改后' : '看原稿'}</button>}
  </div>
  const loading = <div className={css.loading}>
    {state.error ? <button type="button" onClick={state.retry}>{movie ? '重新加载视频' : '重新加载配图'}</button>
      : <span role="status">正在读取素材…</span>}
  </div>
  return <>
    {movie && <div className={css.tools}>{transport}</div>}
    {movie && !loaded && loading}
    {!movie &&
      <div className={css.image} onKeyDown={onPageKey}>
        {/* Keep the keyboard target mounted while the next picture decodes. */}
        <button type="button" className={css.zoom} aria-label={large ? '显示配文' : '放大看图'}
          tabIndex={pictureReady ? 0 : -1} aria-disabled={!pictureReady}
          onClick={() => { if (pictureReady) enlarge(!large) }}>
          {pictureReady && <Picture image={loaded.image} edit={visible}/>}
        </button>
        {!pictureReady && loading}
      </div>}
    {visible?.kind === 'movie' && loaded?.kind === 'movie' && range &&
      <MediaTimeline key={state.sourceId} state={state} movie={visible} url={loaded.url} selected={range} />}
    {(!movie || multiple || state.open) && <div className={css.tools}>
      {!movie && transport}
      {state.open && <FineTune state={state} />}
      {(!movie || multiple) && <nav className={css.row} aria-label="作品素材">
        <strong>{movie ? '视频素材' : '配图顺序'} · {count}</strong>
        <div className={css.grow}/>
        {multiple && <>
          <button type="button" disabled={blocked || !index} onClick={() => { move(-1) }}>前移</button>
          <button type="button" disabled={blocked || index+1 === count} onClick={() => { move(1) }}>后移</button>
        </>}
        {actions}
      </nav>}
      {multiple && <div ref={strip} className={css.thumbs} onKeyDown={onPageKey}>{files.map((file,i) => {
        const picture = /\.(jpg|png)$/.test(file)
        const label = picture ? pageLabel : file.split('.').pop()?.toUpperCase() ?? '素材'
        const removing = preview?.remove && index === i
        return <button type="button" key={file} data-removing={removing || undefined} aria-pressed={i===index} disabled={locked} aria-label={'第 ' + String(i+1) + ' ' + label}
          onClick={() => { pick(i) }}>{picture ? <Photo picture={{ file }} /> : label}<small>{i+1}</small></button>
      })}</div>}
    </div>}
    {(preview || state.error || busy || state.requested) && <section className={css.confirm} aria-label={preview ? '待采用的修改' : '素材状态'} data-warning={!preview && !busy || undefined}>
      <div>{state.requested && <span role="status">正在生成并核对副本…</span>}
        {preview && <><strong>{state.compare ? '正在对照原稿' : '修改预览'} · {state.label}</strong>
          <small>{busy ? '正在生成并核对副本…' : preview.steps.join(' · ')}</small></>}
        {state.error && <span role="alert">{state.error}</span>}
      </div>
      {preview && <>
        <button type="button" disabled={busy} onClick={state.discard}>放弃</button>
        <button type="button" className={css.primary} disabled={!enabled || busy || !loaded || state.compare}
          onClick={() => { void state.commit('adopt') }}>采用到暂存稿</button>
      </>}
    </section>}
  </>
}
