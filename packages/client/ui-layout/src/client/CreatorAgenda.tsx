/** Remember only explicit author preferences and keep scheduled work inside the studio. */
import { latest } from './studio-store.ts'
import { randomUUID } from '@deepseek-ai/dsh-util-crypto'
import { useContext, useState } from 'react'
import type { AppFrameProps } from './AppFrame.tsx'
import type { Work } from './studio-store.ts'
import { fields, blank, matches, memoryLabels, reference, today, useAgenda, useNow, type Plan } from './creator-plans.ts'
import { CreatorContext } from './StudioCompanion.tsx'
import { readStyles, saveStyles } from './style-notebook.ts'
import { readShelf } from './studio-store.ts'
import css from './CreatorAgenda.module.css'

const looksPrivate = (value: string) =>
  /(?:sk-[\w-]{18,}|-----BEGIN .*PRIVATE KEY-----|Bearer\s+\S{12,}|(?:token|api[ _-]?key|secret|password|密码|令牌|密钥)\s*[:：=]\s*\S{4,})/i.test(value)
const reason = (error: unknown) => error instanceof Error ? error.message : '未能保存，请重试。'

/** @param props - Conversation command slot and close action. @returns Profile and explicit memory reference. */
export function Identity({ layout, close }: { layout: AppFrameProps; close: () => void }) {
  const { state: { memory }, error, save } = useAgenda()
  const creator = useContext(CreatorContext)
  const [book, setBook] = useState(() => {
    try { return readStyles() } catch { return null }
  })
  const [titles] = useState(() => {
    const map = new Map<string, string>()
    try { for (const item of readShelf().works) map.set(item.id, latest(item).title) } catch { return map }
    return map
  })
  const [text, set] = useState(memory ?? blank)
  const [mode, select] = useState<'read' | 'edit' | 'forget'>('read')
  const [notice, report] = useState('')
  const channel = creator?.editing?.channel ?? creator?.work.channel
  const [ruleText, typeRule] = useState('')
  const visible = book?.rules.filter(r => r.channel === channel && (r.accepted || r.kind.startsWith('manual-') || r.sources.length >= 2)) ?? []
  const active = visible.filter(r => r.accepted)
  const update = (next: ReturnType<typeof readStyles>) => {
    try {
      if (book) { saveStyles(book, next); setBook(next); report('已更新本项目的风格记录。') }
    } catch { report('本机风格已变化或无法保存。请重新打开分身。') }
  }
  const apply = (clear: boolean) => {
    try {
      if (!clear && Object.values(text).some(looksPrivate)) { report('请勿在偏好中填写密码或密钥。'); return }
      save({ memory: clear ? null : text })
      select('read')
      if (clear) set(blank)
      report(clear ? '已从本机偏好中清除。' : '已保存到本机。')
    } catch (e) { report(reason(e)) }
  }
  return <div className={css.identity}>
    <div className={css.line}><strong>我的分身</strong><button type="button" onClick={close}>关闭</button></div>
    {mode === 'edit' ? <form onSubmit={(e) => { e.preventDefault(); apply(false) }}>
      {fields.map(k => <label key={k}>{memoryLabels[k]}
        <input value={text[k]} maxLength={k === 'name' ? 24 : 240} onChange={(e) => { set({ ...text, [k]: e.target.value }) }} /></label>)}
      <p>仅保存在本机。你可以选择把偏好加入对话草稿。</p>
      <div className={css.line}>
        <button type="button" onClick={() => { select('read'); report('') }}>取消</button>
        <button type="submit" className={css.primary}>保存偏好</button>
      </div>
    </form> : mode === 'forget' ? <>
      <p>清除本机创作偏好？已写入草稿或对话的内容仍会保留。作品和排期不受影响。</p>
      <div className={css.line}><button type="button" onClick={() => { select('read') }}>取消</button>
        <button type="button" onClick={() => { apply(true) }}>确认清除</button></div>
    </> : <>
      {memory ? <><dl>{fields.map(k => memory[k].trim() && <div key={k}><dt>{memoryLabels[k]}</dt><dd>{memory[k]}</dd></div>)}</dl>
        <p>我的本机偏好 · 引用时加入草稿，发送前可以修改。</p></>
        : <p>告诉我你为谁创作、喜欢怎样表达。这些偏好只在当前项目使用。</p>}
      {!error && <div className={css.line}>
        <button type="button" onClick={() => { set(memory ?? blank); select('edit'); report('') }}>{memory ? '编辑偏好' : '设置创作偏好'}</button>
        {memory && <><button type="button" onClick={() => { select('forget'); report('') }}>清除偏好</button>
          {layout.renderSlot('shell.prompt', { label: '引用到草稿', prompt: '以下是我的创作偏好，仅作为写作参考：\n' + reference(memory),
            completed: (ok) => { report(ok ? '已加入草稿，尚未发送。' : '当前没有可用对话。') } })}</>}
      </div>}
    </>}
    {mode === 'read' && (book ? <section aria-label="创作记忆">
      <div className={css.line}><strong>创作记忆 · {channel}</strong>
        <button type="button" onClick={() => { update({ ...book, paused: !book.paused }) }}>
          {book.paused ? '恢复学习' : '暂停学习'}</button></div>
      <p>{book.paused ? '已暂停采集和引用。' : '在编辑文案时勾选学习。两篇不同作品有相同改动后，建议会出现在这里。'}</p>
      {channel && !book.paused && <form onSubmit={e => {
        e.preventDefault()
        const value = ruleText.trim()
        if (looksPrivate(value)) { report('请勿在偏好中填写密码或密钥。'); return }
        if (!value || book.rules.some(r => r.channel === channel && r.text === value)) { report('请输入一条新的风格偏好。'); return }
        update({ ...book, rules:[...book.rules, { channel, kind:'manual-' + randomUUID(), text:value, sources:[], accepted:true }] })
        typeRule('')
      }}>
        <label>本平台写作偏好<input value={ruleText} maxLength={160} placeholder="例如，开头保留一句现场对话" onChange={e => { typeRule(e.target.value) }}/></label>
        <button type="submit" disabled={!ruleText.trim()}>记住这条偏好</button>
      </form>}
      {visible.map(rule => <article key={rule.kind}>
        <b>{rule.text}</b><p>{rule.accepted ? '已采纳' : '待确认'} · {rule.kind.startsWith('manual-') ? '亲自填写' : rule.sources.length ? String(rule.sources.length) + ' 篇作品' : '原稿已改回，保留你的采纳决定'}</p>
        {!!rule.sources.length && <details><summary>查看来源</summary>{rule.sources.map(id => <p key={id}>{titles.get(id) ?? '来源已不可用'}</p>)}</details>}
        <div className={css.line}><button type="button" onClick={() => { update({ ...book, rules: book.rules.map(r =>
          r === rule ? { ...r, accepted: !r.accepted } : r) }) }}>{rule.accepted ? '停止使用' : '采纳'}</button>
          <button type="button" onClick={() => { update({ ...book, rules: book.rules.filter(r => r !== rule) }) }}>忘记</button></div>
      </article>)}
      {!book.paused && active.length > 0 && <div className={css.line}>{layout.renderSlot('shell.prompt', {
        label: '引用已采纳风格 · ' + String(active.length),
        prompt: '这篇' + String(channel) + '稿件参考以下风格要求：\n' + active.map(item => item.text).join('\n'),
        completed: ok => { report(ok ? '已加入草稿，尚未发送。' : '未能写入草稿。') },
      })}</div>}
      {book.rules.some(rule => !rule.kind.startsWith('manual-')) && <div className={css.line}><button type="button" onClick={() => {
        if (confirm('清空本项目所有平台从作品中学习的建议和采纳记录？作品和手填偏好将保留。')) update({ ...book, rules: book.rules.filter(rule => rule.kind.startsWith('manual-')) })
      }}>清空记忆</button></div>}
    </section> : <p>本机记忆暂时无法读取，已保留原数据。</p>)}
    {error ? <p role="alert">{error}</p> : notice && <p role="status">{notice}</p>}
  </div>
}

function local(value: number) {
  const date = new Date(value)
  return new Date(value - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
}
const formatted = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium', timeStyle: 'short' })

/** @param props - The current work, library and safe navigation. @returns Local, author-managed plan. */
export function Agenda({ work, works, choose }: { work: Work; works: Work[]; choose: (work: Work) => void }) {
  const { state: { plans }, save, error } = useAgenda()
  const [editing, edit] = useState<Plan>()
  const [notice, report] = useState('')
  const [show, showDone] = useState(false)
  const [cancel, ask] = useState('')
  const now = useNow()
  const pending = today(plans, now)
  const done = plans.filter(p => p.done)
  const upcoming = plans.filter(p => !p.done && !pending.includes(p)).sort((a, b) => a.at - b.at)
  const update = (next: Plan[]) => {
    try { save({ plans: next }); edit(undefined); report(''); ask('') }
    catch (e) { report(reason(e)) }
  }
  const replace = (p: Plan) => { update([p, ...plans.filter(item => item.id !== p.id)]) }
  const form = editing && <form onSubmit={(e) => {
    e.preventDefault()
    replace({ ...editing, title: editing.title.trim() })
  }}>
    <p>{works.find(w => w.id === editing.work)?.revisions[0]?.title} · 版本 {editing.version}</p>
    <label>要做什么<input maxLength={120} required value={editing.title}
      onChange={(e) => { edit({ ...editing, title: e.target.value }) }} placeholder="例如，调整封面和第一段"/></label>
    <label>计划时间<input type="datetime-local" required value={Number.isFinite(editing.at) ? local(editing.at) : ''}
      onChange={(e) => { edit({ ...editing, at: new Date(e.target.value).getTime() }) }} /></label>
    <div className={css.line}><button type="button" onClick={() => { edit(undefined); report('') }}>取消</button>
      <button className={css.primary} type="submit">{plans.some(p => p.id === editing.id) ? '保存计划' : '添加到计划'}</button></div>
  </form>
  const row = (p: Plan) => {
    const target = works.find(w => w.id === p.work)
    const current = matches(p, target)
    const next = new Date(p.at)
    next.setDate(next.getDate() + 1)
    return <article key={p.id}>
      <div className={css.line}><strong>{p.title}</strong>
        <time data-due={!p.done && p.at <= now || undefined}>{p.done ? '已完成 · ' : p.at <= now ? '已到时间 · ' : ''}{formatted.format(p.at)}</time></div>
      {p.body && <p>{p.body}</p>}
      <p>{target ? target.channel + ' · ' + latest(target).title : '原作品不可用'} · 版本 {p.version}</p>
      {!p.done && !current && target && <p>作品已有新版。请先核对新内容，再关联这条计划。</p>}
      {!editing && (cancel === p.id ? <div className={css.line}>从计划中移除？作品会保留。
        <button type="button" onClick={() => { ask('') }}>保留</button>
        <button type="button" onClick={() => { update(plans.filter(item => item.id !== p.id)) }}>确认移除</button></div>
        : <div className={css.actions}>
          {target && <button type="button" onClick={() => { choose(target) }}>{current ? '继续这篇' : '查看新版'}</button>}
          {!p.done && !current && target && <button type="button"
            onClick={() => { replace({ ...p, version: latest(target).version }) }}>关联版本 {latest(target).version}</button>}
          {!p.done && <><button type="button" onClick={() => { edit(p) }}>改计划</button>
            <button type="button" onClick={() => { replace({ ...p, at: next.getTime() }) }}>推迟一天</button></>}
          <button type="button" disabled={!p.done && !current} onClick={() => { replace({ ...p, done: !p.done }) }}>{p.done ? '重新安排' : '标记完成'}</button>
          <button type="button" onClick={() => { ask(p.id) }}>移除</button>
        </div>)}
    </article>
  }
  return <section className={css.agenda} aria-label="创作计划">
    <div className={css.line}><h2>今天 · {pending.length} 项待办</h2>
      {!editing && !error && <button type="button" className={css.primary}
        onClick={() => { edit({ id: randomUUID(), work: work.id, version: latest(work).version,
          title: '', done: false, at: Math.floor((now + 3600000) / 60000) * 60000 }) }}>安排这篇</button>}
    </div>
    <p>当前作品 · {latest(work).title}　|　只在应用内提醒，不自动发布。</p>
    {form}
    {(error || notice) && <p role="alert">{error || notice}</p>}
    {pending.map(row)}
    {!!upcoming.length && <><h3>之后 · {upcoming.length}</h3>{upcoming.map(row)}</>}
    {!!done.length && <><button type="button" aria-expanded={show} onClick={() => { showDone(!show) }}>已完成 · {done.length}</button>
      {show && done.map(row)}</>}
  </section>
}
