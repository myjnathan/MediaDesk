import { AccountReport } from './AccountReport.tsx'
import { useEditionBook } from './useEditionBook.ts'
import { editionStatus, siblingEditions } from './edition-book.ts'
import { EditionReview } from './EditionReview.tsx'
import { useEffect, useRef, useState } from 'react'
import { randomUUID } from '@deepseek-ai/dsh-util-crypto'
import { accountLabel, latest, reviseWork, type Work, type Shelf } from './studio-store.ts'
import { destinations } from './PublishRules.ts'
import style from './EditionDesk.module.css'

type Profile = { id: string; name: string }
type Directory = { kind: string; options: Profile[]; current: string }
type Bridge = { mediaDeskPlatforms?: (args: object) => Promise<Directory> }
type Props = {
  work: Work
  shelf: Shelf
  editing: boolean
  disabled: boolean
  open: (work: Work) => void
  create: (work: Work) => void
  update: (work: Work) => void
}

/**
 * Copy from the single original even when opening B from an edited A.
 * @param props - Saved source and studio navigation commands.
 * @returns The profile picker and review panel.
 */
export function EditionDesk({ work, shelf, disabled, editing, open, create, update }: Props) {
  const attempt = useRef(0)
  const alive = useRef(true)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const clearTimer = () => {
    const current = timer.current
    if (current !== undefined) clearTimeout(current)
    timer.current = undefined
  }
  const [expanded, expand] = useState(false)
  const book = useEditionBook(expanded)
  const [directory, set] = useState<Directory>()
  const [error, fail] = useState('')
  const platform = destinations[work.channel].id
  const source = work.edition?.source ?? work.id
  const parent = shelf.works.find(w => w.id === source && w.channel === work.channel && !w.edition)
  const copies = shelf.works.filter(w => w.channel === work.channel && w.edition?.source === source)
  useEffect(() => () => {
    alive.current = false
    attempt.current += 1
    clearTimer()
  }, [])
  useEffect(() => {
    attempt.current += 1
    clearTimer()
    expand(false)
    fail('')
    set(undefined)
  }, [work.id, work.channel])
  async function refresh() {
    const token = ++attempt.current
    expand(true)
    fail('')
    set(undefined)
    clearTimer()
    const timeout = new Promise<undefined>((resolve) => {
      timer.current = setTimeout(() => {
        timer.current = undefined
        resolve(undefined)
      }, 8000)
    })
    try {
      const bridge = (window as Window & Bridge).mediaDeskPlatforms
      const request = bridge
        ? Promise.resolve().then(() => bridge({ op: 'accounts', platform }))
        : Promise.resolve(undefined)
      const list = await Promise.race([request, timeout])
      clearTimer()
      if (!alive.current || token !== attempt.current) return
      if (!list || list.kind !== 'accounts' || !list.options.some(o => o.id === list.current)
        || list.options.some(o => !o.id.trim() || !o.name.trim())
        || new Set(list.options.map(o => o.id)).size !== list.options.length) throw Error()
      set(list)
    } catch {
      clearTimer()
      if (alive.current && token === attempt.current) fail('无法读取账号目录。已保留本机稿，请检查账号中心。')
    }
  }
  function select(profile: Profile) {
    const existing = copies.filter(w => w.edition?.account === profile.id)
    if (existing.length > 1) { fail('有多个同账号稿，请在作品库核对。'); return }
    const copy = existing[0]
    if (copy) {
      if (copy.id === work.id) expand(false)
      else open(copy)
      return
    }
    if (editing) { fail('请先保存版本，再创建账号稿。'); return }
    if (!parent) { fail('原稿不在作品库，未新建账号稿。'); return }
    const first = latest(parent)
    create(reviseWork({
      id: randomUUID(), channel: parent.channel, revisions: [],
      edition: { source, version: first.version, account: profile.id, name: profile.name },
    }, { ...first, media: [...first.media ?? []] }))
  }
  return <section className={style.desk}>
    <button type="button" disabled={disabled} aria-expanded={expanded}
      onClick={() => { if (expanded) expand(false); else void refresh() }}>分账号交付</button>
    {expanded && <fieldset disabled={disabled}>
      <legend>{work.channel} · 独立改稿</legend>
      <small>首次打开时从原稿复制，切换稿件不会切换登录。</small>
      {editing && <small>切换已有稿件会保留暂存。保存版本后可新建账号稿或复盘。</small>}
      {work.edition && <small>
        {parent ? '来自原稿 v'+String(work.edition.version)+' · 原稿当前 v'+String(latest(parent).version)
          : '原稿不在作品库，来源待核对'}
      </small>}
      {work.edition && parent && <button type="button" onClick={() =>{  open(parent) }}>返回原稿</button>}
      {error && <p role="alert">{error}</p>}
      {!directory && !error && <small role="status">正在读取本机账号…</small>}
      {directory?.options.map((profile) => {
        const copy = copies.find(w => w.edition?.account === profile.id)
        const label = accountLabel(profile.id,profile.name)
        return <button key={profile.id} type="button" aria-label={label} disabled={editing && !copy} aria-pressed={copy?.id === work.id}
          onClick={() =>{  select(profile) }}>
          {label} · {copy ? '版本 ' + String(latest(copy).version) : '创建副本'}
          {copy && <small> · {editionStatus(book,copy)}</small>}
          {profile.id === directory.current && ' · 当前绑定'}
        </button>
      })}
      {directory && copies.filter(w => !directory.options.some(p => p.id === w.edition?.account))
        .map(w => <small key={w.id}>{w.edition?.name} · 账号不可用，已保留版本 {latest(w).version}</small>)}
      {parent && siblingEditions(shelf.works,parent).map((other)=>{
        const pin=other.edition
        if(!pin)return null
        return <button type="button" key={other.id} onClick={()=>{ open(other) }}>
          {other.channel} · {accountLabel(pin.account,pin.name)} · v{latest(other).version}
          <small> · {editionStatus(book,other)}</small>
        </button>
      })}
      {parent&&<AccountReport book={book} current={work.id} open={open}
        works={[...copies.filter(c=>parent.revisions.some(r=>r.version===c.edition?.version)),...siblingEditions(shelf.works,parent)]}/>}
      {!editing && work.edition && <EditionReview work={work} update={update} />}
    </fieldset>}
  </section>
}
