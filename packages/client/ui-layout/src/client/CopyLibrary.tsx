/** Search and label copies without renaming referenced files. */
import { useState } from 'react'
import { suffix, type MediaFile } from './studio-media.ts'
import { filterCopies, useMediaNames } from './media-names.ts'
import css from './CopyLibrary.module.css'

type Props = {
  files: MediaFile[]
  current: string
  busy: boolean
  open: (file: string) => void
  attach: (file: string) => void
}

/** @param props - Local exports, selected work and guarded editor callbacks. @returns Filtered file list with optional names. */
export function CopyLibrary({ files, current, busy, open, attach }: Props) {
  const { names, save, error } = useMediaNames()
  const [editor, edit] = useState<{ file: string; text: string; write: typeof save }>()
  const [type, filter] = useState('')
  const [query, search] = useState('')
  const [message, show] = useState('')
  const found = filterCopies(files, names, type, query)
  const close = () => { edit(undefined); show('') }
  const apply = (name: string) => {
    if (!editor) return
    try {
      if (!files.some(item => item.file === editor.file)) throw Error('没有找到这份副本，请刷新资料。')
      editor.write(editor.file, name)
      close()
      search('')
    } catch (reason) { show(reason instanceof Error ? reason.message : '未能保存显示名。') }
  }
  return <section aria-label="副本库" className={css.library}>
    <h3>已导出的副本 · {found.length}</h3>
    <div className={css.filters}>
      <input type="search" aria-label="搜索副本" placeholder="搜索名称、格式或编号" value={query} maxLength={100} disabled={!!editor}
        onChange={(e) => { search(e.target.value) }} />
      <select aria-label="按副本类型筛选" value={type} disabled={!!editor} onChange={(e) => { filter(e.target.value) }}>
        <option value="">全部类型</option>{['视频', '图片', '文档', '字幕'].map(group => <option key={group}>{group}</option>)}
      </select>
      {(query || type) && <button type="button" disabled={!!editor} onClick={() => { search(''); filter('') }}>清除筛选</button>}
    </div>
    {error && <p role="alert">{error}</p>}
    {!found.length && <p>未找到匹配的副本。</p>}
    {found.map(({ file, modified, size }) => {
      const caption = suffix(file) === 'srt'
      return <article key={file}>
        <div className={css.row}>
          <button type="button" className={css.file} disabled={busy || !!editor} title={file} onClick={() => { open(file) }}>
            <b>{suffix(file).toUpperCase()}</b>
            <span><strong>{names.get(file) ?? file.slice(-12)}</strong>
              <small>{names.has(file) && file.slice(-12) + ' · '}{new Date(modified).toLocaleString('zh-CN')} · {Math.ceil(size / 1024)} KB</small>
            </span>
            <span>{caption ? '在访达显示 ›' : '重新编辑 ›'}</span>
          </button>
          <div className={css.actions}>
            {!error && <button type="button" disabled={busy || !!editor}
              onClick={() => { edit({ file, text: names.get(file) ?? '', write: save }) }}>改名</button>}
            {!caption && <button type="button" title={current || '请先保存当前稿件'} disabled={busy || !current || !!editor}
              onClick={() => { attach(file) }}>加入本篇</button>}
          </div>
        </div>
        {editor?.file === file && <form onSubmit={(e) => { e.preventDefault(); apply(editor.text) }}>
          <label>副本显示名<input value={editor.text} maxLength={60} required
            onChange={(e) => { edit({ ...editor, text: e.target.value }); show('') }} /></label>
          <p>只在本机显示，磁盘文件名和发布内容不变。</p>
          {message && <p role="alert">{message}</p>}
          <div className={css.actions}>
            {names.has(file) && <button type="button" onClick={() => { apply('') }}>清除显示名</button>}
            <button type="button" onClick={close}>取消改名</button>
            <button type="submit" disabled={!editor.text.trim()}>保存名称</button>
          </div>
        </form>}
      </article>
    })}
  </section>
}
