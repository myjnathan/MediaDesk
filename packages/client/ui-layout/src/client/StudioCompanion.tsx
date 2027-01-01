/** The resident session owns typing. This context owns only local work selections and proposals. */
import { latest } from './studio-store.ts'
import { StudioIcon } from './StudioIcon.tsx'
import { useAgenda } from './creator-plans.ts'
import { createContext, useContext, useRef, useState } from 'react'
import type { PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { AppFrameProps } from './AppFrame.tsx'
import type { Copy, Work } from './studio-store.ts'
import { missing, openExtensions, pinnedTools, writingRequest, proposal, resolveTool, skills, skillIds, usePreferences } from './creator-tools.ts'
import { galleryFor } from './studio-gallery.ts'
import css from './StudioCompanion.module.css'

export type ToolRun = { id: string; scope: string }
type Lens = {
  related?: React.ReactNode
  work: Work
  scope: string
  draft: boolean
  mediaPreview?: { steps: string[]; label: string; rendering: boolean } | undefined
  receiving?: boolean
  unsaved?: boolean
  editing?: { edition?: Work['edition']; channel: Work['channel']; title: string } | undefined
  index: number
  pages: string[]
  layout: AppFrameProps
  run?: ToolRun | undefined
  invoke: (id: string) => void
  end: () => void
  showPage: (n: number) => void
  handoff: { file: string } | undefined
  agenda: () => void
  materials: () => void
  create: () => void
  fromDocument?: (copy: Copy) => void
  open: () => void
  propose: (copy: Copy) => void
}
export const CreatorContext = createContext<Lens | undefined>(undefined)

/** @param props - Original conversation commands and attachment gate. @returns The command menu with local tools. */
export function StudioAdd({ captions, commands, commandDisabled, files, filesDisabled }: PropsRuntime<'studio.add'>) {
  const ctx = useContext(CreatorContext)
  const { state } = usePreferences()
  const popup = useRef<HTMLDivElement>(null)
  const [open, show] = useState(false)
  if (!ctx) return <button type="button" disabled={commandDisabled} onClick={commands}>＋</button>
  const close = () => {
    const menu = popup.current
    if (menu && 'hidePopover' in menu) menu.hidePopover()
  }
  const manage = (page: Parameters<typeof openExtensions>[0]) => { close(); openExtensions(page) }
  const call = (id: string) => { close(); ctx.invoke(id) }
  return <>
    <button type="button" className={css.add} aria-label="添加创作工具" aria-expanded={open} onClick={(e) => {
      const el = popup.current
      if (!el) return
      if (el.matches(':popover-open')) { close(); return }
      const rect = e.currentTarget.getBoundingClientRect()
      el.style.left = String(Math.max(8, Math.min(window.innerWidth - 330, rect.left))) + 'px'
      el.style.bottom = String(Math.max(8, Math.min(window.innerHeight - 280, window.innerHeight - rect.top + 8))) + 'px'
      el.showPopover()
      el.querySelector('button')?.focus()
    }}>＋</button>
    <button type="button" className={css.computer} aria-label="电脑操作" title="电脑操作"
      onClick={() => { close(); window.dispatchEvent(new Event('mediadesk:computer')) }}>
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" aria-hidden="true">
        <path d="M10 17H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v8M6 21h5M13 10l2 12 3-4 4-2z" />
      </svg><span>电脑操作</span>
    </button>
    <div ref={popup} popover="auto" onToggle={(e) => { show(e.newState === 'open') }} className={css.menu} aria-label="创作工具">
      <div className={css.first}>
        <button type="button" onClick={() => { close(); ctx.materials() }}>导入素材</button>
        <button type="button" disabled={filesDisabled} onClick={() => { close(); files() }}>添加对话附件</button>
        <button type="button" onClick={() => { manage('home') }}>扩展中心</button>
      </div>
      {captions && <button type="button" className={css.choice} onClick={() => { close(); captions() }}>提取首条字幕</button>}
      <div className={css.heading}>套件<button type="button" onClick={() => { manage('suites') }}>管理套件</button></div>
      {state.kits.filter(k => k.enabled).map((kit) => {
        const absent = missing(state, kit)
        return <button type="button" key={kit.id} className={css.choice} aria-label={kit.name} onClick={() => { call(kit.id) }}>
          <span>{kit.name}</span><small>{absent.length ? '缺少 ' + absent.join('、') : kit.steps.map(id => skills[id][0]).join(' · ')}</small>
        </button>
      })}
      <div className={css.heading}>技能<button type="button" onClick={() => { manage('skills') }}>管理技能</button></div>
      <div className={css.first}>{skillIds.filter(id => !state.disabled.includes(id)).map(id =>
        <button type="button" key={id} onClick={() => { call(id) }}>{skills[id][0]}</button>)}</div>
      {state.personal?.filter(row => row.enabled).map(row => <button className={css.choice}
        type="button" aria-label={row.name} key={row.id} onClick={() => { call(row.id) }}>
        <span>{row.name}</span><small>{row.about || '个人技能'}</small>
      </button>)}
      <div className={css.heading}>连接器<button type="button" onClick={() => { manage('connectors') }}>管理连接器</button></div>
      <p>{state.notes?.name ?? '未连接本机笔记'} · 示例资料库{state.examples ? '已连接' : '未连接'}</p>
    </div>
  </>
}

function Result({ ctx }: { ctx: Lens }) {
  const { state } = usePreferences()
  const [checked, check] = useState('')
  const [notice, report] = useState('')
  if (!ctx.run || ctx.run.scope !== ctx.scope) return null
  const { work, pages, layout, run } = ctx
  const current = latest(work)
  const resolved = resolveTool(state, run.id)
  if (!resolved) {
    const kit = state.kits.find(k => k.id === run.id)
    const needed = kit && missing(state, kit)
    const config = kit?.enabled && (!kit.personal || state.personal?.some(row => row.id === kit.personal && row.enabled)) && kit.steps.every(s => !state.disabled.includes(s)) ? 'connectors' : 'skills'
    return <div className={css.card}>
      <b>已暂停{kit && ' · ' + kit.name}</b>
      <p>{needed?.length ? '缺少 ' + needed.join('、') : '这项工具已停用或移除。'}</p>
      <button type="button" onClick={() => { openExtensions(config) }}>去配置</button>
      <button type="button" onClick={ctx.end}>返回</button>
    </div>
  }
  const { kit, note, personal } = resolved
  const first = current.body.split(/\n/)[0] ?? ''
  const prepare = (type: 'short' | 'title' | 'opening') => {
    const proposed = proposal(work, type)
    if (proposed.title === current.title && proposed.body === current.body) { report('当前文字已经很精简，可以直接编辑。'); return }
    ctx.propose(proposed)
  }
  const ask = writingRequest(work, resolved)
  return <div className={css.card}>
    <div className={css.heading}><b>{kit.name}</b><button type="button" onClick={ctx.end}>收起结果</button></div>
    {note && <blockquote>只读参考 · {note}</blockquote>}
    {kit.steps.map(id => <div key={id} className={css.step}>
      {kit.steps.length > 1 && <b>{skills[id][0]}</b>}
      {id === 'proof' ? <div>{pages.length ? pages.map((name, i) => <button key={i} type="button"
        className={css.page} aria-label={'定位第 ' + String(i + 1) + ' 页'} onClick={() => { ctx.showPage(i) }}>
        {i + 1}　{name}</button>) : <p>当前版本没有配图或视频。</p>}</div>
        : id === 'check' ? <>
          <p>正文 {Array.from(current.body).length} 字符 · {pages.length} 份素材 · {current.tags.match(/#[^\s#]+/g)?.length ?? 0} 个话题</p>
          <p>{first.length > 64 ? '首段偏长，可以让第一句话单独成段。' : '先读一遍开头，再核对最后一页和结尾是否呼应。'}</p>
          <button type="button" onClick={() => { prepare('opening') }}>预览新开头</button>
        </> : id === 'idea' ? <p>围绕「{current.title}」试做一期对照。给出两种做法，邀请读者先选一个，再揭晓你的选择和原因。</p>
          : <button type="button" onClick={() => { prepare(id) }}>{id === 'short' ? '预览精简版' : '预览新标题'}</button>}
    </div>)}
    {personal && <div className={css.review}>
      <b>核对将加入对话的全部文字</b>
      <pre>{ask}</pre>
      <label><input type="checkbox" checked={checked === ask} onChange={(e) => { check(e.target.checked ? ask : '') }} />已核对写作指令和原文</label>
    </div>}
    <div className={css.foot}>{layout.renderSlot('shell.prompt', { label: '加入对话', prompt: !personal || checked === ask ? ask : '',
      completed: (ok) => { report(ok ? '已加入草稿，尚未发送。' : '当前对话不可写，请稍后重试。') } })}
    <small>本地处理 · 版本 {current.version}</small></div>
    {notice && <p role="status">{notice}</p>}
  </div>
}

/** @param props - The empty state also shows the current work. @returns Contextual help and pinned commands. */
export function StudioWelcome({ blank }: PropsRuntime<'studio.welcome'>) {
  const ctx = useContext(CreatorContext)
  const { state, error } = usePreferences()
  const { state: { memory } } = useAgenda()
  if (!ctx || ctx.receiving) return null
  const { work, draft, run, scope, mediaPreview } = ctx
  const current = latest(work)
  const pins = pinnedTools(state)
  const sample = work.id.startsWith('sample-') && current.version === 1
  const advice = [
    '小船前面的水面留得很宽，读者的视线会顺着船头走。试试把这个细节写进开头。',
    '这一页可以只讲一个构图细节。把你当时为什么停下来拍照写进去，读者更容易跟上。',
    '前面已经交代了画面，这一页可以给读者一个下次拍照就能试的小方法。',
  ]
  return <div className={css.companion}>
    {blank && <div className={css.intro} data-adjusting={!!mediaPreview || undefined}>
      <small>{draft ? '正在编辑' : sample ? '一起看一篇示例' : '继续上次的创作'}</small>
      <h2>{memory?.name.trim() ? memory.name.trim() + '，' : ''}{draft ? '写好这一段，我来帮你检查。' : sample ? '今天，想从哪里开始？' : '我们接着写吧。'}</h2>
      <p>{draft ? '可以直接改文案，保存版本后再准备发布。' : sample ? advice[Math.min(ctx.index, 2)]
        : '随时可以改文案或调整配图顺序。准备好后，点击「发布准备」选择素材。'}</p>
      <button type="button" className={css.work} onClick={ctx.open}>
        {!ctx.editing && work.id.startsWith('sample-') && current.media === undefined && <img src={galleryFor(work)[ctx.index]?.[0] ?? galleryFor(work)[0][0]} alt="" />}
        <span><b>{ctx.editing ? ctx.editing.title || '未命名' : current.title}</b>
          <small>{ctx.editing ? ctx.editing.channel + ' · 临时稿' : work.channel + ' · 版本 ' + String(current.version)}{ctx.pages.length ? ' · 第 ' + String(ctx.index + 1) + ' 页' : ''}</small></span>›
      </button>
      {ctx.related}
      {!draft && <div className={css.new}><button type="button" onClick={ctx.create}>新写一篇</button>
        <button type="button" onClick={ctx.materials}>处理素材</button></div>}
    </div>}
    {!blank && ctx.related}
    {mediaPreview && <div className={css.changes} aria-label="小雀的本地修改记录" role="status">
      {mediaPreview.steps.slice(blank ? -3 : -1).map((step, i) => <p key={i}>{step}</p>)}
      <small>小雀 · 本地预览</small>
      <div>{mediaPreview.label} · {mediaPreview.rendering ? '正在生成副本' : '原稿未改动，可在右侧对比后采用。'}</div>
    </div>}
    {error && <p role="alert">{error}</p>}
    {run && scope === run.scope && <Result key={scope + run.id} ctx={ctx} />}
    <div className={css.pins} data-writing-tools>
      {pins.map((id) => {
        const tool = resolveTool(state, id)
        if (!tool) return null
        return <button key={id} type="button" disabled={draft} aria-label={'使用' + tool.kit.name}
          onClick={() => { ctx.invoke(id) }}><StudioIcon name={skillIds.find(key => key === id) ?? 'edit'} />{tool.kit.name}</button>
      })}
      {!pins.length && <button type="button" onClick={() => { openExtensions('skills') }}>固定常用技能</button>}
    </div>
  </div>
}
