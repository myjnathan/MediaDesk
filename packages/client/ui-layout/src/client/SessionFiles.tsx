/** Browse the current Host workspace. Keep the tree alive while reading a file. */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { media } from './studio-media.ts'
import { StudioIcon } from './StudioIcon.tsx'
import css from './MusePreview.module.css'

type Row = { type:string; path:string }
type Listing = { rows:Row[]; truncated:boolean }
type Tree = {
  sessionId:string
  path:string
  query:string
  selection:string[]
  open:(path:string)=>void
  toggle:(path:string)=>void
  busy:boolean
}
const collator = new Intl.Collator('zh-CN',{ numeric:true })
const image = /\.(png|webp|jpe?g)$/i
const group = (row:Row)=>Number(row.type !== 'directory')

function Level(props: Tree) {
  const { sessionId,path,query,selection,open,toggle,busy } = props
  const [result,show] = useState<Listing | null>()
  const [expanded,change] = useState<string[]>([])
  useEffect(()=>{
    const controller = new AbortController()
    const { signal } = controller
    const complete = (data?: Listing) => {
      if (!signal.aborted) show(data ?? null)
    }
    const load = () => {
      const next = new CustomEvent('mediadesk:workspace-files',{ cancelable:true,detail:{ sessionId,path,query,signal,complete } })
      if (window.dispatchEvent(next)) complete()
    }
    if (!query) load()
    const timer = query ? window.setTimeout(load,225) : undefined
    return () => { controller.abort(); window.clearTimeout(timer) }
  },[sessionId,path,query])
  if (result === undefined) return <small role="status">正在查找文件…</small>
  if (!result) return <p role="alert">暂时无法读取会话目录。请核对当前项目与对话，或重新选择文件。</p>
  const rows = result.rows.filter(item=>item.type !== 'other' && !item.path.split('/').some(part=>!part || part.startsWith('.')))
    .sort((a,b)=>group(a)-group(b)||collator.compare(a.path,b.path))
  return <>
    {!rows.length && <p>{query ? '没有匹配的文件。' : '这里还没有文件。'}</p>}
    <ul className={css.list}>{rows.map((item)=>{
      const dir = item.type === 'directory'
      const name = query ? item.path : item.path.split('/').pop()
      const checked = selection.includes(item.path)
      const visible = expanded.includes(item.path)
      return <li key={item.path}>
        <div className={css.item}>
          {!dir && image.test(item.path) && <input type="checkbox" aria-label={'选择 ' + item.path} checked={checked}
            disabled={busy || (!checked && selection.length >= 60)} onChange={()=>{ toggle(item.path) }}/>}
          <button type="button" disabled={busy} aria-expanded={dir ? visible : undefined} onClick={()=>{
            if (!dir) open(item.path)
            else change(visible ? expanded.filter(key=>key!==item.path) : [...expanded,item.path])
          }}>
            {dir && <><span aria-hidden="true">{visible ? '▾' : '▸'}</span><StudioIcon name="folder"/></>}
            <span>{name}</span>
          </button>
        </div>
        {dir && visible && <Level {...props} path={item.path} query="" />}
      </li>
    })}</ul>
    {result.truncated && <small>结果未完整列出，请缩小搜索范围。</small>}
  </>
}

/** @returns A resident navigator scoped to the selected conversation. */
export function SessionFiles({ sessionId,cwd,open,pick,submit,disabled,running }: {
  sessionId:string
  cwd:string
  open:(path:string)=>void
  pick:(file:File)=>void
  submit:(files:File[])=>void
  disabled:boolean
  running:boolean
}) {
  const [query,search] = useState('')
  const [version,reload] = useState(0)
  const [selection,select] = useState<string[]>([])
  const [error,fail] = useState('')
  const [busy,lock] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const pending = useRef<AbortController | undefined>(undefined)
  useLayoutEffect(()=>{
    lock(false)
    return ()=>{ pending.current?.abort(); pending.current = undefined }
  },[sessionId,cwd,disabled])
  // A new generation may replace files being read. Keep the selection available for a fresh snapshot.
  useLayoutEffect(() => {
    if (!running || !pending.current) return
    pending.current.abort()
    pending.current = undefined
    lock(false)
    fail('新任务可能会更新这些图片。已保留选择，请核对后重新加入。')
  },[running])
  const transfer = async () => {
    if (pending.current || disabled) return
    const controller = new AbortController()
    pending.current = controller
    lock(true)
    fail('')
    try {
      let total = 0
      const files: File[] = []
      for (const path of [...selection].sort(collator.compare)) {
        const { file,bytes } = await media({ op:'preview',sessionId,cwd,path })
        if (controller.signal.aborted) return
        if (!file || !bytes || !image.test(file)) throw Error('未能完整读取图片，请刷新后重试。')
        total += bytes.byteLength
        if (total > 128 * 1024 * 1024) throw Error('这组图片超过 128 MiB，请分批添加。')
        files.push(new File([new Uint8Array(bytes)],path))
      }
      submit(files)
    } catch (reason) {
      if (!controller.signal.aborted) fail(reason instanceof Error ? reason.message : '未能读取图片，请重试。')
    } finally {
      if (!controller.signal.aborted) { lock(false); pending.current = undefined }
    }
  }
  const toggle = useCallback((path: string) => {
    select(files => files.includes(path) ? files.filter(p => p !== path) : [...files,path])
  }, [])
  return <div className={css.tree}>
    <div className={css.controls}>
      <input type="search" aria-label="搜索会话文件" placeholder="搜索会话文件" value={query} maxLength={180}
        disabled={!sessionId || busy} onChange={(event)=>{ search(event.currentTarget.value) }}/>
      <button type="button" disabled={!sessionId || busy} onClick={()=>{ reload(version+1); fail('') }}>刷新</button>
      <button type="button" disabled={busy} onClick={()=>{ input.current?.click() }}>选择本地文件</button>
      <input ref={input} type="file" hidden onChange={(event)=>{
        const file = event.currentTarget.files?.[0]
        event.currentTarget.value = ''
        if (file) pick(file)
      }}/>
    </div>
    <div className={css.content}>
      {sessionId && cwd ? <Level key={version + ':' + query.trim()} path="." sessionId={sessionId} query={query.trim()}
        selection={selection} toggle={toggle} busy={busy} open={open}/> : <p>打开项目对话后可浏览会话文件，也可以直接选择本地文件。</p>}
    </div>
    {error && <small role="alert">{error}</small>}
    <footer>
      <small>按文件名排序 · 已选 {selection.length} 张</small>
      {selection.length > 0 && <button type="button" disabled={busy} onClick={()=>{ select([]) }}>清空选择</button>}
      <button type="button" disabled={disabled || !selection.length || busy} onClick={()=>{ void transfer() }}>
        {busy ? '正在读取…' : '加入当前作品'}
      </button>
    </footer>
  </div>
}
