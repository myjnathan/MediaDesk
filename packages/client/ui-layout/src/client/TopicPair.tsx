/** Project-local, opt-in links between independent photo and video drafts. */
import { useState, useSyncExternalStore } from 'react'
import { restoreAttachments, type Note } from './draft-journal.ts'
import type { Work } from './studio-store.ts'
import css from './TopicPair.module.css'

type Props = { current: string; works: Work[]; notes: Note[]; blocked: boolean; open: (id: string) => void }
type Pair = [string, string]
const key = 'mediadesk.topic-pairs.v1'

function snapshot() {
  try { return localStorage.getItem(key) } catch { return undefined }
}
function subscribe(update: () => void) {
  window.addEventListener('storage', update)
  window.addEventListener(key, update)
  return () => {
    window.removeEventListener('storage', update)
    window.removeEventListener(key, update)
  }
}
function refresh() { window.dispatchEvent(new Event(key)) }

// Preserve references to removed works for recovery. Reject ambiguous ownership as a whole.
function decode(raw: ReturnType<typeof snapshot>): Pair[] | undefined {
  if (raw === undefined) return
  if (raw === null) return []
  try {
    const rows: unknown = JSON.parse(raw)
    if (!Array.isArray(rows)) return
    const pairs: Pair[] = []
    const used = new Set<string>()
    for (const row of rows) {
      if (!Array.isArray(row) || row.length !== 2) return
      const a: unknown = row[0]
      const b: unknown = row[1]
      if (typeof a !== 'string' || typeof b !== 'string' || !a.trim() || !b.trim() || a === b || used.has(a) || used.has(b)) return
      used.add(a).add(b)
      pairs.push([a, b])
    }
    return pairs
  } catch { return }
}

function entries(works: Work[], notes: Note[]) {
  const saved = new Map(works.map(work => [work.id, work]))
  const items = new Map<string, { id: string; title: string; label: string; video: boolean }>()
  function add(id: string, channel: string, title: string, media: string[] = []) {
    const video = media.some(file => file.endsWith('.mp4'))
    const image = media.some(file => /\.(png|jpg)$/.test(file)) || (!media.length && id.startsWith('sample-'))
    if (video === image) return
    const name = title.trim() || '未命名作品'
    items.set(id, { id, title: name, label: name + ' · ' + channel, video })
  }
  for (const work of works) {
    const latest = work.revisions[0]
    if (latest) add(work.id, work.channel, latest.title, latest.media)
  }
  for (const note of notes) {
    items.delete(note.id)
    add(note.id, note.channel + ' · 暂存', note.title, restoreAttachments(note, saved.get(note.base)).media)
  }
  return items
}

/** @param props - Live works and drafts from this project. @returns The switch below the work card. */
export function TopicPair(props: Props) {
  return <PairControl key={props.current} {...props} />
}

function PairControl({ current, works, notes, blocked, open }: Props) {
  const raw = useSyncExternalStore(subscribe, snapshot, () => null)
  const [choice, choose] = useState<string>()
  const [failed, warn] = useState(false)
  const items = entries(works, notes)
  const source = items.get(current)
  if (!source) return null
  const others = [...items.values()].filter(item => item.video !== source.video)
  if (!others.length) return null
  const pairs = decode(raw)
  if (!pairs) return <div className={css.pair}>
    <span role="alert">同题关联无法读取，已保留原记录。</span>
    <button type="button" onClick={refresh}>重新读取</button>
  </div>

  const relation = pairs.find(row => row.includes(current))
  const target = others.find(item => relation?.includes(item.id))
  const used = new Set(pairs.flat())
  const free = others.filter(item => !used.has(item.id))
  const selected = free.find(item => item.id === choice)
  const kind = source.video ? '图文' : '视频'
  function unchanged() {
    if (snapshot() === raw) return true
    choose(undefined)
    refresh()
    return false
  }
  function save(next: Pair[]) {
    if (blocked || !unchanged()) return
    try {
      localStorage.setItem(key, JSON.stringify(next))
      warn(false)
      choose(undefined)
      refresh()
    } catch { warn(true) }
  }

  if (!relation && !free.length) return null
  return <div className={css.pair}>
    {relation ? <>
      {target ? <button type="button" className={css.link} disabled={blocked}
        onClick={() => { if (unchanged()) open(target.id) }}>
        <svg width="15" height="15" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round">
          <path d={target.video ? 'M3 4h18v16H3zM10 8l6 4-6 4z' : 'M3 4h18v16H3zM3 17l6-7 5 5 3-3 4 5M16 8h1'} />
        </svg>
        <span>同题{kind} · {target.title}</span>
      </button> : <span>原同题稿暂不可用</span>}
      <button type="button" disabled={blocked} onClick={() => { save(pairs.filter(row => row !== relation)) }}>解除关联</button>
    </> : choice === undefined ? <button type="button" className={css.link} disabled={blocked}
      onClick={() => { choose('') }}>关联同题{kind}</button> : <>
      <select aria-label={'选择同题' + kind} value={selected?.id ?? ''} disabled={blocked}
        onChange={(e) => { choose(e.target.value); warn(false) }}>
        <option value="">选择同题{kind}</option>
        {free.map(item => <option key={item.id} value={item.id}>
          {item.label}{free.some(other => other.id !== item.id && other.label === item.label) ? ' · ' + item.id : ''}
        </option>)}
      </select>
      <button type="button" className={css.link} disabled={blocked || !selected}
        onClick={() => { if (selected) save([...pairs, [current, selected.id]]) }}>确认关联</button>
      <button type="button" disabled={blocked} onClick={() => { choose(undefined); warn(false) }}>取消</button>
    </>}
    {failed && <span role="alert">同题关联未保存，请检查本机空间后重试。</span>}
  </div>
}
