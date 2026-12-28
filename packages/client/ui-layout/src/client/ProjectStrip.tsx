/** Switch retained projects in one workspace window. */
import { useEffect, useRef, useState } from 'react'
import type { AppFrameProps } from './AppFrame.tsx'
import { StudioIcon } from './StudioIcon.tsx'
import css from './ProjectStrip.module.css'

type Entry = { id: string; name: string }
type Snapshot = { current: string; rows: Entry[]; created?: string; opening?: string }
type Reply = (Snapshot & { ok: true }) | { ok: false; error?: string }
type Bridge = Window & { mediaDeskProjects?: (data: object) => Promise<Reply> }
const bridge = () => (window as Bridge).mediaDeskProjects
/** @param props - Use the recent conversation slot when available, otherwise show the current title.
 * @returns Project and conversation navigation.
 */
export function ProjectStrip({ session, dismiss, recent }: {
  session?: string | undefined
  dismiss?: () => void
  recent?: Pick<AppFrameProps, 'renderSlot'>
} = {}) {
  const send = (name: string) => { dismiss?.(); window.dispatchEvent(new Event('mediadesk:' + name)) }
  const [data, setData] = useState<Snapshot | undefined>(() => {
    if (!bridge()) return { current: 'default', rows: [{ id: 'default', name: '我的工作室' }] }
  })
  const [name, setName] = useState('')
  const [edit, setEdit] = useState<string>()
  const [notice, setNotice] = useState('')
  const dialog = useRef<HTMLDialogElement>(null)
  const [saving, setSaving] = useState(false)
  const [target, setTarget] = useState<string>()
  const opening = data?.rows.find(row => row.id === target)
  const generation = useRef(0)
  const selection = useRef<{ id: string } | undefined>(undefined)
  useEffect(() => {
    let alive = true
    const refresh = () => {
      const request = ++generation.current
      void bridge()?.({ op: 'list' }).then((r) => {
        if (!alive || request !== generation.current) return
        if (r.ok) {
          setData(r)
          if ('opening' in r) {
            // A newly approved first draft can supersede this page's own pending switch.
            if (r.opening && r.opening !== selection.current?.id) selection.current = undefined
            setTarget(r.opening)
          }
        } else setNotice(r.error ?? '暂时无法读取项目。')
      }, () => { if (alive && request === generation.current) setNotice('项目服务尚未就绪。') })
    }
    refresh()
    window.addEventListener('focus', refresh)
    window.addEventListener('mediadesk:projects-changed', refresh)
    return () => {
      alive = false
      window.removeEventListener('focus', refresh)
      window.removeEventListener('mediadesk:projects-changed', refresh)
    }
  }, [])
  useEffect(() => {
    if (!notice || dialog.current?.open) return
    const timer = window.setTimeout(() => { setNotice('') }, 5000)
    return () => { window.clearTimeout(timer) }
  }, [notice])
  const tabs = useRef<HTMLDivElement>(null)
  useEffect(() => {
    tabs.current?.querySelector('[data-current]')?.scrollIntoView?.({ inline: 'nearest', block: 'nearest' })
  }, [data?.current])
  const ask = (row?: Entry) => {
    setEdit(row?.id); setName(row?.name ?? ''); setNotice('')
    dialog.current?.showModal()
  }
  const open = async (id: string) => {
    const call = bridge()
    if (!call || id === target) return
    const request = { id }
    selection.current = request
    generation.current++
    setTarget(id === data?.current ? undefined : id)
    setNotice('')
    try {
      const result = await call({ op: 'open', id })
      if (request !== selection.current) return
      // A retained renderer always keeps its own identity.
      if (!result?.ok) setNotice(result?.error || '项目未能打开，请重试。')
    } catch {
      if (request === selection.current) setNotice('未能打开项目，请重试。')
    } finally {
      if (request === selection.current) {
        selection.current = undefined
        generation.current++
        setTarget(undefined)
      }
    }
  }
  const stay = () => { if (target && data) void open(data.current) }
  const save = async () => {
    if (saving) return
    setSaving(true)
    setNotice('')
    try {
      const result = await bridge()?.({ op: edit ? 'rename' : 'create', name, id: edit })
      if (!result?.ok) { setNotice(result?.error ?? '未完成，请重试。'); return }
      generation.current++
      setData(result)
      dialog.current?.close()
      if (result.created) void open(result.created)
    } catch { setNotice('未能核实操作结果，请刷新项目列表后重试。') }
    finally { setSaving(false) }
  }
  return <nav aria-label="我的项目" className={css.strip} onClickCapture={(event) => {
    if (event.target instanceof Element && !event.target.closest('[data-select-project]')) stay()
  }}>
    <button type="button" onClick={() => { send('new-chat') }}><StudioIcon name="edit"/>新建对话</button>
    <button type="button" onClick={() => { send('history') }}><StudioIcon name="proof"/>搜索对话</button>
    <div className={css.label}><strong>我的项目</strong>
      <button type="button" title="新建项目" aria-label="新项目" onClick={() => { ask() }} disabled={saving}><StudioIcon name="plus" /></button></div>
    <span role="status" className={css.progress}>{opening && '正在打开项目 ' + opening.name}</span>
    <div className={css.tabs} ref={tabs}>
      {data?.rows.map(row => <div key={row.id} className={css.project} data-current={row.id === data.current || undefined}>
        <button type="button" title={row.name} aria-label={row.name} aria-current={row.id === data.current || undefined}
          data-select-project="" aria-busy={row === opening || undefined} onClick={() => { void open(row.id) }}>{row === opening ? <span className={css.spinner} aria-hidden="true" /> : <StudioIcon name="folder" />}
          <span>{row.name}</span></button>
        {row.id !== 'default' && <button type="button" aria-label={'重命名 ' + row.name}
          disabled={saving} onClick={() => { ask(row) }}><StudioIcon name="edit" /></button>}
        {row.id === data.current && recent && <div className={css.recent}>
          {recent.renderSlot('sidebar', { collapsed: false, drawer: false, animating: false, width: 0, recent: true })}
        </div>}
        {row.id === data.current && !recent && <button type="button" className={css.topic} title={session || '当前对话'} onClick={() => { send('conversation') }}>
          <span>{session || '当前对话'}</span>
        </button>}
      </div>)}
    </div>
    <div className={css.label}><strong>当前项目</strong></div>
    <button type="button" onClick={() => { send('files') }} title="查看会话文件" aria-label="项目文件夹"><StudioIcon name="folder" /><span>项目文件夹</span></button>
    <button type="button" onClick={() => { send('references') }} aria-label="引用资料"><StudioIcon name="copy" /><span>引用资料</span></button>
    <button type="button" onClick={() => { send('history') }}><StudioIcon name="history"/>对话历史</button>
    <button type="button" onClick={() => { send('tasks') }}><StudioIcon name="check"/>发布与任务</button>
    <span className={css.fill} />
    <button type="button" aria-label="扩展中心"  className={css.add} onClick={() => {
      dismiss?.()
      window.dispatchEvent(new CustomEvent('mediadesk:extensions', { detail: 'home' }))
    }}><StudioIcon name="short" /><span>扩展中心</span></button>
    {notice && !dialog.current?.open && <button className={css.toast} type="button" onClick={() => { setNotice('') }}>{notice} ×</button>}
    <dialog ref={dialog} className={css.dialog} aria-label={edit ? '重命名项目' : '新建项目'} onCancel={() => { setNotice('') }}>
      <form onSubmit={(e) => { e.preventDefault(); void save() }}>
        <h2>{edit ? '重命名项目' : '新建项目'}</h2>
        <label>项目名称<input placeholder="例如 江南短片" value={name} maxLength={32} onChange={(e) => { setName(e.target.value) }} /></label>
        <p>{edit ? '保留作品、资料与历史。' : '在当前应用内切换，作品、对话和资料按项目保留。平台账号可跨项目复用，也可单独绑定。模型配置按项目保留。'}</p>
        {notice && <p role="alert">{notice}</p>}
        <footer><button type="button" onClick={() => { setNotice(''); dialog.current?.close() }}>取消</button>
          <button type="submit" disabled={saving || !name.trim()}>{edit ? '保存名称' : '创建并打开'}</button></footer>
      </form>
    </dialog>
  </nav>
}
