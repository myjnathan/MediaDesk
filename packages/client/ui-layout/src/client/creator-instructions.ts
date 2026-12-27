/** Personal writing skills are inert text. No YAML evaluation, path lookup or executable resources. */
import { randomUUID } from '@deepseek-ai/dsh-util-crypto'
import type { Preferences } from './creator-tools.ts'

/** One reviewed local writing request with an independent enable switch. */
export type Instruction = { id: string; name: string; about: string; text: string; enabled: boolean }
const unsafe = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u202A-\u202E\u2066-\u2069]/

/**
 * Check an entry before exposing its instruction to the composer.
 * @param row - Stored profile item.
 * @returns Whether the entry is a bounded instruction.
 */
export function validInstruction(row: Instruction | null): boolean {
  return !!row && typeof row.id === 'string' && /^local-[a-f0-9-]{36}$/.test(row.id)
    && typeof row.enabled === 'boolean'
    && typeof row.name === 'string' && !!row.name.trim() && row.name.length <= 28
    && typeof row.about === 'string' && row.about.length <= 140 && !/[\r\n]/.test(row.name + row.about)
    && typeof row.text === 'string' && !!row.text.trim() && row.text.length <= 8000
    && !unsafe.test(row.name + row.about + row.text)
}

/**
 * Decode one Markdown file for human review.
 * @param name - File name only.
 * @param bytes - One explicitly chosen file.
 * @returns A review form for simple frontmatter and prose, with no execution permissions.
 */
export function readInstruction(name: string, bytes: ArrayBuffer): Instruction {
  if (!/\.md$/i.test(name) || bytes.byteLength > 32768) throw Error('请选择 32 KiB 以内的 Markdown 文件。')
  let source: string
  try { source = new TextDecoder('utf-8', { fatal: true }).decode(bytes).replace(/\r\n?/g, '\n').trim() }
  catch { throw Error('请使用 UTF-8 编码的 Markdown。') }
  if (!source || unsafe.test(source)) throw Error('文件内容为空或含有不可见控制字符。')
  const header = /^---[ \t]*\n([\s\S]*?)\n---[ \t]*(?:\n|$)/.exec(source)
  if (/^---[ \t]*\n/.test(source) && !header) throw Error('文件头缺少结束标记。')
  const meta = header?.[1] ?? ''
  const field = (key: 'name' | 'description') => {
    const result = meta.split('\n').find(line => line.startsWith(key + ':'))?.slice(key.length + 1).trim() ?? ''
    return /^[>|][-+0-9]*$/.test(result) ? '' : result.replace(/^(["'])(.*)\1$/, '$2')
  }
  const text = header ? source.slice(header[0].length).trim() : source
  if (!text || text.length > 8000) throw Error('写作指令不能为空，最多 8000 字符。')
  const title = field('name') || /^#\s+([^\n]+)/.exec(text)?.[1] || name.slice(0, -3)
  return {
    id: 'local-' + randomUUID(), enabled: false, name: title.slice(0, 28),
    about: field('description').slice(0, 140), text,
  }
}

/**
 * Apply one change to the local instruction catalog.
 * @param state - Existing preferences.
 * @param row - Proposed skill.
 * @param reserved - Built-in names.
 * @returns Replacement profile. Changes to the instruction require deliberate reactivation.
 */
export function reviseInstruction(state: Preferences, row: Instruction, reserved: readonly string[]): Preferences {
  const records = state.personal ?? []
  const next = { ...row, name: row.name.trim(), about: row.about.trim(), text: row.text.trim() }
  if (!validInstruction(next)) throw Error('请填写技能名称和写作指令，检查长度与控制字符。')
  const normalize = (name: string) => name.normalize('NFKC').toLowerCase()
  const names = [...reserved, ...state.kits.map(k => k.name), ...records.filter(r => r.id !== row.id).map(r => r.name)]
  if (names.some(name => normalize(name) === normalize(next.name))) throw Error('与已有工具重名，请换个名称。')
  const previous = records.find(item => item.id === row.id)
  if (!previous && records.length >= 24) throw Error('最多保存 24 项个人技能。')
  if (!previous || previous.text !== next.text || previous.name !== next.name || previous.about !== next.about) next.enabled = false
  return { ...state, personal: previous ? records.map(item => item.id === next.id ? next : item) : [...records, next] }
}
