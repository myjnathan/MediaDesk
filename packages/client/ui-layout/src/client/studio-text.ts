/** Offline text transformations in UTF-16 offsets, as used by the native text area. */
import type { Copy } from './studio-store.ts'

/**
 * Prepare an independent work from the selected local text.
 * @param name - Source name.
 * @param source - Explicit selection or body.
 * @returns Uncommitted new work.
 */
export function documentDraft(name: string, source: string): Copy {
  const text = source.trim()
  const heading = /\.md$/i.test(name) && /^#[ \t]+([^\r\n]+)\r?\n/.exec(text)
  const body = heading && (heading[1] ?? '').length <= 120 ? text.slice(heading[0].length).trim() : ''
  if (!text) throw Error('请选择有文字的段落再起稿。')
  if ((body || text).length > 50000) throw Error('每篇最多 5 万字符。请选取较短的段落。')
  return {
    title: body && heading ? (heading[1] ?? '').trim() : Array.from(name.replace(/\.[^.]*$/, '')).slice(0, 60).join('') || '新作品',
    body: body || text, tags: '',
  }
}

/**
 * Count matches without interpreting the search string as a pattern.
 * @param text - Current draft.
 * @param key - Literal query.
 * @returns Non-overlapping match count.
 */
export function occurrences(text: string, key: string): number {
  if (!key) return 0
  let count = 0
  for (let i = text.indexOf(key); i !== -1; i = text.indexOf(key, i + key.length)) count++
  return count
}

/**
 * Bound the expanded result before replacing all literal matches.
 * @param text - Input.
 * @param key - Literal query.
 * @param value - Replacement.
 * @returns Size-checked text.
 */
export function replaceDraft(text: string, key: string, value: string): string {
  const count = occurrences(text, key)
  if (!count) return text
  const limit = 2 * 1024 * 1024
  const error = '替换后超过 2 MiB，请缩短替换内容。'
  if (text.length + count * (value.length - key.length) > limit) throw Error(error)
  const next = text.replaceAll(key, () => value)
  if (new TextEncoder().encode(next).byteLength > limit) throw Error(error)
  return next
}

type Style = 'heading' | 'bold' | 'quote'

/**
 * Apply Markdown markup at a text field selection.
 * @param text - Source.
 * @param start - Selection start.
 * @param end - Selection end.
 * @param style - Formatting command.
 * @returns Source with Markdown delimiters.
 */
export function styleDraft(text: string, start: number, end: number, style: Style): string {
  if (style === 'bold') return text.slice(0, start) + '**' + (text.slice(start, end) || '重点') + '**' + text.slice(end)
  const from = text.slice(0, start).lastIndexOf('\n') + 1
  const stop = text.indexOf('\n', end > start ? end - 1 : end)
  const to = stop === -1 ? text.length : stop
  const lines = text.slice(from, to).split('\n').map(line =>
    style === 'quote' ? '> ' + line : '## ' + line.replace(/^#{1,6}\s+/, ''))
  return text.slice(0, from) + lines.join('\n') + text.slice(to)
}

/**
 * Prepare a copy only. Keep markup and subtitles inert when exporting as text.
 * @param name - Display name, never a write path.
 * @param text - Edited source.
 * @returns The narrow desktop copy command.
 */
export function previewCopy(name: string, text: string) {
  if (!text.trim()) throw Error('请先填写文件内容。')
  if (new TextEncoder().encode(text).length > 2097152) throw Error('内容超过 2 MiB，请分段保存。')
  return { op: 'write', format: /\.md$/i.test(name) ? 'md' : 'txt', text }
}
