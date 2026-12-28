/** Read exported bytes from the active profile only while the preview is visible. */
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { decodeMedia, readCopy, suffix, type Asset } from './studio-media.ts'
import type { AppFrameProps } from './AppFrame.tsx'
import css from './Studio.module.css'

function ignored() {}

function Preview({ file, layout }: { file: string; layout: AppFrameProps }) {
  const [asset, set] = useState<Asset>()
  const [error, fail] = useState(false)
  useEffect(() => {
    let live = true
    let url = ''
    void readCopy(file).then(decodeMedia).then((value) => {
      if (live) { url = value.url; set(value) }
      else if (value.url) URL.revokeObjectURL(value.url)
    }, () => { if (live) fail(true) })
    return () => { live = false; if (url) URL.revokeObjectURL(url) }
  }, [file])
  if (!asset) return error ? <p role="alert">无法读取这份副本，请在资料中重新导出。</p> : <p>正在读取…</p>
  if (asset.kind === 'pdf') return layout.renderSlot('shell.pdf', { bytes: asset.bytes, number: 1, rotation: 0, ready: ignored })
  return asset.kind === 'document' ? <pre>{asset.text}</pre>
    : asset.kind === 'picture' ? <img alt="作品配图" src={asset.url} />
      : <video src={asset.url} controls aria-label="作品视频" />
}

type Picture = { url: string } | { file: string }

export function Photo({ picture, main, onRetry, enlarge, large }: {
  picture: Picture
  main?: boolean
  onRetry?: () => void
  enlarge?: ((on: boolean) => void) | undefined
  large?: boolean | undefined
}) {
  const file = 'url' in picture ? undefined : picture.file
  const [url,setUrl] = useState('')
  const [broken,fail] = useState(false)
  useEffect(() => {
    if (!file) return
    let live = true
    let src = ''
    void readCopy(file).then((data) => {
      if (live) { src = URL.createObjectURL(data); setUrl(src) }
    }).catch(() => { if (live) fail(true) })
    return () => { live = false; if (src) URL.revokeObjectURL(src) }
  },[file])
  const src = 'url' in picture ? picture.url : url
  if (broken) return main ? <div role="alert">
    <p>暂时无法读取这张配图，请检查本机文件。</p>
    {onRetry && <button type="button" onClick={onRetry}>重新加载配图</button>}
  </div> : null
  if (!src) return main ? <span role="status">正在加载配图…</span> : null
  const image = <img alt={main ? '作品配图' : ''} src={src} onError={() => { fail(true) }} />
  if (!enlarge) return image
  return <button type="button" className={css.zoom} aria-label={large ? '显示配文' : '放大看图'}
    onClick={() => { enlarge(!large) }}>{image}</button>
}

/** @returns The same ordered photo view for local approval and the editable work. */
export function Album({ pictures, index, pick, large, enlarge, children }: {
  pictures: Picture[]
  index: number
  pick: (n: number) => void
  large?: boolean
  enlarge?: (on: boolean) => void
  children?: ReactNode
}) {
  const strip = useRef<HTMLDivElement>(null)
  const [attempt, retry] = useState(0)
  useEffect(() => {
    const row = strip.current
    const active = row?.children.item(index)
    if (!row || !(active instanceof HTMLElement)) return
    if (active.offsetLeft < row.scrollLeft || active.offsetLeft + active.offsetWidth > row.scrollLeft + row.clientWidth) {
      row.scrollLeft = active.offsetLeft - (row.clientWidth - active.offsetWidth) / 2
    }
  },[index,pictures.length])
  const current = pictures[index]
  if (!current) return null
  const key = (item: Picture) => String(attempt) + ':' + ('url' in item ? item.url : item.file)
  const flip = (delta: number) => { pick((index + delta + pictures.length) % pictures.length) }
  const photo = <Photo key={key(current)} picture={current} main onRetry={() => { retry(n => n + 1) }}
    enlarge={enlarge} large={large} />
  return <section className={css.album} aria-label="图文配图" onKeyDown={(event) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
    event.preventDefault()
    flip(event.key === 'ArrowLeft' ? -1 : 1)
  }}>
    <div className={css.hero}>
      {photo}
    </div>
    <div className={css.paging}>
      {pictures.length > 1 && <button type="button" aria-label="上一张" onClick={() => { flip(-1) }}>‹</button>}
      <small aria-live="polite">{index + 1} / {pictures.length}</small>
      {pictures.length > 1 && <button type="button" aria-label="下一张" onClick={() => { flip(1) }}>›</button>}
    </div>
    <div className={css.slides} ref={strip}>{pictures.map((picture,i) => <button key={key(picture)}
      aria-label={'第 ' + String(i + 1) + ' 张配图'} aria-pressed={index === i} type="button" onClick={() => { pick(i) }}>
      <Photo picture={picture}/><small>{i + 1}</small></button>)}</div>
    {children}
  </section>
}

/** @param props - References from one saved revision. @returns Selected exported image, document or clip. */
export function MediaPreview({ layout, edit, files, index, pick, remove, move, large, enlarge }: {
  layout: AppFrameProps
  large: boolean
  enlarge: (on: boolean) => void
  files: string[]
  index: number
  pick: (i: number) => void
  edit?: () => void
  remove?: (file: string) => void
  move?: (delta: -1 | 1) => void
}) {
  const current = files[index] ?? files[0]
  if (!current) return null
  const actions = <>
    {edit && <button type="button" onClick={edit}>编辑此页</button>}
    {move && files.length > 1 && <>
      <button type="button" disabled={index === 0} onClick={() => { move(-1) }}>前移</button>
      <button type="button" disabled={index + 1 >= files.length} onClick={() => { move(1) }}>后移</button>
    </>}
    {remove && <button type="button" onClick={() => { remove(current) }}>从作品移除</button>}
  </>
  if (files.every(file => ['png','jpg'].includes(suffix(file)))) {
    return <Album pictures={files.map(file => ({ file }))} index={index} pick={pick} large={large} enlarge={enlarge}>
      {(edit || remove || move) && !large && <nav aria-label="作品素材">{actions}</nav>}
    </Album>
  }
  return <div className={css.preview}>
    <div><Preview layout={layout} file={current} key={current} /></div>
    <nav aria-label="作品素材">{files.map((file, i) => <button type="button" key={file} aria-pressed={file === current}
      onClick={() => { pick(i) }}>{i + 1} · {suffix(file).toUpperCase()}</button>)}
    {actions}
    </nav>
  </div>
}
