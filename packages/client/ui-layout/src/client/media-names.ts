/** Display names are profile-local UI data. Never pass one to a file or publication operation. */
import { useMemo, useSyncExternalStore } from 'react'
import { suffix, type MediaFile } from './studio-media.ts'

const key = 'mediadesk.media-names.v1'
const changed = 'mediadesk-media-names'
const identifier = /^MediaDesk-[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}\.(?:txt|md|srt|docx|pptx|xlsx|pdf|png|mp4)$/
type Names = ReadonlyMap<string, string>
type Catalog = { names: Names; error: string; save: (file: string, text: string) => void }

function validate(id: string, name: string) {
  if (!identifier.test(id) || !name.trim() || name.length > 60 || /[\p{Cc}\u202a-\u202e\u2066-\u2069/\\]/u.test(name)) {
    throw Error('请使用 1 到 60 个字符，避免斜杠、换行或控制字符。')
  }
}

function parse(raw: string | null) {
  const result = new Map<string, string>()
  if (raw === null) return result
  const value = JSON.parse(raw) as unknown
  if (!Array.isArray(value)) throw Error('无效的素材索引')
  for (const pair of value as unknown[]) {
    if (!Array.isArray(pair) || pair.length !== 2 || typeof pair[0] !== 'string' || typeof pair[1] !== 'string'
      || result.has(pair[0])) throw Error('无效的素材名称')
    validate(pair[0], pair[1])
    result.set(pair[0], pair[1])
  }
  return result
}

function snapshot() {
  try { return localStorage.getItem(key) } catch { return 'unavailable' }
}

// Optional display labels can fail independently of the saved work.
export function rememberImages(ids: string[], labels: string[]) {
  try {
    const raw = snapshot()
    const names = parse(raw)
    ids.forEach((id,i) => {
      const label = labels[i]?.split('/').pop()?.slice(-60)
      if (!label) return
      validate(id,label)
      names.set(id,label)
    })
    if (snapshot() !== raw) return
    localStorage.setItem(key,JSON.stringify([...names]))
    window.dispatchEvent(new Event(changed))
  } catch { /* Opaque IDs remain available if labels cannot be saved. */ }
}

function subscribe(callback: () => void) {
  window.addEventListener(changed, callback)
  window.addEventListener('storage', callback)
  return () => { window.removeEventListener(changed, callback); window.removeEventListener('storage', callback) }
}

/**
 * Read optional names and provide a guarded write bound to the rendered snapshot.
 * @returns A name map, a possible read error and a single-file update function.
 */
export function useMediaNames(): Catalog {
  const raw = useSyncExternalStore(subscribe, snapshot)
  return useMemo(() => {
    try {
      const names = parse(raw)
      return { names, error: '', save: (file: string, text: string) => {
        if (snapshot() !== raw) throw Error('显示名已在其他窗口更新。请取消后重新核对。')
        const next = new Map(names)
        if (text === '' && names.has(file)) next.delete(file)
        else { validate(file, text); next.set(file, text.trim()) }
        try { localStorage.setItem(key, JSON.stringify([...next])) } catch { throw Error('名称未保存，请检查本机空间。') }
        window.dispatchEvent(new Event(changed))
      } }
    } catch {
      const error = '副本显示名无法读取。原数据已保留，可使用编号辨识。'
      return { names: new Map<string, string>(), error, save: () => { throw Error(error) } }
    }
  }, [raw])
}

/**
 * Resolve a stable label and distinguish same-name files using their generated suffix.
 * @param names - Validated local names.
 * @param file - Opaque local export identifier.
 * @returns Plain text for confirmation surfaces only.
 */
export function copyLabel(names: Names, file: string): string {
  return [names.get(file), file.slice(-12)].filter(Boolean).join(' · ')
}

/**
 * Search only listed copies. Names can never create another file reference.
 * @param files - Actual files reported by this profile.
 * @param names - Display names by opaque file ID.
 * @param group - Optional media type.
 * @param query - A keyword, format or part of the file ID.
 * @returns Matching rows with their original IDs.
 */
export function filterCopies(files: MediaFile[], names: Names, group: string, query: string): MediaFile[] {
  const key = query.trim().normalize('NFKC').toLowerCase()
  return files.filter(({ file }) => {
    const ext = suffix(file)
    const type = ext === 'mp4' ? '视频' : ext === 'png' ? '图片' : ext === 'srt' ? '字幕' : '文档'
    return (!group || type === group) && [names.get(file), file].join(' ').normalize('NFKC').toLowerCase().includes(key)
  })
}
