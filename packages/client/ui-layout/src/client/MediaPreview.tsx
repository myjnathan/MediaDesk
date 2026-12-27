/** Read exported bytes from the active profile only while the preview is visible. */
import { useEffect, useState } from 'react'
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

/** @param props - References from one saved revision. @returns Selected exported image, document or clip. */
export function MediaPreview({ layout, edit, files, index, pick, remove, move }: {
  layout: AppFrameProps
  files: string[]
  index: number
  pick: (i: number) => void
  edit?: () => void
  remove?: (file: string) => void
  move?: (delta: -1 | 1) => void
}) {
  const current = files[index] ?? files[0]
  if (!current) return null
  return <div className={css.preview}>
    <div><Preview layout={layout} file={current} key={current} /></div>
    <nav aria-label="作品素材">{files.map((file, i) => <button type="button" key={file} aria-pressed={file === current}
      onClick={() => { pick(i) }}>{i + 1} · {suffix(file).toUpperCase()}</button>)}
    {edit && <button type="button" onClick={edit}>编辑此页</button>}
    {move && files.length > 1 && <>
      <button type="button" disabled={index === 0} onClick={() => { move(-1) }}>前移</button>
      <button type="button" disabled={index + 1 >= files.length} onClick={() => { move(1) }}>后移</button>
    </>}
    {remove && <button type="button" onClick={() => { remove(current) }}>从作品移除</button>}
    </nav>
  </div>
}
