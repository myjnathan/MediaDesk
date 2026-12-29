/** Keep one live conversation editor for each desktop project. */
import { useCallback, useEffect, useRef, useState } from 'react'
import type { AppFrameProps } from './AppFrame.tsx'
import alca from './assets/alca.svg'
import { ChatDivider } from './ChatDivider.tsx'
import { AlcaRightPane } from './AlcaRightPane.tsx'
import { pageLabels, workspaceView, type Page } from './alca-navigation.ts'
import { Identity } from './CreatorAgenda.tsx'
import { readCopy } from './studio-media.ts'
import { MusePreview } from './MusePreview.tsx'
import { DeskTask } from './DeskTask.tsx'
import { useProjectSwitch } from './ProjectSwitch.tsx'
import { ProjectStrip } from './ProjectStrip.tsx'
import { ExtensionCenter } from './ExtensionCenter.tsx'
import { StudioIcon } from './StudioIcon.tsx'
import { Operations } from './Operations.tsx'
import { Studio } from './Studio.tsx'
import css from './MediaDesk.module.css'

/** Reuse the root session across view changes, including expanded and automatic right panels.
 * @param props - The measured frame and its authorized slots.
 * @returns Preview window with an editable work beside the actual conversation.
 */
export function MediaDesk({ frame: Frame, layout }: { frame: typeof import('./AppFrame.tsx').HarnessFrame; layout: AppFrameProps }) {
  const [page, select] = useState<Page>('创作')
  const [operationsView, setOperations] = useState<'idle' | 'hidden' | 'visible'>('idle')
  const operations = operationsView === 'visible'
  const closeOperations = useCallback(() => {
    setOperations(state => state === 'visible' ? 'hidden' : state)
  }, [])
  const [project, showProject] = useState('')
  const [focus, focusWork] = useState(false)
  const [wide, expand] = useState(false)
  const [rail, showRail] = useState(() => window.innerWidth >= 1160)
  const [profile, toggle] = useState(false)
  const [notice, report] = useState('')
  const [preview, markPreview] = useState(false)
  const native = layout.useStore(state => state.layoutInfo.rightbarShown)
  const viewport = layout.useStore(state => state.layoutInfo.viewportWidth)
  const chat = useRef<HTMLElement>(null)
  const closeDetails = useCallback(() => {
    const back = chat.current?.querySelector<HTMLButtonElement>('[data-studio-return-chat]')
    if (!back || back.closest('[inert]')) return false
    back.click()
    return true
  }, [])
  const fullChat = useCallback(() => {
    // Retain the tab stack, but let even a second click on an already open file reveal it again.
    if (native) window.dispatchEvent(new Event('mediadesk:preview-dismiss'))
    expand(true)
  }, [native])
  const pickMaterial = () => {
    window.dispatchEvent(new Event('alca:pick-material'))
  }
  const returnLabel = page === '创作' ? '返回创作' : '返回' + pageLabels[page]
  const fullscreen = layout.useStore(state => state.layoutInfo.rightbarFullscreen)
  const identity = useRef<HTMLDialogElement>(null)
  const previous = useRef<{ focus: boolean; wide: boolean } | undefined>(undefined)
  const running = layout.useSessions(state => Object.values(state.byId).filter(session => session.running).length)
  const session = layout.useSessions(state => Object.values(state.byId).find(s => (s.retainedBy.mainView ?? 0) > 0))
  const focused = focus && !wide
  const dismiss = useCallback(() => { if (window.innerWidth < 1160) showRail(false) }, [])
  const switching = useProjectSwitch(dismiss)
  const revealWorkspace = useCallback(() => {
    closeOperations()
    dismiss()
    focusWork(false)
    expand(false)
  }, [closeOperations, dismiss])
  const navigate = useCallback((title: Page) => {
    previous.current = undefined
    window.dispatchEvent(new Event('mediadesk:preview-dismiss'))
    closeOperations(); select(title); expand(false); dismiss(); layout.actions.selectPanel(null)
  }, [closeOperations, dismiss, layout.actions])
  const openOperations = useCallback(() => {
    const review = document.querySelector<HTMLElement>('[data-studio-review]')
    if (review) {
      review.querySelector('button')?.focus()
      return
    }
    previous.current = undefined
    window.dispatchEvent(new Event('mediadesk:preview-dismiss'))
    expand(false); dismiss(); setOperations('visible')
  }, [dismiss])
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
    if (wide) focusWork(false)
  }, [wide])
  useEffect(() => {
    const breakpoint = window.matchMedia('(min-width:1160px)')
    const resize = () => { showRail(breakpoint.matches) }
    const keyboard = (event: KeyboardEvent) => {
      if (event.defaultPrevented || document.querySelector('dialog[open],[data-project-switch]')) return
      if (event.key === 'Escape') {
        if (event.isComposing || event.repeat || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey
          || document.querySelector('[aria-modal="true"], [role="menu"], [role="listbox"], [data-studio-review]')
          || chat.current?.querySelector('[data-history]')) return
        if (rail && window.innerWidth < 1160) { dismiss(); return }
        if (operations || focused || fullscreen || (!wide && (window.innerWidth <= 850
          || (event.target instanceof Element && event.target !== document.body && !chat.current?.contains(event.target))))) return
        if (closeDetails()) event.preventDefault()
        else if (wide) { expand(false); event.preventDefault() }
      }
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        window.dispatchEvent(new Event('mediadesk:history'))
      }
    }
    if (typeof breakpoint.addEventListener === 'function') breakpoint.addEventListener('change', resize)
    window.addEventListener('keydown',keyboard)
    return () => {
      if (typeof breakpoint.removeEventListener === 'function') breakpoint.removeEventListener('change', resize)
      window.removeEventListener('keydown', keyboard)
    }
  }, [dismiss, rail, operations, focused, fullscreen, wide, closeDetails])
  useEffect(() => {
    const afterDetails = () => { if (window.innerWidth > 850) expand(false) }
    const reveal = () => { closeOperations(); focusWork(false); dismiss(); if (window.innerWidth <= 850) fullChat() }
    const open = () => {
      markPreview(true)
      previous.current ??= { focus: focused, wide }
      revealWorkspace()
    }
    const restore = () => {
      markPreview(false)
      if (!previous.current) return
      focusWork(previous.current.focus); expand(previous.current.wide); previous.current = undefined
    }
    // A confirmed Studio transaction owns the destination, including from a full-width chat or a file preview.
    const workReady = () => {
      previous.current = undefined
      back()
      focusWork(false)
    }
    const handlers = { tasks, 'trajectory-closed': afterDetails, 'work-ready': workReady, history: reveal, 'new-chat': reveal, conversation: reveal,
      'preview-open': open, 'preview-close': restore, 'edit-file': materials }
    for (const [name,fn] of Object.entries(handlers)) window.addEventListener('mediadesk:' + name,fn)
    return () => { for (const [name,fn] of Object.entries(handlers)) window.removeEventListener('mediadesk:' + name,fn) }
  }, [tasks, materials, back, closeOperations, dismiss, wide, focused, revealWorkspace, fullChat])
  const openArtifact = useCallback((file: string) => {
    report('')
    void readCopy(file).then((asset) => {
      window.dispatchEvent(new CustomEvent('mediadesk:edit-file',{ detail: asset }))
    }, () => { report('无法读回生成文件。请从项目文件夹核对副本后重试。') })
  }, [])
  const railAction = rail ? '收起项目栏' : '展开项目栏'
  const focusAction = focused ? '显示小雀' : '专注编辑'
  const chatAction = wide ? '收起对话' : '展开对话'
  const view = workspaceView(page, { operations, wide, native, preview })
  return <div className={css.studio} data-expanded={wide || undefined} data-work-focus={operations || focused || undefined}
    data-rail={rail || undefined}>
    <Studio page={page} mediaHidden={view.mediaHidden} agenda={tasks} materials={materials} back={back}
      running={running} layout={layout}>{(workspace, source, onDraft, studio) => <div className={css.body}>
        <ExtensionCenter onOpenArtifact={openArtifact}/>
        <button className={css.toggle} type="button" aria-label={railAction} title={railAction} aria-expanded={rail}
          onClick={() => { showRail(!rail) }}><StudioIcon name="rail" /></button>
        {rail && <button type="button" aria-label="关闭侧栏" className={css.shade} onClick={dismiss}/>}
        <aside className={css.rail} hidden={!rail}>
          <div className={css.railHead} data-window-drag />
          <ProjectStrip switching={switching} session={session?.title} dismiss={dismiss} recent={{ renderSlot: layout.renderSlot }}
            studio={studio} page={view.page} navigate={navigate} onProject={showProject}
            operations={operations} manage={openOperations} />
        </aside>
        {profile && <dialog aria-label="我的分身" ref={identity} className={css.identity} onCancel={close}>
          <Identity layout={layout} close={close}/>
        </dialog>}
        {notice && <button className={css.alert} type="button" onClick={() => { report('') }}>{notice} ×</button>}
        {switching.panel}
        <section inert={!!switching.pending} ref={chat} className={css.muse} aria-label="小雀">
          <header className={css.chatHead} data-window-drag>
            <button className={css.companion} type="button" aria-label="我的分身" title="Alca · 小雀，我的分身" onClick={() => { toggle(true) }}>
              <img className={css.portrait} src={alca} alt="" />
              <strong>小雀</strong><span>我的分身</span>
            </button>
            <button type="button" aria-label="历史记录" title="对话历史" onClick={() => { window.dispatchEvent(new Event('mediadesk:history')) }}>
              <StudioIcon name="history"/></button>
            <button type="button" aria-label="新对话" title="新建对话" onClick={() => { window.dispatchEvent(new Event('mediadesk:new-chat')) }}>
              <StudioIcon name="edit"/></button>
            <button type="button" aria-expanded={wide} aria-label={chatAction} title={chatAction} onClick={() => {
              if (wide) { closeDetails(); expand(false) } else fullChat()
            }}>
              <svg width="17" height="17" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
                <path d={wide ? 'M18 8h-6V2m0 6 6-6M2 12h6v6m0-6-6 6' : 'M12 3h5v5m0-5-6 6M8 17H3v-5m0 5 6-6'}/>
              </svg>
              {wide && <span>返回工作台</span>}
            </button>
          </header>
          <div className={css.frame} data-muse-expanded={wide || undefined} data-muse-compact={!wide || undefined}>
            <Frame {...layout}/>
          </div>
          <DeskTask layout={layout} hidden={false}/>
        </section>
        {viewport > 850 && !wide && !operations && !focused && !fullscreen && <ChatDivider viewport={viewport} rail={rail}/>}
        <MusePreview layout={layout} showShelf={!!session}>{(files, panel) =>
          <div inert={!!switching.pending} className={css.right} hidden={wide}>
            <header className={css.header} data-window-drag>
              {native && !fullscreen && <button type="button" className={css.back}
                onClick={() => { window.dispatchEvent(new Event('mediadesk:preview-dismiss')) }}>
                <StudioIcon name="next" />{returnLabel}
              </button>}
              {(view.page === '暂存作品' || view.page === '作品' || view.page === '运营日历') &&
              <button type="button" className={css.back} aria-label="返回创作" title="返回创作" onClick={back}>
                <StudioIcon name="next"/>
              </button>}
              <div className={css.breadcrumb}>
                <span title={project || 'Alca'}>{project || 'Alca'}</span>
                <StudioIcon name="arrow" /><strong>{view.title}</strong>
              </div>
              <div className={css.files} hidden={native || operations}>{files}</div>
              {operations && <button type="button" className={css.return} onClick={back}>返回创作</button>}
              {native && !fullscreen && session && <button type="button" className={css.return} onClick={pickMaterial}>
                从会话选素材
              </button>}
              {!operations && <button type="button" className={css.focus} aria-pressed={focused}
                aria-label={focusAction} title={focusAction} onClick={() => { focusWork(!focused) }}>
                <StudioIcon name={focused ? 'rail' : 'eye'} />
              </button>}
              {!operations && <button type="button" className={css.mobile} onClick={fullChat}>对话</button>}
              <button type="button" aria-label="会话文件" title="浏览会话文件" onClick={() => { window.dispatchEvent(new Event('mediadesk:files')) }}>
                <StudioIcon name="folder" />
              </button>
              <div className={css.settings}>{layout.renderSlot('shell.settings', {})}</div>
            </header>
            <section className={css.workspace} aria-label={pageLabels[page]} hidden={operations}
              data-creation={page === '创作' || undefined}>
              <AlcaRightPane layout={layout} onReveal={revealWorkspace} returnLabel={returnLabel} pick={session && pickMaterial}>
                {panel}
                <div className={css.workPage}>{workspace}</div>
              </AlcaRightPane>
            </section>
            {operationsView !== 'idle' && <section className={css.operations} aria-label="内容运营" hidden={!operations}>
              <Operations source={source} onDraft={onDraft} />
            </section>}
          </div>}</MusePreview>
      </div>}</Studio>
  </div>
}
