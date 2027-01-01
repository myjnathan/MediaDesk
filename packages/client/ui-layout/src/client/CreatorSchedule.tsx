/** Local platform copies are independent of the website editor and project account binding. */
import { useEffect, useState } from 'react'
import { randomUUID } from '@deepseek-ai/dsh-util-crypto'
import { agendaSnapshot, draftSlot, preparationDraft, type Edition, type Pending, type Plan, useAgenda } from './creator-plans.ts'
import { latest, pagesOf, platforms, readShelf, type Channel, type Work } from './studio-store.ts'
import { starterImage } from './studio-gallery.ts'
import { media, type MediaFile } from './studio-media.ts'
import { preflight, previewableImages } from './studio-delivery.ts'
import { useStudioEvent } from './useStudioEvent.ts'
import { publicationRefusal } from './PublishRules.ts'
import { Photo } from './MediaPreview.tsx'
import css from './CreatorAgenda.module.css'

type Directory = { kind: 'accounts'; current: string; options: { id: string; name: string }[] }
type Bridge = { mediaDeskPlatforms?: (request: object) => Promise<Directory | { kind: 'error' }> }

/** @param at - Local instant. @returns Date input value without UTC conversion. */
export function calendarDate(at: number) {
  const date = new Date(at)
  return new Date(at - date.getTimezoneOffset() * 60000).toISOString().slice(0, 10)
}

/** @param props - Immutable page order. @returns Bounded previews and warnings for missing copies. */
export function PlanPages({ files, hero = false }: { files: string[]; hero?: boolean }) {
  const [listing, setListing] = useState<MediaFile[] | null>()
  const [attempt, refresh] = useState(0)
  const local = files.filter(file => !starterImage(file))
  const requested = !!local.length
  useEffect(() => {
    if (!requested) return
    let live = true
    void media({ op: 'list' }).then((result) => { if (live) setListing(result.files ?? null) },
      () => { if (live) setListing(null) })
    return () => { live = false }
  }, [requested, attempt])
  if (!files.length) return <p>这个版本没有附件。</p>
  const thumbnails = previewableImages(files, listing)
  const audit = preflight(local, listing)
  const first = files[0]
  const coverImage = first && starterImage(first)
  return <div>
    {hero && first && (coverImage || first.endsWith('.png') && thumbnails.has(first)) &&
      <div className={css.hero}>{coverImage ? <img alt="封面" src={coverImage} /> : <Photo key={first} picture={{ file: first }} />}</div>}
    <div className={css.pages} aria-label="素材顺序">
      {files.map((file, i) => {
        const cover = starterImage(file)
        const page = String(i + 1)
        return <span key={file + page}>
          {cover && <img alt={'第 ' + page + ' 张'} src={cover} />}
          {!cover && (file.endsWith('.png') && thumbnails.has(file)
            ? <Photo picture={{ file }} /> : <small>{file.split('.').at(-1)?.toUpperCase()}</small>)}
          <b>{page}</b>
        </span>
      })}
    </div>
    {requested && !audit.ready && <p role="status">{audit.message}
      {listing !== undefined && <button type="button" onClick={() => { setListing(undefined); refresh(n => n + 1) }}>重新核对附件</button>}
    </p>}
  </div>
}

async function accounts(channel: Channel) {
  const bridge = (window as Window & Bridge).mediaDeskPlatforms
  if (!bridge || (channel !== '小红书' && channel !== '抖音')) return null
  const platform = channel === '小红书' ? 'red' : 'douyin'
  const result = await bridge({ op: 'accounts', platform })
  return result.kind === 'accounts' ? result : null
}

function AccountPicker({ copy, select, pinned }: { pinned: boolean; copy: Edition; select: (account: Edition['account']) => void }) {
  const [directory, set] = useState<Directory | null>()
  useEffect(() => {
    let active = true
    void accounts(copy.channel).then((result) => { if (active) set(result) }, () => { if (active) set(null) })
    return () => { active = false }
  }, [copy.channel])
  if (!directory) return <p>{directory === null ? '无法核对本机账号。仅保存本地计划。' : '正在读取本机账号…'}</p>
  const current = directory.options.find(option => option.id === directory.current)
  const target = directory.options.find(option => option.id === copy.account?.id)
  return <>
    <label>目标账号<select disabled={pinned} value={target?.id ?? ''} onChange={(event) => {
      const option = directory.options.find(item => item.id === event.target.value)
      select(option && { id: option.id, name: option.name })
    }}>
      <option value="">暂不指定</option>
      {directory.options.map(option => <option key={option.id} value={option.id}>{option.name}</option>)}
    </select></label>
    {copy.account && (!target || target.id !== current?.id)
      ? <p role="status">账号不一致。项目当前使用「{current?.name ?? '未知'}」，计划目标为「{copy.account.name}」。仅保存到本机。</p>
      : <p>当前项目 · {current?.name ?? '未知'}。选择目标不会切换登录，身份以官网为准。</p>}
  </>
}

type ArrangeProps = {
  work: Work
  existing?: Plan
  selection?: string[]
  resume?: Pending
  day?: string | undefined
  close: (saved?: Plan) => void
}

function start({ work, day, existing, resume, selection }: ArrangeProps) {
  const version = existing?.version ?? resume?.version ?? latest(work).version
  const revision = work.revisions.find(r => r.version === version)
  const tomorrow = new Date()
  tomorrow.setDate(tomorrow.getDate() + 1)
  const initialDay = day && day >= calendarDate(Date.now()) ? day : calendarDate(tomorrow.getTime())
  const fields = {
    work: work.id, version, ...(existing && { planId: existing.id }),
    date: existing ? calendarDate(existing.at) : initialDay,
    time: existing ? new Date(existing.at).toTimeString().slice(0, 5) : '09:30',
    note: existing?.body ?? '',
  }
  const seed: Edition = existing?.edition ?? {
    title: revision?.title ?? '', body: revision?.body ?? '', tags: revision?.tags ?? '', channel: work.channel,
    ...(work.edition && { account: { id: work.edition.account, name: work.edition.name } }),
    media: revision ? pagesOf({ ...work, revisions: [revision] }) : [],
    ...(selection !== undefined && { media: selection, checked: true }),
  }
  const find = (pending: Pending[], channel: Channel) => pending.find(d => d.work === fields.work &&
    d.version === fields.version && d.planId === fields.planId && d.edition.channel === channel
      && (!work.edition || d.edition.account?.id === work.edition.account))
  const initial = (pending: Pending[]): Pending => {
    if (resume) return resume
    const fresh = { ...fields, edition: seed }
    if (selection === undefined || existing) return find(pending, seed.channel) ?? fresh
    const unassigned = preparationDraft(pending, work)
    if (!unassigned) return fresh
    return { ...unassigned, edition: { ...unassigned.edition, media: selection, checked: true } }
  }
  return { fields, seed, initial, find, canSwitch: !!revision && !existing && !work.edition }
}

/**
 * @param props - A saved source or an existing immutable edition and its local reminder.
 * @returns An explicit local scheduling action without website or upload operations.
 */
export function Arrange(props: ArrangeProps) {
  const { existing, close } = props
  const agenda = useAgenda()
  const [base, rebase] = useState(agenda)
  const [source] = useState(() => start(props))
  // Keep the last viewed account first within each platform without writing during navigation.
  const [pending, order] = useState(() => base.state.pending ?? [])
  const [draft, edit] = useState(() => source.initial(pending))
  const { version, date, time, note, edition: copy } = draft
  const { channel } = copy
  const [warning, report] = useState('')
  const [checking, check] = useState(false)
  const [preview, show] = useState(false)
  const restore = (saved: Pending) => {
    order([saved, ...pending.filter(d => d !== saved)])
    edit(saved)
    report('')
  }
  const remember = (next: Pending, move = false) => {
    const rest = pending.filter(d => draftSlot(d) !== draftSlot(next) && (!move || draftSlot(d) !== draftSlot(draft)))
    try {
      const updated = [next, ...rest]
      base.save({ pending: updated })
      rebase(agendaSnapshot())
      order(updated)
      edit(next)
      report('')
    } catch (error) { report(error instanceof Error ? error.message : '平台稿暂存失败，请重试。') }
  }
  const change = (patch: Partial<Edition>) => { remember({ ...draft, edition: { ...copy, ...patch } }) }
  const switchTo = (next: Channel) => {
    const saved = source.find(pending, next)
    if (saved) restore(saved)
    else {
      edit({ ...source.fields, edition: { ...source.seed, channel: next } })
      report('')
    }
  }
  const setAccount = useStudioEvent((account: Edition['account']) => {
    const target = { ...draft, edition: { ...copy, account } }
    const saved = pending.find(d => draftSlot(d) === draftSlot(target))
    if (saved) { restore(saved); return }
    if (!copy.account) { remember(target, true); return }
    // A new destination starts from the saved work, never another account's edits.
    remember({ ...source.fields, edition: { ...source.seed, channel, account } })
  })
  const inspect = async () => {
    if (!copy.title.trim() || !copy.body.trim()) { report('请填写标题和正文。'); return }
    if (!copy.account) { report('请先选择目标账号。'); return }
    const reason = publicationRefusal(channel, copy.media, Array.from([copy.body, copy.tags].filter(Boolean).join('\n\n')).length)
    if (reason) { report(reason); return }
    check(true); report('')
    try {
      const directory = await accounts(channel)
      if (directory?.current !== copy.account.id || !directory.options.some(option => option.id === directory.current)) {
        report('目标账号与本机当前账号不符或无法核对，请在账号中心检查。'); return
      }
      const files = copy.media
      if (files.length) {
        const listing = await media({ op: 'list' })
        const audit = preflight(files, listing.files ?? null)
        if (!audit.ready) { report(audit.message); return }
      }
      show(true)
    } catch { report('未能核对本机账号或附件，请重试。') }
    finally { check(false) }
  }
  const save = () => {
    if (checking) return
    const at = new Date(date + 'T' + time).getTime()
    if (!Number.isFinite(at) || at <= Date.now()) { report('请选择未来的提醒时间。'); return }
    if (!copy.title.trim() || !copy.body.trim()) { report('请填写标题和正文。'); return }
    const { plans } = base.state
    const next = { ...existing, id: existing?.id ?? randomUUID(), work: draft.work, version, edition: copy,
      at, title: copy.title.trim().slice(0, 120), body: note, done: existing?.done ?? false }
    try {
      base.save({ plans: [next, ...plans.filter(p => p.id !== next.id)],
        pending: pending.filter(p => draftSlot(p) !== draftSlot(draft)) })
      close(next)
    } catch (error) { report(error instanceof Error ? error.message : '未能保存计划。请重试。') }
  }
  if (preview) return <section className={css.agenda} aria-label="本地预览">
    <div className={css.line}><h2>平台效果</h2>
      <button type="button" onClick={() => { show(false) }}>返回安排</button></div>
    <p>{channel} · {copy.account?.name} · 本地预览，未核对官网身份，未上传。</p>
    <div className={css.snapshot}>
      <div className={css.spread}>
        <PlanPages files={copy.media} hero />
        <div><strong>{copy.title}</strong><p>{copy.body}</p><p>{copy.tags}</p></div>
      </div>
    </div>
  </section>
  return <section className={css.agenda} aria-label="安排发布">
    <div className={css.line}><h2>{existing ? '调整计划' : '安排发布'}</h2>
      <button type="button" onClick={() => { close() }}>返回</button></div>
    <form className={css.arrange} onSubmit={(event) => { event.preventDefault(); save() }}>
      <fieldset disabled={checking}>
        <div className={css.line}>
          <label>发布平台<select value={channel} disabled={!source.canSwitch} onChange={(event) => {
            const next = platforms.find(value => value === event.target.value)
            if (next) switchTo(next)
          }}>{platforms.map(name => <option key={name}>{name}</option>)}</select></label>
          <small>来自 v{version} · {copy.checked ? '发布准备勾选的 ' + String(copy.media.length) + ' 份素材' : '原版素材'}</small>
        </div>
        <div className={css.line}>
          <div>{(channel === '小红书' || channel === '抖音') && <AccountPicker key={channel} pinned={!!props.work.edition} copy={copy} select={setAccount} />}</div>
          <div className={css.actions}>
            <label>计划日期<input type="date" value={date} required onChange={(event) => { remember({ ...draft, date: event.target.value }) }} /></label>
            <label>计划时间<input type="time" value={time} required onChange={(event) => { remember({ ...draft, time: event.target.value }) }} /></label>
          </div>
        </div>
        <div className={css.spread}>
          <PlanPages files={copy.media} hero />
          <div>
            <label>平台标题<input value={copy.title} onChange={(event) => { change({ title: event.target.value }) }} /></label>
            <label>平台正文<textarea rows={6} value={copy.body} onChange={(event) => { change({ body: event.target.value }) }} /></label>
            <label>话题<input value={copy.tags} onChange={(event) => { change({ tags: event.target.value }) }} /></label>
          </div>
        </div>
        <label>计划备注<input value={note} maxLength={4000}
          onChange={(event) => { remember({ ...draft, note: event.target.value }) }} /></label>
        <div className={css.footer}>
          {warning || agenda.error ? <p role="alert">{warning || agenda.error}</p>
            : <small>{pending.some(p => draftSlot(p) === draftSlot(draft)) ? '已暂存平台稿 · 不自动发布' : '只在本机提醒，不自动发布。'}</small>}
          <div className={css.actions}>
            <button type="submit" className={css.primary} disabled={!!agenda.error}>存到日历</button>
            {(channel === '抖音' || channel === '小红书') &&
              <button type="button" onClick={() => { void inspect() }}>{checking ? '正在核对…' : '看平台效果'}</button>}
          </div>
        </div>
      </fieldset>
    </form>
  </section>
}

/**
 * @param props - Controls reopening when local data cannot be trusted.
 * @returns The same in-progress copies on the task and draft pages.
 */
export function PendingEditions({ blocked = false }: { blocked?: boolean }) {
  const { state: { pending, plans }, save, error } = useAgenda()
  const [opening, enter] = useState<{ work: Work; draft: Pending; existing?: Plan }>()
  const [notice, report] = useState('')
  const [removing, ask] = useState('')
  const close = useStudioEvent((plan?: Plan) => {
    enter(undefined)
    report(plan ? '已存到运营日历。' : '')
  })
  if (opening) return <Arrange work={opening.work} resume={opening.draft}
    {...(opening.existing && { existing: opening.existing })} close={close} />
  if (!pending?.length && !notice) return null
  const resume = (draft: Pending) => {
    try {
      const work = readShelf().works.find(item => item.id === draft.work)
      if (!work) { report('原作品不可用，请先到作品库恢复。'); return }
      const existing = plans.find(plan => plan.id === draft.planId && plan.work === draft.work && plan.version === draft.version)
      if (draft.planId && !existing) { report('原计划不可用，请先在任务中恢复。'); return }
      enter({ work, draft, ...(existing && { existing }) })
      ask('')
    } catch { report('无法核对原作品，请检查本机作品库。') }
  }
  return <section className={css.agenda} aria-label="待安排的平台稿">
    {!!pending?.length && <h3>待安排的平台稿 · {pending.length}</h3>}
    {(error || notice) && <p role="status">{error || notice}</p>}
    {pending?.map((draft) => {
      const slot = draftSlot(draft)
      const copy = draft.edition
      return <div key={slot}>
        <button type="button" className={css.plan} disabled={blocked} onClick={() => { resume(draft) }}>
          <b>v{draft.version}</b>
          <span><strong>{copy.title || '未命名'}</strong>
            <small>{copy.channel} · {copy.account?.name ?? '未指定账号'} · {draft.planId ? '计划调整中' : '待安排'}</small>
          </span>
          <em>继续安排</em>
        </button>
        {removing === slot ? <div className={css.actions}>
          <button type="button" onClick={() => { ask('') }}>保留</button>
          <button type="button" disabled={blocked} onClick={() => {
            try { save({ pending: pending.filter(p => draftSlot(p) !== slot) }); ask(''); report('已移除暂存的平台稿。原作品与计划已保留。') }
            catch { report('未能移除，请重新核对本机计划。') }
          }}>确认移除平台稿</button>
        </div> : <button type="button" disabled={blocked} onClick={() => { ask(slot) }}>移除平台稿</button>}
      </div>
    })}
  </section>
}
