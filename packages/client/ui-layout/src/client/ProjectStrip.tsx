/** Switch retained projects in one workspace window. */
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import type { useProjectSwitch } from './ProjectSwitch.tsx'
import type { AppFrameProps } from './AppFrame.tsx'
import { draftCount, pageLabels, pages, type Page } from './alca-navigation.ts'
import { useAgenda } from './creator-plans.ts'
import { notesStamp, readNotes, subscribeNotes } from './studio-auxiliary.ts'
import { StudioIcon } from './StudioIcon.tsx'
import css from './ProjectStrip.module.css'

const icons = {
  创作: 'studio', 资料: 'books', 暂存作品: 'drafts', 作品: 'layers', 运营日历: 'calendar', 任务: 'tasks',
} as const

type StudioInfo = { works: number; drafts: number; create: () => void }
type Navigation = { page?: Page | undefined; navigate: (destination: Page) => void; studio?: StudioInfo | undefined }

function WorkspaceRoutes({ page, navigate, studio, locked }: Navigation & { locked: boolean }) {
  const raw = useSyncExternalStore(subscribeNotes, notesStamp)
  const notes = useMemo(() => {
    try { return readNotes(raw).filter(note => !note.removed).length }
    catch { return undefined } // The index reports read failures. Never present an unreadable collection as empty.
  }, [raw])
  const agenda = useAgenda()
  const counts: Partial<Record<Page, number | undefined>> = {
    资料: notes,
    暂存作品: draftCount(studio?.drafts, agenda.error ? undefined : (agenda.state.pending?.length ?? 0)),
    作品: studio?.works,
    运营日历: agenda.error ? undefined : agenda.state.plans.length,
  }
  return <nav inert={locked} className={css.routes} aria-label="工作空间">
    {pages.map((key) => {
      const count = counts[key]
      const description = key === '资料' ? '项目笔记' : pageLabels[key]
      return <button type="button" key={key} aria-label={pageLabels[key]} data-count={count}
        aria-description={count === undefined ? undefined : description + ' ' + String(count)}
        aria-current={key === page ? 'page' : undefined}
        onClick={() => { navigate(key) }}><StudioIcon name={icons[key]} />{pageLabels[key]}</button>
    })}
  </nav>
}

type Entry = { id: string; name: string; warm?: boolean }
type Snapshot = { current: string; rows: Entry[]; created?: string; opening?: string }
type Reply = (Snapshot & { ok: true }) | { ok: false; error?: string }
type Bridge = Window & { mediaDeskProjects?: (data: object) => Promise<Reply> }
const bridge = () => (window as Bridge).mediaDeskProjects
/** @param props - Use the recent conversation slot when available, otherwise show the current title.
 * @returns Project and conversation navigation.
 */
export function ProjectStrip({ switching, session, dismiss, recent, page, navigate, onProject, studio, operations, manage }: {
  page?: Page | undefined
  navigate?: (destination: Page) => void
  switching?: ReturnType<typeof useProjectSwitch>
  onProject?: (title: string) => void
  studio?: StudioInfo
  operations?: boolean
  manage?: () => void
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
  const locked = !!switching?.pending
  const opening = switching?.failed ? undefined : data?.rows.find(row => row.id === (switching?.pending?.target.id ?? target))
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
          onProject?.(r.rows.find(row => row.id === r.current)?.name ?? '')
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
  }, [onProject])
  useEffect(() => {
    if (!notice || dialog.current?.open) return
    const timer = window.setTimeout(() => { setNotice('') }, 5000)
    return () => { window.clearTimeout(timer) }
  }, [notice])
  const tabs = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const current = tabs.current?.querySelector('[data-current]')
    if (typeof current?.scrollIntoView === 'function') current.scrollIntoView({ inline: 'nearest', block: 'nearest' })
  }, [data?.current])
  const ask = (row?: Entry) => {
    setEdit(row?.id); setName(row?.name ?? ''); setNotice('')
    dialog.current?.showModal()
  }
  const open = async (id: string) => {
    const call = bridge()
    if (!call) return
    const row = data?.rows.find(item => item.id === id)
    if (switching && data && row && id !== data.current) {
      if (switching.failed || switching.pending?.target.id !== id) {
        setNotice('')
        setTarget(undefined)
        await switching.select(data.current, row)
      }
      return
    }
    if (switching?.pending && id === data?.current) { switching.cancel(); return }
    if (id === target) return
    const request = { id }
    selection.current = request
    generation.current++
    setTarget(id === data?.current ? undefined : id)
    setNotice('')
    try {
      const result = await call({ op: 'open', id })
      if (request !== selection.current) return
      // A retained renderer always keeps its own identity.
      if (!result.ok) setNotice(result.error || '项目未能打开，请重试。')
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
  const stay = () => { if (opening && data) void open(data.current) }
  const save = async () => {
    if (saving) return
    setSaving(true)
    setNotice('')
    try {
      const result = await bridge()?.({ op: edit ? 'rename' : 'create', name, id: edit })
      if (!result?.ok) { setNotice(result?.error ?? '未完成，请重试。'); return }
      generation.current++
      setData(result)
      onProject?.(result.rows.find(row => row.id === result.current)?.name ?? '')
      dialog.current?.close()
      const created = result.rows.find(row => row.id === result.created)
      if (created && switching) void switching.select(result.current, created)
      else if (result.created) void open(result.created)
    } catch { setNotice('未能核实操作结果，请刷新项目列表后重试。') }
    finally { setSaving(false) }
  }
  return <nav aria-label="我的项目" className={css.strip} onClickCapture={(event) => {
    if (!(event.target instanceof Element) || event.target.closest('[data-select-project]')) return
    if (locked) { event.preventDefault(); event.stopPropagation(); return }
    stay()
  }}>
    <div inert={locked} className={css.launch}>
      {studio && <button type="button" onClick={studio.create}><StudioIcon name="edit"/>新建作品</button>}
      <button type="button" aria-label="搜索对话" title="搜索对话 ⌘K" onClick={() => { send('history') }}><StudioIcon name="search"/></button>
    </div>
    {navigate && <WorkspaceRoutes locked={locked} page={page} navigate={navigate} studio={studio} />}
    <div className={css.label}><strong>我的项目</strong>
      <button type="button" title="新建项目" aria-label="新项目" onClick={() => { ask() }} disabled={saving || locked}><StudioIcon name="plus" /></button></div>
    <span role="status" className={css.progress}>{opening && '正在打开项目 ' + opening.name}</span>
    <div className={css.tabs} ref={tabs}>
      {data?.rows.map(row => <div key={row.id} role="group" aria-label={row.name} className={css.project} data-current={row.id === data.current || undefined}>
        <button type="button" title={row.name} aria-label={row.name} aria-current={row.id === data.current || undefined}
          data-select-project="" aria-busy={row === opening || undefined} onClick={() => { void open(row.id) }}>
          {row === opening && <span className={css.spinner} aria-hidden="true" />}
          {row !== opening && <StudioIcon name={row.id === data.current ? 'folderOpen' : 'folder'} />}
          <span>{row.name}</span>
          {row !== opening && switching?.hasText(row.id) && <small>已留字</small>}</button>
        {row.id !== 'default' && <button type="button" title={'重命名 ' + row.name} aria-label={'重命名 ' + row.name}
          disabled={saving || locked} onClick={() => { ask(row) }}><StudioIcon name="edit" /></button>}
        {row.id === data.current && recent && <div inert={locked} className={css.recent}>
          {recent.renderSlot('sidebar', { collapsed: false, drawer: false, animating: false, width: 0, recent: true })}
        </div>}
        {row.id === data.current && !recent && <button type="button" disabled={locked} className={css.topic}
          title={session || '当前对话'} onClick={() => { send('conversation') }}>
          <span>{session || '当前对话'}</span>
        </button>}
        {row.id === data.current && <button type="button" disabled={locked} className={css.newChat} onClick={() => { send('new-chat') }}>
          <StudioIcon name="plus"/>新建对话
        </button>}
      </div>)}
    </div>
    <span className={css.fill} />
    <div inert={locked} className={css.utilities}>
      <button type="button" onClick={() => { send('files') }} title="项目文件夹" aria-label="项目文件夹"><StudioIcon name="folder" /></button>
      <button type="button" onClick={() => { send('references') }} title="引用资料" aria-label="引用资料"><StudioIcon name="copy" /></button>
      <button type="button" onClick={() => { send('history') }} title="对话历史" aria-label="对话历史"><StudioIcon name="history"/></button>
      {manage && <button type="button" title="内容运营" aria-label="内容运营" aria-current={operations ? 'page' : undefined}
        onClick={manage}><StudioIcon name="manage" /></button>}
    </div>
    <button type="button" disabled={locked} aria-label="扩展中心" className={css.add} onClick={() => {
      dismiss?.()
      window.dispatchEvent(new CustomEvent('mediadesk:extensions', { detail: 'home' }))
    }}><StudioIcon name="grid" /><span>扩展中心</span><StudioIcon name="arrow" /></button>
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
