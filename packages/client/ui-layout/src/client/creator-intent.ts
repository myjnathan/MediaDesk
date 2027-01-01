import type { Channel } from './studio-store.ts'
import type { readStyles } from './style-notebook.ts'
import { zh } from './locales/creator-intent.ts'

type Book = ReturnType<typeof readStyles>
type Brief = { words: string; evidence: string; dissent: string }

/** Suggest a starting format without committing a platform or changing the work.
 * @param words - Author's explicit request, excluding evidence and style rules.
 * @returns A transparent default and the reason for it.
 */
export function advise(words: string) {
  const blocked = new Set<string>()
  const negated = /(?:不要|别|无需|不用|不必|不做|不想要|不需要|禁止|不)(?:再|先|直接)?(?:做成?|改成|剪成?|拍成?|用|生成|看|制作)?(?:一条|一篇)?(?:竖屏|横屏|短)?(视频|图文|演示|过程)/gu
  const wanted = words.replace(negated, (_, target: string) => {
    blocked.add(target)
    return ' '
  })
  const explicit = [...wanted.matchAll(/(?:只做|只要|用|做成|剪成?|生成|拍成|制作|改成|要一条|要一篇|给我一条|给我一篇)(?:一条|一篇)?(?:竖屏|横屏)?(?:短)?(视频|图文)/gu)].at(-1)?.[1]
  if (explicit && !blocked.has(explicit)) return explicit === '视频' ? zh.video : zh.images
  if (!blocked.has('图文') && /速查|随手查|现场.{0,5}查|对照表|备忘|随时查/u.test(wanted)) return zh.card
  if (!blocked.has('视频') && !blocked.has('演示')
    && /跟做|跟着做|演示|看懂.{0,10}过程|一步步|操作过程|步骤变化/u.test(wanted)) return zh.demo
  return zh.copy
}

/** @param words - Current request only. @returns Whether to leave all remembered style out. */
export function oneOff(words: string) {
  if (/只这次|只这一次|仅此一次|临时例外|(?:不要|不再|别|不用|无需|不想|不必|禁止|不(?:按|沿用|保持|使用|保留|采用|照常|遵循)).{0,10}偏好/u.test(words)) return true
  if (/(?:沿用|保持|保留|使用|照常|按).{0,8}偏好|偏好(?:照旧|不变)/u.test(words)) return false
  return /这次|本次|这一次|这回|这一篇/u.test(words)
}

/** @param book - One profile snapshot. @param channel - Exact destination.
 * @returns Only explicitly enabled rules.
 */
export function usableRules(book: Book, channel: Channel) {
  return book.paused ? [] : book.rules.filter(r => r.channel === channel && r.accepted && !r.stopped)
}

/** @param input - Independent author, evidence and counterpoint fields.
 * @param selected - Eligible and explicitly selected rules.
 * @param channel - Destination shown in the workspace.
 * @returns An editable message, never a tool call or a saved preference.
 */
export function compose(input: Brief, selected: Book['rules'], channel: Channel) {
  if (!input.words.trim()) return ''
  const plan = advise(input.words)
  const rules = oneOff(input.words) ? [] : selected
  return [
    channel + ' · ' + zh.words + '\n' + input.words.trim(),
    zh.suggestion + ' · ' + plan.format + '。' + plan.reason,
    input.evidence.trim() && zh.evidence + '\n' + JSON.stringify(input.evidence.trim()),
    input.dissent.trim() && zh.dissent + '\n' + JSON.stringify(input.dissent.trim()),
    ...rules.map(r => zh.styles + ' · ' + (r.kind.startsWith('manual-') ? zh.manual : zh.adopted) + '\n' + JSON.stringify(r.text)),
    '只做一份' + plan.format + '初稿。保留作者立场与可核实的事实，其他形式仅在另行要求时制作。',
    zh.guard,
  ].filter(Boolean).join('\n\n')
}
