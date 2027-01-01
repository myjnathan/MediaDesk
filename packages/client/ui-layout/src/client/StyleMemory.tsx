import { zh as copy } from './locales/creator-memory.ts'
import { randomUUID } from '@deepseek-ai/dsh-util-crypto'
import { useEffect, useMemo, useState } from 'react'
import type { AppFrameProps } from './AppFrame.tsx'
import { accountLabel, latest, readShelf, type Work } from './studio-store.ts'
import { usableRules } from './creator-intent.ts'
import { notebookAccounts, readStyles, saveStyles } from './style-notebook.ts'
import css from './CreatorAgenda.module.css'

type Props = Pick<Work,'channel'> & {
  edition: Pick<NonNullable<Work['edition']>, 'account' | 'name'> | undefined
  layout: AppFrameProps
  privateText: (value: string) => boolean
}
type Book = ReturnType<typeof readStyles>
type Rule = Book['rules'][number]

function snapshot(scope: Parameters<typeof readStyles>[0]) {
  try { return readStyles(scope) } catch { return null }
}

/**
 * @param props - Active draft identity and the explicit draft insertion slot.
 * @returns The notebook for one local profile or the original unassigned work.
 */
export function StyleMemory({ channel, edition, layout, privateText }: Props) {
  const [profiles] = useState(() => {
    const options = new Map<string,string>()
    if (edition) options.set(edition.account,edition.name)
    try {
      const shelf = readShelf()
      for (const item of [...shelf.works,...(shelf.removed ?? [])]) {
        if (item.channel === channel && item.edition && !options.has(item.edition.account)) {
          options.set(item.edition.account,item.edition.name)
        }
      }
      for (const id of notebookAccounts(channel)) {
        if (!options.has(id)) options.set(id,copy.orphan)
      }
    } catch { return options }
    return options
  })
  const [selected, choose] = useState(edition?.account ?? '')
  const current = selected === (edition?.account ?? '')
  return <section aria-label={copy.title}>
    {profiles.size > 0 && <label>{copy.manage}
      <select value={selected} onChange={(event) => { choose(event.target.value) }}>
        {Array.from(profiles, ([id,name]) => <option value={id} key={id}>
          {accountLabel(id,name)}{id === edition?.account && copy.current}
        </option>)}
        <option value="">{copy.original}{!edition && copy.current}</option>
      </select>
    </label>}
    {!current && <p>{copy.readOnly}</p>}
    <Notebook key={selected} channel={channel} edition={selected ? { account:selected, name:profiles.get(selected) ?? '' } : undefined}
      layout={layout} privateText={privateText} current={current} />
  </section>
}

function Notebook({ channel, edition, layout, privateText, current }: Props & { current: boolean }) {
  const account = edition?.account
  const scope = useMemo(() => account ? { channel, account } : undefined, [account, channel])
  const [book, show] = useState(() => snapshot(scope))
  const [notice, report] = useState('')
  const [text, type] = useState('')
  const [edit, correct] = useState<{ kind: string; text: string }>()
  const [titles] = useState(() => {
    const map = new Map<string,string>()
    try {
      for (const item of readShelf().works) {
        if (item.channel === channel && item.edition?.account === account) map.set(item.id, latest(item).title)
      }
    } catch { return map }
    return map
  })
  useEffect(() => {
    const refresh = () => {
      const fresh = snapshot(scope)
      if (JSON.stringify(fresh) === JSON.stringify(book)) return
      show(fresh)
      correct(undefined)
      report(copy.updated)
    }
    window.addEventListener('storage', refresh)
    window.addEventListener('alca:styles-changed', refresh)
    refresh()
    return () => {
      window.removeEventListener('storage', refresh)
      window.removeEventListener('alca:styles-changed', refresh)
    }
  }, [book, scope])
  if (!book) return <p role="alert">{copy.corrupted}</p>
  const visible = book.rules.filter(r => r.channel === channel && (r.accepted || r.stopped || r.kind.startsWith('manual-') || r.sources.length >= 2))
  const pending = book.rules.filter(r => r.channel === channel && !visible.includes(r))
  const active = usableRules(book, channel)
  const update = (next: Book, message = copy.updated) => {
    try {
      saveStyles(book, next, scope)
      show(next)
      report(message)
      correct(undefined)
      return true
    } catch {
      show(snapshot(scope))
      report(copy.saveError)
      return false
    }
  }
  const replace = (rule: Rule, next: Rule) => update({ ...book, rules: book.rules.map(r => r === rule ? next : r) })
  const submit = (input: string, rule?: Rule) => {
    const value = input.trim()
    if (privateText(value)) { report(copy.privateText); return }
    if (!value || value.length > 160 || book.rules.some(r => r !== rule && r.channel === channel && r.text === value)) {
      report(copy.invalid)
      return
    }
    if (rule) replace(rule, { ...rule, text:value })
    else if (update({ ...book, rules:[...book.rules, { channel, kind:'manual-' + randomUUID(), text:value, sources:[], accepted:true }] })) type('')
  }
  return <>
    <div className={css.line}><strong>{copy.title} · {channel}</strong>
      <button type="button" onClick={() => update({ ...book, paused: !book.paused })}>
        {book.paused ? copy.resume : copy.pause}</button></div>
    <p>{book.paused ? copy.paused : copy.hint}
      {!edition && copy.legacyScope}</p>
    {!book.paused && <form onSubmit={(e) => { e.preventDefault(); submit(text) }}>
      <label>{edition ? copy.forAccount : copy.forPlatform}<input value={text} maxLength={160}
        placeholder={copy.example} onChange={(e) => { type(e.target.value) }}/></label>
      <button type="submit" disabled={!text.trim()}>{copy.remember}</button>
    </form>}
    {visible.map(rule => <article key={rule.kind}>
      {edit?.kind === rule.kind ? <form onSubmit={(e) => { e.preventDefault(); submit(edit.text,rule) }}>
        <label>{copy.edit}<input autoFocus maxLength={160} value={edit.text}
          onChange={(e) => { correct({ ...edit, text:e.target.value }) }}/></label>
        <div className={css.line}><button type="button" onClick={() => { correct(undefined) }}>{copy.cancel}</button>
          <button type="submit" disabled={!edit.text.trim()}>{copy.save}</button></div>
      </form> : <b>{rule.text}</b>}
      <p>{rule.stopped ? copy.stopped : rule.accepted ? copy.adopted : copy.proposed} · {rule.kind.startsWith('manual-') ? copy.manual :
        rule.sources.length ? copy.works(rule.sources.length) : copy.restored}</p>
      {!!rule.sources.length && <details><summary>{copy.sources}</summary>
        {rule.sources.map(id => <p key={id}>{titles.get(id) ?? copy.missing}</p>)}
      </details>}
      {!edit && <div className={css.actions}>
        <button type="button" onClick={() => { correct({ kind:rule.kind, text:rule.text }) }}>{copy.correct}</button>
        <button type="button" onClick={() => replace(rule, { ...rule, accepted:!rule.accepted, stopped:rule.accepted })}>
          {rule.accepted ? copy.stop : rule.stopped ? copy.restore : copy.adopt}</button>
        <button type="button" onClick={() => update({ ...book, rules:book.rules.filter(r => r !== rule) }, copy.deleted)}>{copy.forget}</button>
      </div>}
    </article>)}
    {pending.length > 0 && <details>
      <summary>{copy.pending(pending.length)}</summary>
      {pending.map(r => <p key={r.kind}>{r.sources.map(id => titles.get(id) ?? copy.missing).join('、')} · {copy.clue}</p>)}
      <button type="button" onClick={() => update({ ...book, rules:book.rules.filter(r => !pending.includes(r)) },
        copy.clearedHints)}>{copy.clearHints}</button>
    </details>}
    {notice && <p role="status">{notice}</p>}
    {current && !book.paused && !edit && active.length > 0 && <div className={css.line} onClickCapture={(e) => {
      const fresh = snapshot(scope)
      if (JSON.stringify(book) === JSON.stringify(fresh)) return
      e.preventDefault()
      e.stopPropagation()
      show(fresh)
      report(copy.stale)
    }}>{layout.renderSlot('shell.prompt', {
        label:copy.insert(active.length),
        prompt:copy.prompt(channel) + active.map(item => item.text).join('\n'),
        completed:(ok) => { report(ok ? copy.inserted : copy.insertFailed) },
      })}</div>}
    {!edit && visible.some(r => !r.kind.startsWith('manual-')) && <div className={css.line}>
      <details><summary>{copy.records}</summary>
        <p>{copy.scope}</p>
        <button type="button" onClick={() => update({ ...book, rules:book.rules.filter(r =>
          r.channel !== channel || r.kind.startsWith('manual-')) }, copy.cleared)}>{copy.clear}</button>
      </details></div>}
  </>
}
