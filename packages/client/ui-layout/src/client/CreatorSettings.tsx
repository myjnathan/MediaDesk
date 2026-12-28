/** Studio controls for project-specific skills, kits and reference notes. */
import { randomUUID } from '@deepseek-ai/dsh-util-crypto'
import { useState } from 'react'
import { missing, pinTool, skills, skillIds, sources, usePreferences, withKit, type Kit, type Page, type Preferences, type Source } from './creator-tools.ts'
import { PersonalSkills } from './PersonalSkills.tsx'
import css from './CreatorSettings.module.css'

const headings = { suites: '套件', skills: '技能', connectors: '连接器' }
function flip<T>(items: T[], id: T) { return items.includes(id) ? items.filter(i => i !== id) : [...items, id] }

/** @param props - Selected settings page. @returns Ordered editor, switches, or reversible local note access. */
export function CreatorSettings({ page, inspect, preset, close }: {
  page: Page
  inspect?: ((id: string) => void) | undefined
  preset?: Kit
  close?: () => void
}) {
  const { state, save, error } = usePreferences()
  const [edit, update] = useState<Kit | undefined>(preset)
  const [warning, alert] = useState('')
  const [removing, remove] = useState(false)
  const [asking, ask] = useState(false)
  const commit = (value: () => Preferences) => {
    try { save(value()); alert(''); update(undefined); remove(false); ask(false); if (preset) close?.() }
    catch (reason) { alert(reason instanceof Error ? reason.message : '无法保存设置。') }
  }
  const begin = (kit?: Kit) => { update(kit); alert(''); remove(false) }
  const importNote = async (file: File) => {
    if (!/\.(txt|md)$/i.test(file.name) || file.size > 256 * 1024) { alert('请选择 256 KiB 以内的 TXT 或 Markdown 文件。'); return }
    try {
      const text = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer()).trim()
      if (!text) { alert('笔记内容为空。'); return }
      commit(() => ({ ...state, notes: { name: file.name, text } }))
    } catch { alert('无法读取笔记，请检查 UTF-8 编码。') }
  }
  const toggle = (kit: Kit) => { commit(() => withKit(state, { ...kit, enabled: !kit.enabled })) }
  const custom = edit && !['review', 'plan', 'notes'].includes(edit.id) && state.kits.some(k => k.id === edit.id)
  const heading = (id: string, name: string) => inspect
    ? <button type="button" className={css.link} onClick={() => { inspect(id) }}>{name}</button>
    : <b>{name}</b>
  return <section className={css.settings} aria-label={'管理' + headings[page]}>
    <div className={css.row}><h2>{headings[page]}</h2>
      {page === 'suites' && !edit && <button type="button" className={css.primary}
        onClick={() => { begin({ id: randomUUID(), name: '', steps: [], enabled: true }) }}>新建套件</button>}
    </div>
    {(warning || error) && <p role="alert">{warning || error}</p>}
    {page === 'suites' && (edit ? <form className={css.builder} onSubmit={(e) => { e.preventDefault(); commit(() => withKit(state, edit)) }}>
      <label>套件名称<input maxLength={28} value={edit.name} onChange={(e) => { update({ ...edit, name: e.target.value }) }} /></label>
      <h3>按点击顺序添加技能</h3>
      <div className={css.row}>{skillIds.map(id => <button key={id} type="button" aria-pressed={edit.steps.includes(id)}
        onClick={() => { update({ ...edit, steps: flip(edit.steps, id) }) }}>
        {edit.steps.includes(id) && String(edit.steps.indexOf(id) + 1) + ' · '}{skills[id][0]}
      </button>)}</div>
      <p>{edit.steps.map(id => skills[id][0]).join(' → ') || '点击已选技能可以移除它。'}</p>
      {(!!state.personal?.length || edit.personal) && <label>附加个人技能<select value={edit.personal ?? ''} onChange={(e) => {
        const next = { ...edit }
        if (e.target.value) next.personal = e.target.value
        else delete next.personal
        update(next)
      }}>
        <option value="">不附加写作指令</option>
        {edit.personal && !state.personal?.some(row => row.id === edit.personal) && <option value={edit.personal}>已移除，请重新选择</option>}
        {state.personal?.map(row => <option key={row.id} value={row.id}>{row.name}{row.enabled ? '' : ' · 未启用'}</option>)}
      </select></label>}
      <label>参考资料<select value={edit.source ?? ''} onChange={(e) => {
        const next = { ...edit }
        if (e.target.value) next.source = e.target.value as Source
        else delete next.source
        update(next)
      }}>
        <option value="">不引用资料</option>
        <option value="examples">示例资料库</option>
        <option value="notes">本机笔记</option>
      </select></label>
      {missing(state, edit).length > 0 && <p>缺少 {missing(state, edit).join('、')}。保存后仍需自行启用。</p>}
      <div className={css.row}>
        {custom && <button type="button" onClick={() => { remove(!removing) }}>删除套件</button>}
        <button type="button" onClick={() => { if (preset) close?.(); else begin() }}>取消</button>
        <button type="submit" className={css.primary}>保存套件</button>
      </div>
      {removing && <div className={css.row}>删除后无法恢复。
        <button type="button" onClick={() => { commit(() => ({ ...state, kits: state.kits.filter(k => k.id !== edit.id) })) }}>确认删除</button></div>}
    </form> : <>
      <p>点击名称查看详情与试用，或从小雀输入框的「＋」调用。</p>
      {state.kits.map((kit) => {
        const gap = missing(state, kit)
        return <article key={kit.id} className={css.row}>
          <div>{heading(kit.id, kit.name)}<p>{kit.steps.map(s => skills[s][0]).join(' → ')}{kit.personal && ' → ' + (state.personal?.find(i => i.id === kit.personal)?.name ?? '已移除')}{kit.source && ' · ' + sources[kit.source]}</p>
            {gap.length > 0 && <small>缺少 {gap.join('、')}</small>}</div>
          <button type="button" aria-label={'编辑' + kit.name} onClick={() => { begin(kit) }}>编辑</button>
          <button type="button" aria-label={(kit.enabled ? '停用' : '启用') + kit.name} onClick={() => { toggle(kit) }}>{kit.enabled ? '停用' : '启用'}</button>
        </article>
      })}
    </>)}
    {page === 'skills' && <>
      <PersonalSkills inspect={inspect} />
      <h3>内置技能</h3>
      <p>本地技能只处理当前作品。最多固定三个到输入区，停用后依赖它的套件同步暂停。</p>
      {skillIds.map((id) => {
        const [name, summary] = skills[id], off = state.disabled.includes(id), pinned = state.pinned.includes(id)
        return <article key={id} className={css.row}>
          <div>{heading(id, name)}<p>{summary}</p></div>
          <button type="button" disabled={off} aria-label={(pinned ? '取消固定' : '固定') + name} onClick={() => {
            commit(() => pinTool(state, id))
          }}>{pinned ? '取消固定' : '固定'}</button>
          <button type="button" aria-label={(off ? '启用' : '停用') + name} onClick={() => { commit(() => ({
            ...state, disabled: flip(state.disabled, id), pinned: state.pinned.filter(s => s !== id),
          })) }}>{off ? '启用' : '停用'}</button>
        </article>
      })}
    </>}
    {page === 'connectors' && <>
      <p>这些资料供本地套件只读引用。添加到对话后仍需自己发送。</p>
      <article className={css.row}><div>{heading('examples', '示例资料库')}<p>内置的摄影选题笔记 · {state.examples ? '只读' : '未连接'}</p></div>
        {state.examples ? <button type="button" onClick={() => { commit(() => ({ ...state, examples: false })) }}>断开示例资料库</button>
          : <button type="button" onClick={() => { ask(true) }}>连接示例资料库</button>}
        {asking && <div className={css.row}>允许套件读取内置示例笔记？
          <button type="button" onClick={() => { ask(false) }}>取消</button>
          <button type="button" onClick={() => { commit(() => ({ ...state, examples: true })) }}>允许读取</button></div>}
      </article>
      <article>{heading('notes', '本机笔记')}
        <p>选择一份 UTF-8 文本或 Markdown，最多 256 KiB。仅保存到本机，断开即移除这份副本，已加入对话的文字保留。</p>
        {state.notes ? <div className={css.row}><b>{state.notes.name}</b>
          <button type="button" onClick={() => { commit(() => { const next = { ...state }; delete next.notes; return next }) }}>断开本机笔记</button>
        </div> : <input type="file" aria-label="连接本机笔记" accept=".md,.txt" onChange={(e) => {
          const file = e.target.files?.[0]; e.target.value = ''; if (file) void importNote(file)
        }} />}
      </article>
      <p>小红书、X、抖音的登录由「任务 → 创作者后台」分别管理。电脑操作可在小雀输入栏的「电脑操作」中检查系统权限。</p>
    </>}
  </section>
}
