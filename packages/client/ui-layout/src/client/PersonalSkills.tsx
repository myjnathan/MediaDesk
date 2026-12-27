/** Review and maintain instructions without granting the source any access. */
import { randomUUID } from '@deepseek-ai/dsh-util-crypto'
import { useRef, useState } from 'react'
import { readInstruction, reviseInstruction, type Instruction } from './creator-instructions.ts'
import { skills, skillIds, usePreferences, type Preferences } from './creator-tools.ts'
import css from './CreatorSettings.module.css'

const reserved = skillIds.map(id => skills[id][0])

/** @returns Local instruction list or an unsaved review form. */
export function PersonalSkills({ inspect, initial, done }: {
  inspect?: ((id: string) => void) | undefined
  initial?: Instruction
  done?: () => void
} = {}) {
  const { state, error, save } = usePreferences()
  const [draft, edit] = useState<Instruction | undefined>(initial)
  const [warning, tell] = useState('')
  const [loading, wait] = useState(false)
  const [query, search] = useState('')
  const [asking, ask] = useState(false)
  const file = useRef<HTMLInputElement>(null)
  const records = state.personal ?? []
  const filtered = records.filter(row => (row.name + '\n' + row.about).toLowerCase().includes(query.trim().toLowerCase()))
  const linked = draft && state.kits.filter(kit => kit.personal === draft.id)
  const saved = records.find(row => row.id === draft?.id)
  const start = (next?: Instruction) => { edit(next); ask(false); tell(''); if (initial && !next) done?.() }
  const commit = (apply: () => Preferences) => {
    try { save(apply()); start(); search('') }
    catch (e) { tell(e instanceof Error ? e.message : '保存失败，修改仍在。') }
  }
  const load = async (source: File) => {
    if (!source.name.toLowerCase().endsWith('.md') || source.size > 32768) { tell('请选择 32 KiB 以内的 Markdown 文件。'); return }
    wait(true)
    try { start(readInstruction(source.name, await source.arrayBuffer())) }
    catch (e) { tell(e instanceof Error ? e.message : '无法读取文件。') }
    finally { wait(false) }
  }
  if (error) return null
  return <div>
    <h3>个人技能 · {records.length}</h3>
    <p>把常用的写作要求存到本机。只读入 Markdown 中的文字，脚本和依赖不会安装。使用前可预览，发送由你决定。</p>
    {warning && <p role="alert">{warning}</p>}
    {draft ? <form className={css.builder} onSubmit={(event) => {
      event.preventDefault()
      commit(() => reviseInstruction(state, draft, reserved))
    }}>
      <label>技能名称<input maxLength={28} value={draft.name} onChange={(e) => { edit({ ...draft, name: e.target.value }) }} /></label>
      <label>用途说明<input maxLength={140} value={draft.about} onChange={(e) => { edit({ ...draft, about: e.target.value }) }} /></label>
      <label>写作指令<textarea rows={7} maxLength={8000} value={draft.text}
        onChange={(e) => { edit({ ...draft, text: e.target.value }) }} /></label>
      <p>请核对全文，移除私密信息和不需要的指令。新增或修改后需重新启用。</p>
      {!!linked?.length && <small>影响套件 · {linked.map(kit => kit.name).join('、')}</small>}
      <div className={css.row}>
        {saved && <button type="button" onClick={() => { ask(!asking) }}>删除个人技能</button>}
        <button type="button" onClick={() => { start() }}>取消</button>
        <button type="submit" className={css.primary}>保存个人技能</button>
      </div>
      {asking && <div className={css.row}>依赖它的套件会暂停，已写入对话的文字会保留。
        <button type="button" onClick={() => { commit(() => ({ ...state, personal: records.filter(row => row.id !== draft.id) })) }}>确认移除技能</button>
      </div>}
    </form> : <>
      <div className={css.row}>
        <button type="button" disabled={loading} className={css.primary} onClick={() => { start({
          id: 'local-' + randomUUID(), name: '', about: '', text: '', enabled: false,
        }) }}>新建个人技能</button>
        <input hidden ref={file} type="file" aria-label="选择技能文件" accept=".md" onChange={(e) => {
          const first = e.currentTarget.files?.[0]; e.currentTarget.value = ''; if (first) void load(first)
        }} />
        <button type="button" disabled={loading} onClick={() => file.current?.click()}>{loading ? '正在读取…' : '导入 SKILL.md'}</button>
        {records.length >= 3 && <input type="search" className={css.filter} aria-label="查找个人技能"
          placeholder="名称或用途" value={query} onChange={(e) => { search(e.target.value) }} />}
      </div>
      {!filtered.length && !!records.length && <p>没有匹配的个人技能。</p>}
      {filtered.map(row => <article key={row.id} className={css.row}>
        <div>{inspect ? <button type="button" className={css.link} onClick={() => { inspect(row.id) }}>{row.name}</button> : <b>{row.name}</b>}<p>{row.about || row.text.slice(0, 60)}</p></div>
        <button type="button" aria-label={'编辑' + row.name} onClick={() => { start(row) }}>编辑</button>
        <button type="button" aria-label={(row.enabled ? '停用' : '启用') + row.name}
          onClick={() => { commit(() => reviseInstruction(state, { ...row, enabled: !row.enabled }, reserved)) }}>{row.enabled ? '停用' : '启用'}</button>
      </article>)}
    </>}
  </div>
}
