/** A conservative excerpt. Do not split decimal numbers, dates, abbreviations or web addresses. */
const protect = /[\p{N}零〇一二三四五六七八九十百千万亿两年月日时分秒早晚点晨昨明今省市区县镇村街路站园湖岸山桥海湾港岛滩河店院馆场巷道@#]|时间|地点|地址|周末|星期|上午|下午|晚上|中午|夜里|凌晨|位置|来源|坐标|位于|来自|拍于|拍摄于|摄于|https?:\/\/|《|“|\b(?:in|at|on|from|by|to|near|today|tomorrow|yesterday)\b/iu

/** @param body - Original copy. @returns An excerpt and all omitted phrases, in order. */
export function excerpt(body: string) {
  const sentences = body.split(/(?<=[。！？!?])|(?<=\.)\s+|\r?\n/u).map(s => s.trim()).filter(Boolean)
  const kept: string[] = [], omitted: string[] = []
  sentences.forEach((sentence,i) => {
    if (!i || i === sentences.length-1 || protect.test(sentence)) kept.push(sentence)
    else omitted.push(sentence)
  })
  return {kept,omitted}
}

type Fact = { key:string; line:number; context:string }
function facts(text:string) {
  const entries: Fact[] = []
  const matcher = /[+-]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?(?:[ \t]*(?:%|‰|万?元|美元|[千公]米|毫米|厘米|米|公里|公斤|千克|克|斤|升|毫升|小时|分钟|年|月|日|天|时|分|秒|人|份|次|张|个|万|亿|℃|km|kg|cm|mm|m|g))?/giu
  for (const [i,line] of text.normalize('NFKC').split(/\r?\n/).entries()) {
    for (const match of line.matchAll(matcher)) {
      const before = Math.max(0,match.index - 32)
      const end = match.index + match[0].length + 32
      entries.push({key:match[0].replace(/[,\s]/g,''),line:i+1,
        context:(before ? '…' : '') + line.slice(before,end).trim() + (line.length > end ? '…' : '')})
    }
  }
  return entries
}

function difference(from:Fact[],to:Fact[]) {
  const counts = new Map<string,number>()
  for (const {key} of to) counts.set(key,(counts.get(key) ?? 0) + 1)
  return from.filter(({key})=>{
    const n = counts.get(key) ?? 0
    if (n) counts.set(key,n-1)
    return !n
  })
}

/**
 * Compare occurrences, preserving repeated facts and source context.
 * @param source - Author's reference.
 * @param copy - Draft being checked.
 * @returns Local evidence, never an assertion of factual correctness.
 */
export function compareFacts(source:string,copy:string) {
  const original = facts(source), draft = facts(copy)
  if (!original.length && !draft.length) return '两份文字里都没有找到阿拉伯数字。'
  const unmatched = [
    ...difference(original,draft).map(x=>'来源 · 第 ' + x.line + ' 行（文稿中缺少）  ' + x.context),
    ...difference(draft,original).map(x=>'文稿 · 第 ' + x.line + ' 行（来源中未见）  ' + x.context),
  ]
  if (!unmatched.length) return '两份文字中识别的 ' + original.length + ' 项数字及常用单位一致。仍需核对对应的对象和上下文。'
  return '发现 ' + unmatched.length + ' 处待核对\n' + unmatched.slice(0,60).join('\n') + (unmatched.length > 60 ? '\n仅显示前 60 处差异，请分段核对。' : '')
}
