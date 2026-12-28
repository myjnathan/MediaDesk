/** The list and the file share the same right pane. Only explicit folder selections survive closing the list. */
import { useEffect, useRef, useState } from 'react'
import { useMediaNames } from './media-names.ts'
import { media, type MediaFile } from './studio-media.ts'
import css from './ProjectStrip.module.css'

type Props = { collection: File[]; collect: (files: File[]) => void; pick: (file: File) => void; copy: (name: string) => void }

/** @param props - Window-local selection and callbacks for the common preview.
 * @returns A searchable list of authorized copies and explicitly selected local files.
 */
export function ProjectReference({ collection, collect, pick, copy }: Props) {
  const picker = useRef<HTMLInputElement>(null)
  const folderPicker = useRef<HTMLInputElement>(null)
  const { names } = useMediaNames()
  const [rows, list] = useState<MediaFile[]>([])
  const [query, search] = useState('')
  const [error, warn] = useState('')
  const [loading, wait] = useState(true)
  useEffect(() => {
    let active = true
    void media({ op:'list' }).then((data) => {
      if (active) list(data.files ?? [])
    }, () => { if (active) warn('无法读取副本。可以从本机选取。') })
      .finally(() => { if (active) wait(false) })
    return () => { active = false }
  }, [])
  function attach(files: FileList | null) {
    if (!files?.length) return
    warn(''); search('')
    const next: File[] = []
    for (const file of files) {
      if (file.webkitRelativePath.split('/').some(part => part.startsWith('.') || part === 'node_modules')) continue
      if (!/\.(txt|md|srt|vtt|docx|pptx|xlsx|pdf|png|jpe?g|webp|mp4|mov|m4v)$/i.test(file.name)) continue
      if (next.length >= 500) { warn('支持的资料超过 500 份。请改选较小的文件夹。'); return }
      next.push(file)
    }
    if (!next.length) { warn('没有找到支持的文档、字幕、图片或视频。请改选文件夹。'); return }
    collect(next.sort((a, b) => a.webkitRelativePath.localeCompare(b.webkitRelativePath)))
  }
  const hits = collection.filter(file => file.webkitRelativePath.toLowerCase().includes(query.toLowerCase()))
  const lines = rows.filter(row => (row.file + (names.get(row.file) ?? '')).toLowerCase().includes(query.toLowerCase()))
  return <div className={css.dialog + ' ' + css.reference}>
    <input hidden type="file" ref={picker} accept=".txt,.md,.srt,.vtt,.docx,.pptx,.xlsx,.pdf,.png,.jpg,.jpeg,.mp4,.mov,.m4v" onChange={(e) => {
      const file = e.target.files?.[0]
      e.target.value = ''
      if (file) pick(file)
    }} />
    <input hidden type="file" multiple ref={folderPicker} {...{ webkitdirectory: '' }} onChange={(event) => {
      attach(event.currentTarget.files)
      event.currentTarget.value = ''
    }} />
    <div className={css.choices}>
      <button type="button" onClick={() => { picker.current?.click() }}>从本机选取…</button>
      <button type="button" onClick={() => { folderPicker.current?.click() }}>{collection.length ? '更换文件夹' : '选择文件夹'}</button>
      {collection.length > 0 && <button type="button" onClick={() => { collect([]); warn(''); search('') }}>移除文件夹</button>}
    </div>
    {error && <p role="alert">{error}</p>}
    {loading ? <p>正在读取…</p> : <>
      <input type="search" value={query} placeholder="搜索文件夹和本项目副本" aria-label="搜索本项目副本" onChange={(e) => { search(e.target.value) }} />
      {collection.length > 0 && <><small>本次选取 · {hits.length} 份匹配。仅在此窗口中保留，移除不会删除文件。</small>
        {hits.map(file => <button type="button" className={css.file} key={file.webkitRelativePath} onClick={() => { pick(file) }}>
          {file.webkitRelativePath}<small>{Math.ceil(file.size / 1024)} KB</small>
        </button>)}
        {lines.length > 0 && <h3>项目副本</h3>}
      </>}
      {!hits.length && !lines.length && <p>{query ? '没有匹配的副本，请清空搜索或重选。' : '暂无工作副本。你也可以从本机选取。'}</p>}
      {lines.map(row => <button type="button" className={css.file} key={row.file} onClick={() => { copy(row.file) }}>
        {names.get(row.file) ?? row.file}<small>{new Date(row.modified).toLocaleDateString()} · {Math.ceil(row.size / 1024)} KB</small>
      </button>)}
    </>}
  </div>
}
