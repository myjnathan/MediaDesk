/** The modal and its history stay inside the existing creator context. */
import { useCallback, useContext, useEffect, useRef, useState } from 'react'
import { CreatorContext } from './StudioCompanion.tsx'
import { CreatorSettings } from './CreatorSettings.tsx'
import { pinnedTools, pinTool, resolveTool, usePreferences, writingRequest } from './creator-tools.ts'
import { catalog, sectionNames, searchCatalog, trial, type CatalogItem, type Section } from './extension-catalog.ts'
import { latest } from './studio-store.ts'
import { PluginActions, StudioToolDetail, useStudioTools } from './StudioExtensions.tsx'
import { FactCheck } from './StudioDocuments.tsx'
import { excerpt } from './creator-facts.ts'
import { StudioIcon } from './StudioIcon.tsx'
import css from './ExtensionCenter.module.css'

const icons = { home: 'short', suites: 'copy', skills: 'edit', connectors: 'folder', plugins: 'plus', active: 'check' } as const
const filters = Object.keys(sectionNames) as Section[]
type Preview = { onOpenArtifact?: ((file: string) => void) | undefined }
type Navigate = (page: Section) => void

function LocalDetail({ item, navigate, close }: { item: CatalogItem; navigate: Navigate; close: () => void }) {
  const ctx = useContext(CreatorContext)
  const { state, save } = usePreferences()
  const [preview, show] = useState(false)
  const [review, confirm] = useState('')
  const [notice, tell] = useState('')
  const [checking, compare] = useState(false)
  const [sent, staged] = useState('')
  if (!ctx) return null
  if (item.page === 'connectors') {
    const text = item.id === 'notes' ? state.notes?.text : resolveTool(state, 'plan')?.note
    return <>
      <p>只在此项目内保存只读副本。断开后暂停依赖它的套件，已写入对话的内容会保留。</p>
      {item.enabled && text && <details><summary>查看可用内容</summary><pre>{text}</pre></details>}
      <button type="button" className={css.primary} onClick={() => { navigate('connectors') }}>管理连接器</button>
    </>
  }
  const resolved = resolveTool(state, item.id)
  const current = latest(ctx.work)
  const omissions = resolved?.kit.steps.includes('short') ? excerpt(current.body).omitted : []
  const pinned = pinnedTools(state).includes(item.id)
  const ask = resolved && writingRequest(ctx.work, resolved)
  const allowed = !ctx.draft && resolved && ask && (!resolved.personal || review === ask)
  return <>
    <p>使用《{current.title}》 · {ctx.work.channel} · 版本 {current.version}。仅预览，不修改原稿或发布。</p>
    {item.blocked && <p role="alert">{item.blocked}</p>}
    {ctx.draft && <p role="status">有未保存的正文。请先保存或取消编辑，再来试用。</p>}
    <div className={css.actions}>
      {resolved && !preview && <button type="button" className={css.primary} disabled={ctx.draft}
        onClick={() => { show(true); tell('') }}>{resolved.personal && !resolved.kit.steps.length?'预览写作要求':'试用这项工具'}</button>}
      {resolved && <button type="button" onClick={() => {
        try { save(pinTool(state, item.id)); tell('') }
        catch (error) { tell(error instanceof Error ? error.message : '无法更新固定工具') }
      }}>{pinned ? '取消固定' : '固定到输入栏'}</button>}
      <button type="button" onClick={() => { navigate(item.page) }}>管理{sectionNames[item.page]}</button>
      {item.blocked && <button type="button" onClick={() => {
        const kit = state.kits.find(row => row.id === item.id)
        navigate(kit?.source && !state[kit.source] ? 'connectors' : 'skills')
      }}>去配置</button>}
    </div>
    {preview && resolved && !ctx.draft && <>
      <h3>{resolved.personal && !resolved.kit.steps.length ? '写作要求预览' : '本机预览'}</h3>
      <pre>{trial(ctx.work, ctx.pages, resolved)}</pre>
      {!!omissions.length && <details open><summary>省略 {omissions.length} 句 · 请核对时间、地点和来源</summary>
        <pre>{omissions.join('\n')}</pre></details>}
      {!state.documentsDisabled && (resolved.personal || item.page === 'suites') && <>
        <button type="button" onClick={()=>{ compare(!checking) }}>{checking?'收起数字复核':'用两份样本核对数字'}</button>
        {checking && <FactCheck/>}
      </>}
      <details open={!!resolved.personal}><summary>核对将加入对话的全部文字</summary><pre>{ask}</pre></details>
      {resolved.personal && <label><input type="checkbox" checked={review === ask} onChange={(e) => {
        confirm(e.target.checked && ask ? ask : '')
      }} />已核对写作指令和原文</label>}
      <div className={css.actions}>
        {ctx.layout.renderSlot('shell.prompt', { label: '加入对话', prompt: allowed && ask !== sent ? ask : '',
          completed: (ok) => {
            if (ok && ask) staged(ask)
            tell(ok ? '已加入草稿，尚未发送。' : '当前对话不可写，请稍后重试。')
          } })}
        <button type="button" onClick={() => { close(); ctx.invoke(item.id) }}>在小雀中查看</button>
      </div>
    </>}
    {notice && <p role="status">{notice}</p>}
  </>
}

function Items({ rows, inspect }: { rows: CatalogItem[]; inspect: (id: string) => void }) {
  return <div className={css.items}>{rows.map(row =>
    <button type="button" key={row.id} aria-label={row.name} className={css.item} onClick={() => { inspect(row.id) }}>
      <span className={css.tile} data-group={row.page}><StudioIcon name={icons[row.page]} /></span>
      <span className={css.description}><span>{row.name}</span><small>{row.summary}</small></span>
      <small>{row.status}</small><StudioIcon name="next" />
    </button>)}</div>
}

function Center({ initial, dismiss, onOpenArtifact }: Preview & { initial: Section; dismiss: () => void }) {
  const ctx = useContext(CreatorContext)
  const { state, error } = usePreferences()
  const local = catalog(state)
  const studio = useStudioTools()
  const dialog = useRef<HTMLDialogElement>(null)
  const [section, select] = useState<Section>(initial)
  const [stack, setStack] = useState<string[]>([])
  const [query, search] = useState('')
  const inspect = useCallback((id: string) => { setStack(previous => [...previous, id]) }, [])
  const back = () => { setStack(previous => previous.slice(0, -1)) }
  const navigate: Navigate = useCallback((page: Section) => { select(page); setStack([]); search('') }, [])
  const items = [...local, ...studio.items]
  const id = stack.at(-1)
  const item = items.find(row => row.id === id)
  const recommended = studio.items.find(row => row.page === 'suites') ?? local.find(row => row.page === 'suites' && row.enabled)
  const searching = query.trim().length > 0
  const results = searchCatalog(items, query)
  const active = items.filter(row => row.enabled)
  const tools = studio.items.filter(row => row.page === section)
  useEffect(() => {
    const node = dialog.current
    if (!node) return
    node.showModal()
    return () => { node.close() }
  }, [])
  const close = useCallback(() => { dialog.current?.close(); dismiss() }, [dismiss])
  const openFile = useCallback((file: string) => { close(); onOpenArtifact?.(file) }, [close, onOpenArtifact])
  return <dialog ref={dialog} aria-label="扩展中心" data-shortcut-modal="extensions" className={css.dialog}
    onClick={(event) => { if (event.target === event.currentTarget) close() }}
    onCancel={(event) => { event.preventDefault(); if (id) back(); else close() }}>
    <div className={css.content}>
      <header className={css.header}>
        {id && <button type="button" onClick={back}>返回</button>}
        <h2>扩展中心</h2>
        <button type="button" onClick={close} aria-label="关闭扩展中心">关闭</button>
      </header>
      <div className={css.body}>
        <nav aria-label="扩展分类" className={css.nav}>
          {filters.map(page => <button key={page} type="button" aria-current={section === page ? 'page' : undefined}
            onClick={() => { navigate(page) }}><StudioIcon name={icons[page]} />{sectionNames[page]}</button>)}
          <small>常用工具最多固定三项，可从小雀输入栏直接使用。</small>
        </nav>
        <div className={css.main} key={id ?? section}>
          {error && <p role="alert">{error}</p>}
          {id && !item && <p role="alert">这项工具已不可用，请返回列表重新选择。</p>}
          {item && <section className={css.detail}>
            <small>{sectionNames[item.page]} · {item.origin}{item.page !== 'connectors' && ' · ' + item.status}</small>
            <h2>{item.name}</h2>
            <p>{item.summary}</p>
            {studio.items.includes(item)
              ? <StudioToolDetail onOpenArtifact={onOpenArtifact ? openFile : undefined}
                key={ctx?.scope} item={item} catalog={studio} inspect={inspect} navigate={navigate} />
              : <LocalDetail key={ctx?.scope} item={item} navigate={navigate} close={close} />}
          </section>}
          {!id && <>
            <div className={css.search}>
              <input type="search" placeholder="搜索套件、技能、连接器和插件" aria-label="搜索套件、技能、连接器和插件"
                value={query} onChange={(event) => { search(event.target.value) }} />
              {query && <button type="button" onClick={() => { search('') }}>清除搜索</button>}
            </div>
            {searching && <>
              <h3>搜索结果 · {results.length}</h3>
              {!results.length && <p>没有匹配的工具。</p>}
              <Items rows={results} inspect={inspect} />
            </>}
            {!searching && section === 'home' && <>
              {recommended && <div className={css.hero}>
                <div><small>推荐套件</small><h2>{recommended.name}</h2><p>{recommended.summary}</p>
                  <button className={css.primary} type="button" onClick={() => { inspect(recommended.id) }}>查看套件</button></div>
                <div className={css.art} aria-hidden="true"><span/><span/><b><StudioIcon name="check"/></b></div>
              </div>}
              <h3>常用工具</h3>
              <Items rows={local.filter(row => pinnedTools(state).includes(row.id))} inspect={inspect} />
              <Items rows={studio.items.filter(row => ['skill-facts','source-local','source-feishu'].includes(row.id))} inspect={inspect} />
            </>}
            {!searching && section === 'active' && <>
              <h3>已启用 · {active.length}</h3>
              <Items rows={active} inspect={inspect} />
              {!active.length && <p>暂时没有启用的工具。</p>}
            </>}
            {!searching && section === 'plugins' && <PluginActions catalog={studio}/>}
            {!searching && tools.length>0 && <>
              <h3>{section === 'connectors' ? '工作室资料源' : sectionNames[section]}</h3>
              <Items rows={tools.filter(row=>row.status!=='未提供')} inspect={inspect} />
              {section === 'connectors' && <>
                <details className={css.unavailable}><summary>未提供的服务 · {tools.filter(row=>row.status==='未提供').length}</summary>
                  <Items rows={tools.filter(row=>row.status==='未提供')} inspect={inspect}/>
                </details>
                {ctx?.layout.renderSlot('shell.extensions', { page: section, close })}
              </>}
            </>}
            {!searching && (section === 'skills' || section === 'connectors' || section === 'suites') &&
              <CreatorSettings key={section} page={section} inspect={inspect} />}
            {studio.message && <div className={css.status} role="status">{studio.message}
              {studio.retry && <button type="button" onClick={studio.retry}>重新检查</button>}
            </div>}
          </>}
        </div>
      </div>
    </div>
  </dialog>
}

/** @returns One keyboard-accessible dialog for the current studio window. */
export function ExtensionCenter({ onOpenArtifact }: Preview = {}) {
  const [page, change] = useState<Section>()
  useEffect(() => {
    const open = (event: Event) => {
      if (!(event instanceof CustomEvent)) return
      change(filters.find(section => section === event.detail) ?? 'home')
    }
    window.addEventListener('mediadesk:extensions', open)
    return () => { window.removeEventListener('mediadesk:extensions', open) }
  }, [])
  const dismiss = useCallback(() => { change(undefined) }, [])
  return page ? <Center onOpenArtifact={onOpenArtifact} key={page} initial={page} dismiss={dismiss} /> : null
}
