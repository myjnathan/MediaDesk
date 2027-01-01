/** A single owner-approved append for picker, project files and Harness. */
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { unpackStudioZip, selectedPackImages } from './pack-files.ts'
import { decodeMedia, media, png, readCopy, suffix } from './studio-media.ts'
import { renderCard } from './render-card.ts'
import { rememberCard } from './card-edit.ts'
import { Album } from './MediaPreview.tsx'
import type { StudioChange } from './studio-contract.ts'
import { rememberImages } from './media-names.ts'
import css from './ImageBatch.module.css'

type Source = File[] | { cards?:string[]; paths: string[]; sessionId: string; cwd?: string }
type Entry = { file: File; url: string; chosen: boolean }

/** Give Escape a target when the previous surface disappears, preserving an active conversation input. */
export function focusReview(region: HTMLElement | null) {
  const focused = document.activeElement
  if (region && (!focused || focused === document.body || focused.closest('[hidden],[inert]'))) {
    region.focus({ preventScroll: true })
  }
}

type Props = {
  source: Source
  post?: StudioChange['batch']
  preselected?: boolean
  existing: string[]
  title: string
  detail: string
  ready?: () => void
  local?: boolean
  canSaveCards?: (() => boolean) | undefined
  commit: (ids: string[]) => void | Promise<string | undefined>
  cancel: (reason?: string) => void
}

function image(file: File) {
  return /\.(png|jpe?g|webp)$/i.test(file.name)
}
const limit = 128 * 1024 * 1024
async function load(source: Source, preselected: boolean, live: () => boolean) {
  const files: File[] = []
  let total = 0
  if (Array.isArray(source)) files.push(...source)
  else if (source.cards) {
    for (const [index, card] of source.cards.entries()) {
      if (!live()) return []
      files.push(await renderCard(card, index, source.cards.length))
    }
  } else {
    if (!source.paths.length || source.paths.length > 12 || source.paths.some(path => !/\.(?:png|jpe?g|webp)$/i.test(path))) {
      throw Error('请直接提供按阅读顺序排列的图片。')
    }
    for (const path of source.paths) {
      if (!live()) return []
      const result = await media({ op:'preview', path, sessionId:source.sessionId, cwd:source.cwd })
      if (!result.bytes || !result.file) throw Error('无法读取这组图片，请重新选择。')
      total += result.bytes.length
      if (total > limit) throw Error('所选文件合计超过 128 MiB，请分批添加。')
      files.push(new File([new Uint8Array(result.bytes)], path))
    }
  }
  const archive = files[0]
  const zip = Array.isArray(source) && archive && suffix(archive.name) === 'zip' && files.length === 1
  const all = zip ? await unpackStudioZip(archive) : files
  if (all.some(item => !image(item) && !/\.(md|txt)$/i.test(item.name))) throw Error('请单独选择一份 ZIP 或一组图片。')
  const choices = all.filter(image)
  if (!choices.length) throw Error('没有找到可添加的 PNG、JPG 或 WebP 配图。')
  if (choices.length > 60 || choices.reduce((n,f) => n + f.size,0) > limit) throw Error('一次最多核对 60 张，合计不超过 128 MiB。')
  const preferred = (preselected || !Array.isArray(source)) && !zip ? choices : selectedPackImages(choices)
  return [...preferred, ...choices.filter(f => !preferred.includes(f))].map(file => ({ file, chosen: preferred.includes(file) }))
}

// Preserve PNG originals exactly. Other photo types use the same PNG export format as the editor.
export async function encodeStudioPhoto(file: File) {
  const asset = await decodeMedia(file)
  try {
    if (asset.kind !== 'picture') throw Error('只支持图片。')
    if (suffix(file.name) === 'png') {
      const bytes = new Uint8Array(await file.arrayBuffer())
      if (bytes.length < 45 || ![137,80,78,71,13,10,26,10].every((n,i) => bytes[i] === n) ||
          ![0,0,0,0,73,69,78,68,174,66,96,130].every((n,i) => bytes[bytes.length - 12 + i] === n)) throw Error('PNG 不完整。')
      return bytes
    }
    const canvas = document.createElement('canvas')
    canvas.width = asset.image.naturalWidth
    canvas.height = asset.image.naturalHeight
    const ctx = canvas.getContext('2d')
    if (!ctx) throw Error('当前无法转换图片。')
    ctx.drawImage(asset.image,0,0)
    return await png(canvas)
  } finally { URL.revokeObjectURL(asset.url) }
}
async function fingerprint(data: ArrayBuffer) {
  const bytes = await crypto.subtle.digest('SHA-256',data)
  return Array.from(new Uint8Array(bytes)).join('.')
}

/** @param props - Frozen source and destination, checked again by the caller before commit. @returns A single cancellable approval. */
export function ImageBatch({ source, post, preselected = false, existing, title, detail,
  commit, cancel, local, canSaveCards, ready }: Props) {
  const live = useRef(false)
  const lock = useRef(false)
  // An immutable card preview can be confirmed locally after a slow export outlives its tool.
  const copies = useRef<string[]>([])
  const [index,pick] = useState(0)
  const [large, enlarge] = useState(false)
  const [rows,setRows] = useState<Entry[]>([])
  const [error,fail] = useState('')
  const [progress,report] = useState('正在读取图片…')
  const [busy,working] = useState(false)
  const model = !Array.isArray(source)
  const fixed = model
  useLayoutEffect(() => {
    live.current = true
    return () => { live.current = false }
  },[])
  useEffect(() => {
    let current = true
    let entries: Entry[] = []
    void load(source,preselected,() => current).then((items) => {
      if (!current) return
      entries = items.map(item => ({ ...item,url:URL.createObjectURL(item.file) }))
      setRows(entries)
      report('')
    },(reason: unknown) => {
      if (!current) return
      report('')
      fail(reason instanceof Error ? reason.message : '无法打开这组图片。')
    })
    return () => { current = false; for (const item of entries) URL.revokeObjectURL(item.url) }
  },[source,preselected])
  const selected = rows.filter(item => item.chosen)
  const count = selected.length
  useEffect(() => {
    if (post?.newProject && count && count === post.cards?.length) ready?.()
  }, [post, count, ready])
  const overflow = count + existing.length > 12
  const active = () => live.current
  const submit = async () => {
    if (lock.current || !count || overflow || !active()) return
    // Approval only. The destination project renders and stores its own copies.
    if (post?.newProject) { await commit([]); return }
    lock.current = true
    working(true); fail('')
    let saved = 0
    try {
      if (canSaveCards && !canSaveCards()) { fail('稿件已变化，请取消并重新核对。'); return }
      const seen = new Set<string>()
      const staged: Uint8Array<ArrayBuffer>[] = []
      let bytes = 0
      for (const id of existing.filter(name => name.endsWith('.png'))) {
        if (!active()) return
        seen.add(await fingerprint(await (await readCopy(id)).arrayBuffer()))
      }
      for (const { file } of selected) {
        if (!active()) return
        report('核对配图 ' + String(staged.length + 1) + ' / ' + String(count))
        let value
        try { value = await encodeStudioPhoto(file) } catch { throw Error('无法解码「' + file.name + '」，请检查图片或重新选择。') }
        bytes += value.byteLength
        if (bytes > limit) throw Error('转换后合计超过 128 MiB，请分批添加。')
        const digest = await fingerprint(value.buffer)
        if (seen.has(digest)) throw Error('「' + file.name + '」与已有或已选配图重复。')
        seen.add(digest)
        staged.push(value)
      }
      const ids: string[] = canSaveCards ? copies.current : []
      for (const data of staged.slice(ids.length)) {
        if (!active()) return
        report('正在保存配图 ' + String(ids.length + 1) + ' / ' + String(count))
        const result = await media({ op:'image',bytes:data })
        if (!result.file || ids.includes(result.file)) throw Error('未收到完整的图片副本。')
        ids.push(result.file)
        saved++
      }
      if (!active()) return
      for (const { file } of selected) await rememberCard(file)
      if (!active()) return
      const issue = await commit(ids)
      if (issue) { if (active()) fail(issue); return }
      rememberImages(ids,selected.map(item => item.file.name))
    } catch (e) {
      if (active()) fail((e instanceof Error ? e.message : '保存失败。') + '本次未加入作品。' +
        (saved ? '已导出的副本保留在资料中。' : ''))
    } finally {
      lock.current = false
      if (active()) { working(false); report('') }
    }
  }
  const submitLabel = model ? '确认保存' : '确认加入'
  const approval = local ? '保存到本机' : submitLabel
  const cardCount = count || post?.cards?.length || 0
  return <section ref={focusReview} tabIndex={-1} className={css.batch} data-studio-review data-post={!!post || undefined}
    aria-label={model ? '确认工作室操作' : '核对配图'}
    onKeyDown={(e) => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      if (large) enlarge(false)
      else cancel(error || undefined)
    }}>
    {post ? <>
      <header className={css.heading}><b>{post.channel} · 图文</b>
        <span>{post.newProject ? title : <>{title.startsWith('新建') ? '新建' : '更新'}{title.includes('临时稿《') ? '临时稿' : '作品'}</>} · 仅保存到本机</span>
      </header>
      <div className={css.post} data-large={large || undefined}>
        {count ? <Album pictures={selected} index={index} pick={pick} large={large} enlarge={enlarge} /> : <div />}
        <article hidden={large}>
          <h2>{post.copy.title || '未命名'}</h2>
          <p>{post.copy.body}</p>
          <strong>{post.copy.tags}</strong>
          {existing.length > 0 && <p>原有 {existing.length} 份素材保留，本次追加 {count} 张配图。</p>}
          {title.startsWith('修改') && <details><summary>核对修改前后文案</summary><pre>{detail}</pre></details>}
        </article>
      </div>
    </> : <>
      <small>核对配图</small>
      <h2>{title}</h2>
      <pre>{detail}</pre>
      <p>已有 {existing.length} 份素材 · 本次选中 {count} 张，按下方顺序追加。{!fixed && !preselected && '总览图默认不选，文字文件不加入。'}</p>
      <div className={css.images}>{rows.map((row,i) => <label key={row.url} data-selected={row.chosen}>
        <img src={row.url} alt={row.file.name}/>
        <span><input type="checkbox" disabled={busy || fixed} checked={row.chosen} onChange={() => {
          fail('');setRows(rows.map((r,n) => n === i ? { ...r,chosen:!r.chosen } : r))
        }}/>{row.chosen && String(selected.indexOf(row) + 1) + ' · '}{row.file.name}</span>
      </label>)}</div>
    </>}
    {progress && <p role="status">{progress}</p>}
    {(error || overflow) && <p role="alert">{error || '每篇最多 12 份素材，请减少选择。'}</p>}
    <footer>{post && <small aria-live="polite">{post.newProject ? '请在这里确认新建。未确认前不会写入，2 分钟后失效。' : local ? '等待确认已超时 · 未保存。请核对后保存到本机。' : '待你确认保存，尚未发布。'}</small>}<button type="button" onClick={() => { cancel(error || undefined) }}>取消</button>
      <button type="button" disabled={busy || !count || overflow} onClick={() => { void submit() }}>
        {post?.newProject ? '确认' + title.slice(0,2) : approval}{cardCount ? ' · ' + String(cardCount) + ' 张' : ''}</button>
    </footer>
  </section>
}
