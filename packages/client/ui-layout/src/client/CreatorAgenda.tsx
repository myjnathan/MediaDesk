/** Remember only explicit author preferences and keep scheduled work inside the studio. */
import { useStudioEvent } from './useStudioEvent.ts'
import { Arrange, calendarDate, PendingEditions, PlanPages } from './CreatorSchedule.tsx'
import { starterImage } from './studio-gallery.ts'
import { latest, pagesOf } from './studio-store.ts'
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
  /(?:sk-[\w-]{18,}|-----BEGIN .*PRIVATE KEY-----|Bearer\s+\S{12,}|(?:token|api[ _-]?key|secret|password|密码|令牌|密钥)\s*[:：=]\s*\S{4,})/i
    .test(value)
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
      {channel && !book.paused && <form onSubmit={(e) => {
        e.preventDefault()
        const value = ruleText.trim()
        if (looksPrivate(value)) { report('请勿在偏好中填写密码或密钥。'); return }
        if (!value || book.rules.some(r => r.channel === channel && r.text === value)) { report('请输入一条新的风格偏好。'); return }
        update({ ...book, rules:[...book.rules, { channel, kind:'manual-' + randomUUID(), text:value, sources:[], accepted:true }] })
        typeRule('')
      }}>
        <label>本平台写作偏好<input value={ruleText} maxLength={160} placeholder="例如，开头保留一句现场对话" onChange={(e) => { typeRule(e.target.value) }}/></label>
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
        completed: (ok) => { report(ok ? '已加入草稿，尚未发送。' : '未能写入草稿。') },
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

function Week({ plans, now, day, pick }: { plans: Plan[]; now: number; day: string; pick: (day: string) => void }) {
  const center = day ? new Date(day + 'T12:00') : new Date(now)
  const offset = (delta: number) => new Date(center.getFullYear(), center.getMonth(), center.getDate() + delta, 12)
  const monday = (center.getDay() + 6) % 7
  const counts = new Map<string, number>()
  for (const plan of plans) {
    const date = calendarDate(plan.at)
    counts.set(date, (counts.get(date) ?? 0) + 1)
  }
  return <>
    <div className={css.line}>
      <div className={css.actions}>
        <button type="button" aria-label="上周" onClick={() => { pick(calendarDate(offset(-7).getTime())) }}>‹</button>
        <b>{calendarDate(center.getTime()).slice(0, 7)}</b>
        <button type="button" aria-label="下周" onClick={() => { pick(calendarDate(offset(7).getTime())) }}>›</button>
      </div>
      <button type="button" onClick={() => { pick(calendarDate(now)) }}>今天</button>
    </div>
    <div className={css.week} aria-label="按日期筛选">
      {Array.from('一二三四五六日', (label, i) => {
        const date = offset(i - monday)
        const key = calendarDate(date.getTime())
        const current = calendarDate(now) === key
        const count = counts.get(key) ?? 0
        return <button key={key} type="button" aria-label={key + ' · ' + String(count) + ' 项计划'}
          aria-pressed={day === key} aria-current={current ? 'date' : undefined}
          onClick={() => { pick(day === key ? '' : key) }}>
          <small>{current ? '今天' : '周' + label}</small>
          <strong>{date.getDate()}</strong>
          <span data-planned={!!count || undefined} />
        </button>
      })}
    </div>
  </>
}

/** @param props - The current work, library and safe navigation. @returns Local, author-managed plan. */
export function Agenda({ work, works, choose, tasks = false, hasDraft = false }: {
  tasks?: boolean
  hasDraft?: boolean
  work: Work
  works: Work[]
  choose: (work: Work) => void
}) {
  const { state: { plans, notebook }, save, error } = useAgenda()
  const [day, pick] = useState('')
  const [open, inspect] = useState('')
  const [creating, arrange] = useState(false)
  const detail = plans.find(p => p.id === open)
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
    <p>{works.find(w => w.id === editing.work)?.revisions.find(r => r.version === editing.version)?.title ?? '原版本不可用'} · 版本 {editing.version}</p>
    <label>要做什么<input maxLength={120} required value={editing.title}
      onChange={(e) => { edit({ ...editing, title: e.target.value }) }} placeholder="例如，调整封面和第一段"/></label>
    <label>计划时间<input type="datetime-local" required value={Number.isFinite(editing.at) ? local(editing.at) : ''}
      onChange={(e) => { edit({ ...editing, at: new Date(e.target.value).getTime() }) }} /></label>
    <div className={css.line}><button type="button" onClick={() => { edit(undefined); report('') }}>取消</button>
      <button className={css.primary} type="submit">{plans.some(p => p.id === editing.id) ? '保存计划' : '添加到计划'}</button></div>
  </form>
  const row = (p: Plan, expanded = false) => {
    const target = works.find(w => w.id === p.work)
    const current = matches(p, target)
    const linked = target?.revisions.find(r => r.version === p.version)
    const copy = p.edition ?? linked
    const files = p.edition?.media ?? (target && linked ? pagesOf({ ...target, revisions: [linked] }) : [])
    const next = new Date(p.at)
    next.setDate(next.getDate() + 1)
    return <article key={p.id}>
      <div className={css.line}><strong>{p.title}</strong>
        <time data-due={!p.done && p.at <= now || undefined}>{p.done ? '已完成 · ' : p.at <= now ? '已到时间 · ' : ''}{formatted.format(p.at)}</time></div>
      {p.body && <p>{p.body}</p>}
      <p>{p.edition?.channel ?? target?.channel} · {p.edition?.account?.name ?? '未指定账号'} · 版本 {p.version}
        {!p.edition && linked && ' · ' + linked.title}</p>
      {!target && <p>原作品不可用，请先到作品库恢复。</p>}
      {!copy && <p>找不到当时的版本，无法展示计划内容。</p>}
      {expanded && copy && <div className={css.snapshot}>
        <PlanPages files={files} />
        <p>{copy.body}</p>
        <p>{copy.tags}</p>
      </div>}
      {!current && target && <p>目前已更新到 v{latest(target).version}。本计划保留原版本。</p>}
      {expanded && <label>复盘记录<textarea rows={3} maxLength={4000} placeholder="记录平台反馈、读者问题或下篇选题…"
        value={p.recap ?? ''} onChange={(event) => { replace({ ...p, recap: event.target.value }) }} /></label>}
      {!editing && (cancel === p.id ? <div className={css.line}>从计划中移除？作品会保留。
        <button type="button" onClick={() => { ask('') }}>保留</button>
        <button type="button" onClick={() => { update(plans.filter(item => item.id !== p.id)) }}>确认移除</button></div>
        : <div className={css.actions}>
          {target && <button type="button" onClick={() => { choose(target) }}>{current ? '继续这篇' : '查看新版'}</button>}
          {!expanded && <button type="button" onClick={() => { inspect(p.id) }}>计划详情</button>}
          {!p.edition && !p.done && !current && target && <button type="button"
            onClick={() => { replace({ ...p, version: latest(target).version }) }}>关联版本 {latest(target).version}</button>}
          {!p.done && <><button type="button" disabled={!!p.edition && !target} onClick={() => { edit(p) }}>{p.edition ? '调整计划' : '改计划'}</button>
            <button type="button" onClick={() => { replace({ ...p, at: next.getTime() }) }}>推迟一天</button></>}
          <button type="button" disabled={!p.done && !current && !p.edition} onClick={() => { replace({ ...p, done: !p.done }) }}>{p.done ? '重新安排' : '标记完成'}</button>
          <button type="button" onClick={() => { ask(p.id) }}>移除</button>
        </div>)}
    </article>
  }
  const scheduled = editing?.edition && works.find(w => w.id === editing.work)
  const feedback = (error || notice) && <p role="alert">{error || notice}</p>
  const close = useStudioEvent((saved?: Plan) => {
    arrange(false); edit(undefined); report(''); ask('')
    if (saved && day) pick(calendarDate(saved.at))
  })
  if (creating || scheduled) return <Arrange work={scheduled || work} day={day} {...(editing && { existing: editing })} close={close} />
  if (detail) return <section className={css.agenda} aria-label="计划详情">
    <div className={css.line}><h2>计划详情</h2>
      <button type="button" onClick={() => { inspect(''); ask(''); edit(undefined); report('') }}>{tasks ? '返回任务' : '返回日历'}</button>
    </div>
    {feedback}
    {form}
    {row(detail, true)}
  </section>
  if (!tasks) {
    const visible = plans.filter(plan => !day || calendarDate(plan.at) === day).sort((a, b) => a.at - b.at)
    return <section className={css.agenda} aria-label="创作计划">
      <div className={css.line}>
        <h2>运营日历</h2>
        <button type="button" className={css.primary} disabled={!!error || hasDraft} onClick={() => { arrange(true) }}>安排当前稿</button>
      </div>
      {hasDraft ? <p>当前是暂存稿。请先保存版本，再安排到日历。</p> : <p>已保存 · {latest(work).title} · v{latest(work).version}</p>}
      <Week day={day} pick={pick} plans={plans} now={now} />
      <div className={css.line}><h3>{day || '全部计划'} · {visible.length}</h3>
        {day && <button type="button" onClick={() => { pick('') }}>查看全部</button>}</div>
      {feedback}
      {!visible.length && <p>{day ? '当天没有计划。' : '还没有本地计划。可以先记下下一篇的选题。'}</p>}
      {visible.map((plan) => {
        const target = works.find(w => w.id === plan.work)
        const original = target?.revisions.find(r => r.version === plan.version)
        const file = (plan.edition?.media ?? original?.media)?.[0]
        const cover = file && starterImage(file)
        return <button type="button" key={plan.id} className={css.plan} aria-label={'查看计划 ' + plan.title}
          onClick={() => { inspect(plan.id); ask('') }}>
          {cover ? <img src={cover} alt="" /> : <b>{file?.split('.').at(-1)?.toUpperCase() ?? '文'}</b>}
          <span>{plan.title}
            <small>{local(plan.at).replace('T', ' ')} · {plan.edition?.channel ?? target?.channel ?? '原作品不可用'}
              {plan.edition?.account && ' · ' + plan.edition.account.name} · v{plan.version}</small>
          </span>
          <em>{plan.done ? '已完成' : plan.at <= now ? '已到时间' : '本地计划'}</em>
        </button>
      })}
      <div className={css.notebook}>
        <label>运营笔记<textarea rows={3} maxLength={4000} value={notebook ?? ''} disabled={!!error}
          placeholder="这周有哪些内容值得再做一次？"
          onChange={(event) => {
            try { save({ notebook: event.target.value }); report('') }
            catch (e) { report(reason(e)) }
          }} /></label>
        <small>保存在当前项目 · 日历不会自动发布</small>
      </div>
    </section>
  }
  return <section className={css.agenda} aria-label="创作计划">
    <div className={css.line}><h2>今天 · {pending.length} 项待办</h2>
      {!editing && !error && !hasDraft && <button type="button" className={css.primary}
        onClick={() => { edit({ id: randomUUID(), work: work.id, version: latest(work).version,
          title: '', done: false, at: Math.floor((now + 3600000) / 60000) * 60000 }) }}>安排这篇</button>}
    </div>
    {hasDraft ? <p>当前是暂存稿。请先保存版本，再创建任务。</p> : <p>当前作品 · {latest(work).title}　|　只在应用内提醒，不自动发布。</p>}
    {form}
    {(error || notice) && <p role="alert">{error || notice}</p>}
    <PendingEditions />
    {pending.map(p => row(p))}
    {!!upcoming.length && <><h3>之后 · {upcoming.length}</h3>{upcoming.map(p => row(p))}</>}
    {!!done.length && <><button type="button" aria-expanded={show} onClick={() => { showDone(!show) }}>已完成 · {done.length}</button>
      {show && done.map(p => row(p))}</>}
  </section>
}
