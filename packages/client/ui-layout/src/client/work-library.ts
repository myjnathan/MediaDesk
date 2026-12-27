/** Keep library organization independent from drafts, revisions, and open media edits. */
import { useMemo, useSyncExternalStore } from 'react'
import { latest, type Work } from './studio-store.ts'

type Index = { pinned: string[]; archived: string[] }
type Filter = { keywords: string; review: string; channel: string; archive: boolean }
const key = 'mediadesk.work-index.v1'
const initial: Index = { pinned: [], archived: [] }
const changed = 'mediadesk-work-index-changed'
const normalize = (value: string) => value.normalize('NFKC').toLowerCase()

/**
 * Search saved text and preserve the opening order inside each group.
 * @param works - Original works in last-opened order.
 * @param index - Organization for this profile.
 * @param filter - All terms must match in the newest saved version.
 * @returns Matching works with pins first.
 */
export function findWorks(works: Work[], index: Index, filter: Filter): Work[] {
  const keywords = normalize(filter.keywords).split(/\s+/).filter(Boolean)
  const pinned = new Set(index.pinned)
  const archived = new Set(index.archived)
  return works.filter((w) => {
    if (archived.has(w.id) !== filter.archive || filter.channel && w.channel !== filter.channel) return false
    const current = latest(w)
    if (filter.review && filter.review !== (current.reviewed ? '已审阅' : '待审阅')) return false
    if (!keywords.length) return true
    const text = normalize([current.title, current.body, current.tags].join('\n'))
    return keywords.every(term => text.includes(term))
  }).sort((a, b) => Number(pinned.has(b.id)) - Number(pinned.has(a.id)))
}

function snapshot() {
  try { return localStorage.getItem(key) } catch { return 'unavailable' }
}

function readIndex(raw: string | null) {
  if (raw === null) return initial
  const value = JSON.parse(raw) as Index
  for (const group of [value.pinned, value.archived]) {
    if (!Array.isArray(group) || group.some(id => typeof id !== 'string' || !id || id.length > 128)
      || new Set(group).size !== group.length) throw Error('无法识别作品索引')
  }
  return { pinned: value.pinned, archived: value.archived }
}

function subscribe(callback: () => void) {
  window.addEventListener(changed, callback)
  window.addEventListener('storage', callback)
  return () => { window.removeEventListener(changed, callback); window.removeEventListener('storage', callback) }
}

/**
 * Track organizational changes without writing the work shelf or changing review status.
 * @returns A snapshot and a guarded toggle for a single saved work.
 */
export function useWorkIndex(): { index: Index; error: string; toggle: (field: keyof Index, id: string) => void } {
  const raw = useSyncExternalStore(subscribe, snapshot)
  return useMemo(() => {
    try {
      const index = readIndex(raw)
      return { index, error: '', toggle: (field: keyof Index, id: string) => {
        if (snapshot() !== raw) throw Error('作品分组已在其他窗口更新，请重新核对。')
        const list = index[field]
        const updated = JSON.stringify({ ...index, [field]: list.includes(id) ? list.filter(other => other !== id) : [id, ...list] })
        readIndex(updated)
        try { localStorage.setItem(key, updated) } catch { throw Error('整理未保存，请检查本机空间。') }
        window.dispatchEvent(new Event(changed))
      } }
    } catch {
      const error = '暂时无法读取作品分组。原数据已保留，所有作品仍可查看。'
      return { index: initial, error, toggle: () => { throw Error(error) } }
    }
  }, [raw])
}
