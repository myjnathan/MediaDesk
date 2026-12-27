/** Compact access to the current workspace without mounting a second file browser. */
import { useEffect, useRef, useState } from 'react'
import { sessionDirectories, sessionFiles, type SessionEntry } from './session-shelf.ts'
import { StudioIcon } from './StudioIcon.tsx'
import css from './SessionShelf.module.css'

type Scope = {
  sessionId: string
  cwd: string
  running: boolean
  /** A file open in the adjacent preview, if any. */
  current?: string | undefined
}
type Listing = { rows: readonly SessionEntry[]; truncated: boolean }
type Result = { files: string[]; folders: string[]; truncated: boolean }

const zh = {
  group: '会话文件', browse: '浏览、搜索和批量选择会话文件', all: '全部文件',
  refresh: '刷新', refreshFiles: '刷新会话文件', retry: '重试', up: '返回上级目录',
  pending: '正在读取…', idle: '打开对话后显示文件', generating: '生成中…',
  empty: '暂无文件', failed: '暂时无法读取', more: '查看更多文件',
} as const
const image = /\.(png|webp|jpe?g)$/i
const supported = /\.(md|txt|srt|vtt|html?|zip|pdf|docx|xlsx|pptx|png|webp|jpe?g|mov|mp4|m4v)$/i
const artwork = /图片|配图|图卡|海报|素材|图文|images?|photos?|pictures?|cards?|slides?|output|assets?/i
// Keep automatic reads bounded even when the workspace is an entire source tree.
const maxFolders = 4
const maxEntries = 24

function list(sessionId: string, path: string, signal: AbortSignal): Promise<Result | undefined> {
  return new Promise(resolve => {
    const cancel = () => { resolve(undefined) }
    signal.addEventListener('abort', cancel, { once: true })
    const complete = (result?: Listing) => {
      signal.removeEventListener('abort', cancel)
      if (signal.aborted || !result) { resolve(undefined); return }
      // The desktop reader also rejects control characters and bidirectional overrides.
      const rows = result.rows.filter(row => (path === '.' || row.path.startsWith(path + '/'))
        && row.path.length <= 4096 && !/[\u0000-\u001f\u202a-\u202e\u2066-\u2069]/u.test(row.path))
      const files = sessionFiles(rows).sort((a, b) => Number(supported.test(b)) - Number(supported.test(a)))
      resolve({ files, folders: sessionDirectories(rows), truncated: result.truncated })
    }
    const event = new CustomEvent('mediadesk:workspace-files', {
      cancelable: true, detail: { sessionId, path, signal, complete, query: '' },
    })
    if (window.dispatchEvent(event)) complete()
  })
}

function browse() {
  window.dispatchEvent(new Event('mediadesk:files'))
}

function Files({ sessionId, cwd, running, current }: Scope) {
  const [path, enter] = useState('.')
  const [revision, refresh] = useState(0)
  const [result, show] = useState<Result | null>()
  const entries = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const ready = () => { refresh(value => value + 1) }
    window.addEventListener('mediadesk:work-ready', ready)
    return () => { window.removeEventListener('mediadesk:work-ready', ready) }
  }, [])
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    const load = async () => {
      const root = await list(sessionId, path, signal)
      if (signal.aborted) return
      show(root ?? null)
      if (!root || path !== '.' || root.files.length >= maxEntries) return
      // Surface the first album immediately. Never read file contents until a click.
      const queue = root.folders.filter(folder => artwork.test(folder) || root.folders.length <= maxFolders || !root.files.length)
      queue.sort((a, b) => Number(artwork.test(b)) - Number(artwork.test(a)))
      for (let count = 0; count < maxFolders; count++) {
        const folder = queue.shift()
        if (!folder) break
        const nested = await list(sessionId, folder, signal)
        if (signal.aborted) return
        if (!nested) continue
        const files = nested.files.filter(file => image.test(file) || (!root.files.length && supported.test(file)))
        if (files.length) {
          show({ ...root, files: [...new Set([...root.files, ...files])], truncated: root.truncated || nested.truncated })
          break
        }
        queue.push(...nested.folders.slice(0, maxFolders))
      }
    }
    void load()
    return () => { controller.abort() }
  }, [sessionId, path, running, revision])

  const visit = (folder: string) => {
    if (entries.current) {
      entries.current.scrollLeft = 0
      entries.current.focus({ preventScroll: true })
    }
    show(undefined)
    enter(folder)
  }
  const preview = (path: string) => {
    window.dispatchEvent(new CustomEvent('mediadesk:preview-file', { detail: { sessionId, cwd, path } }))
  }
  const files = result?.files ?? []
  const folders = result?.folders ?? []
  const parent = path.slice(0, path.lastIndexOf('/'))
  const more = result && (result.truncated || files.length + folders.length > maxEntries)
  return <>
    {path !== '.' && <button type="button" className={css.up} aria-label={zh.up} title={path}
      onClick={() => { visit(path.includes('/') ? parent : '.') }}>
      <span aria-hidden="true">‹</span><span className={css.name}>{path.split('/').pop()}</span>
    </button>}
    <div className={css.entries} ref={entries} tabIndex={-1}>
      {!result && <span role="status">{result === null ? zh.failed : zh.pending}</span>}
      {result && !files.length && !folders.length && <span role="status">{running ? zh.generating : zh.empty}</span>}
      {files.slice(0, maxEntries).map(file => <button type="button" key={file} className={css.entry} title={file}
        aria-label={file} aria-current={file === current || undefined} onClick={() => { preview(file) }}>
        <span className={css.name}>{file.split('/').pop()}</span>
      </button>)}
      {folders.slice(0, Math.max(0, maxEntries - files.length)).map(folder => <button type="button" key={folder}
        className={css.entry} title={folder} onClick={() => { visit(folder) }}>
        <StudioIcon name="folder" /><span className={css.name}>{folder.split('/').pop()}</span>
      </button>)}
      {more && <button type="button" onClick={browse}>{zh.more}</button>}
    </div>
    <button type="button" title={zh.refreshFiles} onClick={() => { show(undefined); refresh(value => value + 1) }}>
      {result === null ? zh.retry : zh.refresh}
    </button>
  </>
}

/**
 * @param props - The sole main conversation and its projected working directory.
 * @returns A file strip with a separate browsing lifetime per session and directory.
 */
export function SessionShelf(props: Scope) {
  const { sessionId, cwd } = props
  return <div className={css.shelf} role="group" aria-label={zh.group}>
    <button type="button" title={zh.browse} onClick={browse}>
      <StudioIcon name="folder" /><span>{zh.all}</span>
    </button>
    {sessionId && sessionId !== 'pending' && sessionId !== 'new' && cwd
      ? <Files key={JSON.stringify([sessionId, cwd])} {...props} />
      : <span className={css.entries}>{zh.idle}</span>}
  </div>
}
