import { useLayoutEffect, useMemo, useState } from 'react'
import { canResumeNote, type Note } from './draft-journal.ts'
import { accountLabel, latest, type Work } from './studio-store.ts'

function readIds(key: string) {
  if (!key) return []
  try {
    const ids: unknown = JSON.parse(localStorage.getItem(key) ?? '[]')
    if (Array.isArray(ids)) return ids.filter((id): id is string => typeof id === 'string').slice(0, 24)
  } catch { /* Navigation stays usable even when persistence is unavailable. */ }
  return []
}

/** Remember only IDs. Resolve the live title and media from the same shelf and journal used by the editor. */
export function useConversationPosts(session: string | undefined, id: string | undefined,
  works: Work[], notes: Note[]) {
  // Each project has its own storage. The working directory can arrive well after the first paint.
  const key = session ? 'alca.posts.v1.' + session : ''
  const initial = useMemo(() => ({ key, ids: readIds(key) }), [key])
  const [recent, set] = useState(initial)
  const ids = useMemo(() => {
    if (recent.key === key) return recent.ids
    // A draft may be created and left before the shell attaches its first conversation.
    if (!recent.key) return [...new Set([...recent.ids, ...initial.ids])].slice(0, 24)
    return initial.ids
  }, [recent, initial, key])
  useLayoutEffect(() => {
    const remember = id && ids[0] !== id
    if (!remember && recent.key === key) return
    const next = remember ? [id, ...ids.filter(old => old !== id)].slice(0, 24) : ids
    set({ key, ids: next })
    if (key && next.length) {
      try { localStorage.setItem(key, JSON.stringify(next)) } catch { /* Keep the in-memory list. */ }
    }
  }, [id, ids, key, recent.key])
  return ids.flatMap((value) => {
    const note = notes.find(n => n.id === value && canResumeNote(n))
    const saved = works.find(w => w.id === (note?.base ?? value))
    if (!saved || (!note && value.startsWith('sample-') && latest(saved).version === 1) || (note && note.kind !== 'fresh' && latest(saved).version !== note.version)) return []
    const title = (note ?? latest(saved)).title.trim() || '未命名稿件'
    const pin = value === saved.id && saved.edition
    const account = pin ? accountLabel(pin.account,pin.name) + ' · ' : ''
    const label = (note?.channel ?? saved.channel) + ' · ' + account + title + (note ? '（暂存）' : '')
    return [{ id:value, label }]
  })
}
