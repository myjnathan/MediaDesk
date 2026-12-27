/** Project-local writing signals. No bodies, chat history or hidden automatic prompt injection. */
import type { Channel } from './studio-store.ts'
type Rule = { channel: Channel; kind: string; text: string; sources: string[]; accepted: boolean }
type Book = { paused: boolean; rules: Rule[] }
const store = 'mediadesk.writer.v1'
const patterns: [string, string, (s: string) => boolean, ((s: string) => boolean)?][] = [
  ['intro', '省去开头的问候，直接进入场景。', s => /^大家好/.test(s)],
  ['action', '先给一个可观察的动作，再展开说明。', s => /^(怎么|怎样|如何|为什么|什么|哪|能否|要不要).{2,36}[？?]/u.test(s), s => /^先(把|将|用|做|看|拿|找|让|给|去|打开|拍|从)/u.test(s)],
  ['slogan', '使用具体感受，少写宣传口号。', s => /绝绝子|必看|封神|天花板|全网最|闭眼入|宝藏级/.test(s)],
  ['cta', '结尾自然收束，少用固定的点赞请求。', s => /(点个赞|点赞收藏|求关注|关注我|记得收藏).{0,14}$/su.test(s)],
  ['tone', '减少连续感叹号，语气平实。', s => /[！!]{2,}/.test(s)],
  ['lead', '省去冗长引言，从具体内容开始。', s => /^.{0,12}(今天[我要想]*给大家(分享|介绍)|今天我们来聊|这篇文章将)/su.test(s)],
  ['paragraph', '长段落拆开写，每段一个重点。', s => s.length > 80 && !s.includes('\n'), s => s.length > 55 && s.split(/\n+/).length >= 3],
  ['ending', '用开放的问题收尾。', s => s.length > 30 && !/[？?]$/.test(s), s => s.length > 24 && /[？?]$/.test(s)],
]

export function readStyles(): Book {
  const raw = localStorage.getItem(store)
  if (!raw) return { paused: false, rules: [] }
  const value = JSON.parse(raw) as Book
  if (typeof value.paused !== 'boolean' || !Array.isArray(value.rules) ||
    value.rules.some(row => typeof row.kind !== 'string' || typeof row.channel !== 'string' || typeof row.text !== 'string' || typeof row.accepted !== 'boolean'
      || !Array.isArray(row.sources) || row.sources.some(id => typeof id !== 'string'))) throw Error('风格记录无法读取')
  return value
}
export function saveStyles(book: Book, next: Book) {
  if (JSON.stringify(book) !== JSON.stringify(readStyles())) throw Error('分身已在其他窗口更新。')
  localStorage.setItem(store, JSON.stringify(next))
}
export function collectStyle(id: string, channel: Channel, before: string, after: string) {
  const book = readStyles()
  if (book.paused || before === after) return
  const rules = book.rules.map(r => ({ ...r, sources: [...r.sources] }))
  for (const [kind, text, was, now] of patterns) {
    const found = rules.find(x => x.kind === kind && x.channel === channel)
    const applies = now ? now(after.trim()) : !was(after.trim())
    if (!applies && found) found.sources = found.sources.filter(src => src !== id)
    if (!applies || !was(before.trim())) continue
    if (!found) rules.push({ channel, kind, text, sources: [id], accepted: false })
    else if (!found.sources.includes(id)) found.sources.push(id)
  }
  saveStyles(book, { ...book, rules })
}
