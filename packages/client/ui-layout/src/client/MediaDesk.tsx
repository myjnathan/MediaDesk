/** Keep one live Muse editor for each desktop project. */
import { useCallback, useEffect, useRef, useState } from 'react'
import type { AppFrameProps } from './AppFrame.tsx'
import muse from './assets/muse.svg'
import { Identity } from './CreatorAgenda.tsx'
import { readCopy } from './studio-media.ts'
import { MusePreview } from './MusePreview.tsx'
import { DeskTask } from './DeskTask.tsx'
import { ProjectStrip } from './ProjectStrip.tsx'
import { ProjectReference } from './ProjectReference.tsx'
import { ExtensionCenter } from './ExtensionCenter.tsx'
import { StudioIcon } from './StudioIcon.tsx'
import { Operations } from './Operations.tsx'
import { Studio } from './Studio.tsx'
import css from './MediaDesk.module.css'

const pages = ['创作', '资料', '作品', '任务'] as const
type Page = typeof pages[number]

/** Reuse the root session across view changes, including expanded and automatic right panels.
 * @param props - The measured frame and its authorized slots.
 * @returns Preview window with an editable work beside the actual conversation.
 */
export function MediaDesk({ frame: Frame, layout }: { frame: typeof import('./AppFrame.tsx').HarnessFrame; layout: AppFrameProps }) {
  const [page, select] = useState<Page>('创作')
  const [operations, manage] = useState(false)
  const [focus, focusWork] = useState(false)
  const [wide, expand] = useState(false)
  const [rail, showRail] = useState(() => window.innerWidth >= 1160)
  const [profile, toggle] = useState(false)
  const [notice, report] = useState('')
  const identity = useRef<HTMLDialogElement>(null)
  const previous = useRef<{ focus: boolean; wide: boolean } | undefined>(undefined)
  const running = layout.useSessions(state => Object.values(state.byId).filter(session => session.running).length)
  const title = layout.useSessions(state => Object.values(state.byId).find(s => (s.retainedBy.mainView ?? 0) > 0)?.title)
  const focused = focus && !wide && running === 0
  const dismiss = useCallback(() => { if (window.innerWidth < 1160) showRail(false) }, [])
  const navigate = useCallback((title: Page) => {
    window.dispatchEvent(new Event('mediadesk:preview-dismiss'))
    manage(false); select(title); expand(false); dismiss(); layout.actions.selectPanel(null)
  }, [dismiss, layout.actions])
  const openOperations = () => {
    const review = document.querySelector<HTMLElement>('[data-studio-review]')
    if (review) {
      review.querySelector('button')?.focus()
      return
    }
    window.dispatchEvent(new Event('mediadesk:preview-dismiss'))
    expand(false); dismiss(); manage(true)
  }
  const tasks = useCallback(() => { navigate('任务') }, [navigate])
  const materials = useCallback(() => { navigate('资料') }, [navigate])
  const back = useCallback(() => { navigate('创作') }, [navigate])
  const close = useCallback(() => { toggle(false) }, [])
  useEffect(() => {
    const modal = identity.current
    if (!modal || !profile) return
    modal.showModal()
    return () => { modal.close() }
  }, [profile])
  useEffect(() => {
    if (running > 0 || wide) focusWork(false)
  }, [running, wide])
  useEffect(() => {
    const breakpoint = window.matchMedia('(min-width:1160px)')
    const resize = () => { showRail(breakpoint.matches) }
    const keyboard = (event: KeyboardEvent) => {
      if (event.defaultPrevented || document.querySelector('dialog[open]')) return
      if (event.key === 'Escape') dismiss()
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        window.dispatchEvent(new Event('mediadesk:history'))
      }
    }
    breakpoint.addEventListener?.('change',resize)
    window.addEventListener('keydown',keyboard)
    return () => { breakpoint.removeEventListener?.('change',resize); window.removeEventListener('keydown',keyboard) }
  }, [dismiss])
  useEffect(() => {
    const reveal = () => { manage(false); focusWork(false); dismiss(); if (window.innerWidth <= 850) expand(true) }
    const open = () => { manage(false); previous.current = { focus: focused,wide }; dismiss(); focusWork(false); expand(false) }
    const restore = () => {
      if (!previous.current) return
      focusWork(previous.current.focus); expand(previous.current.wide); previous.current = undefined
    }
    // A confirmed Studio transaction owns the destination, including from a full-width chat or a file preview.
    const workReady = () => {
      previous.current = undefined
      back()
      focusWork(false)
    }
    const handlers = { tasks, 'work-ready': workReady, history: reveal, 'new-chat': reveal, conversation: reveal,
      'preview-open': open, 'preview-close': restore, 'edit-file': materials }
    for (const [name,fn] of Object.entries(handlers)) window.addEventListener('mediadesk:' + name,fn)
    return () => { for (const [name,fn] of Object.entries(handlers)) window.removeEventListener('mediadesk:' + name,fn) }
  }, [tasks, materials, back, dismiss, wide, focused])
  const openArtifact = useCallback((file: string) => {
    report('')
    void readCopy(file).then((asset) => {
      window.dispatchEvent(new CustomEvent('mediadesk:edit-file',{ detail: asset }))
    }, () => { report('无法读回生成文件。请从项目文件夹核对副本后重试。') })
  }, [])
  return <div className={css.studio} data-expanded={wide || undefined} data-work-focus={operations || focused || undefined}
    data-rail={rail || undefined}>
    <header className={css.header} data-window-drag>
      <button className={css.toggle} type="button" aria-label={rail ? '收起项目栏' : '展开项目栏'} aria-expanded={rail}
        onClick={() => { showRail(!rail) }}>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
          <rect x="3" y="4" width="18" height="16" rx="3"/><path d="M10 4v16"/></svg>
      </button>
      <nav aria-label="工作空间">
        {pages.map(title => <button type="button" key={title}
          aria-current={page === title && !wide && !operations ? 'page' : undefined}
          onClick={() => { navigate(title) }}>{title}</button>)}
        <button type="button" aria-current={operations ? 'page' : undefined} onClick={openOperations}>运营</button>
        <button type="button" aria-label="会话文件" title="浏览会话文件" onClick={() => { window.dispatchEvent(new Event('mediadesk:files')) }}>
          <StudioIcon name="folder" />
        </button>
      </nav>
      {operations
        ? <button type="button" className={css.return} onClick={back}>返回创作</button>
        : <><button type="button" className={css.focus} disabled={running > 0 && !wide} aria-pressed={focused || wide}
          aria-label={wide ? '返回工作区' : focused ? '显示 Muse' : '专注编辑'}
          title={wide ? '返回工作区' : running ? '任务进行中' : focused ? '显示 Muse' : '专注编辑'}
          onClick={() => { if (wide) expand(false); else focusWork(!focused) }}>
          <StudioIcon name={focused ? 'next' : 'eye'} />
        </button>
        <button type="button" className={css.mobile} onClick={() => { expand(!wide) }}>{wide ? '工作区' : '对话'}</button></>}
      <div className={css.settings}>{layout.renderSlot('shell.settings', {})}</div>
    </header>
    <Studio page={page} agenda={tasks} materials={materials} back={back}
      running={running} layout={layout}>{(workspace, source, onDraft) => <div className={css.body}>
        <ProjectReference layout={layout} />
        <ExtensionCenter onOpenArtifact={openArtifact}/>
        {rail && <><button type="button" aria-label="关闭侧栏" className={css.shade} onClick={dismiss}/>
          <ProjectStrip session={title} dismiss={dismiss} /></>}
        {profile && <dialog aria-label="我的分身" ref={identity} className={css.identity} onCancel={close}>
          <Identity layout={layout} close={close}/>
        </dialog>}
        {notice && <button className={css.alert} type="button" onClick={() => { report('') }}>{notice} ×</button>}
        <section className={css.muse} aria-label="Muse">
          <div className={css.row}>
            <button className={css.companion} type="button" aria-label="我的分身" title="我的分身" onClick={() => { toggle(true) }}>
              <img className={css.portrait} src={muse} alt="" />
              <strong>Muse <small>· 我的分身</small></strong><span>你的专业自媒体陪伴伙伴</span>
            </button>
            <button type="button" aria-label="历史记录" title="对话历史" onClick={() => { window.dispatchEvent(new Event('mediadesk:history')) }}>
              <StudioIcon name="history"/></button>
            <button type="button" aria-label="新对话" title="新建对话" onClick={() => { window.dispatchEvent(new Event('mediadesk:new-chat')) }}>
              <StudioIcon name="edit"/></button>
            <button type="button" aria-expanded={wide} aria-label={wide ? '收起对话' : '展开对话'} title={wide ? '收起对话' : '展开对话'}
              onClick={() => { expand(!wide) }}>
              <svg width="17" height="17" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
                <path d={wide ? 'M18 8h-6V2m0 6 6-6M2 12h6v6m0-6-6 6' : 'M12 3h5v5m0-5-6 6M8 17H3v-5m0 5 6-6'}/>
              </svg>
            </button>
          </div>
          <div className={css.frame} data-muse-expanded={wide || undefined} data-muse-compact={!wide || undefined}>
            <Frame {...layout}/>
          </div>
          <DeskTask layout={layout} hidden={false}/>
        </section>
        <section className={css.workspace} aria-label={page} hidden={wide || operations}>
          <MusePreview layout={layout} showShelf />
          <div className={css.workPage}>{workspace}</div>
        </section>
        {operations && <section className={css.operations} aria-label="内容运营">
          <Operations source={source} onDraft={onDraft} />
        </section>}
      </div>}</Studio>
  </div>
}
