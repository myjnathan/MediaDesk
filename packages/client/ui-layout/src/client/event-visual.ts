import type { Cue } from './event-plan.ts'

export type VisualLabel = { id: string; confidence: number }
export type VisualShot = { start: number; end: number; quality: number; labels: VisualLabel[] }
export type VisualSource = { source: string; shots: VisualShot[] }
export const VISUAL_THEMES = ['bird', 'flower', 'water', 'mountain', 'instrument'] as const
export type VisualTheme = (typeof VISUAL_THEMES)[number]
export type VisualMatch = {
  cueId: string
  source: string
  shot: VisualShot
  theme: VisualTheme
  label: string
  confidence: number
  score: number
  clipStart: number
  clipEnd: number
  reason: string
}

export const VISUAL_CONFIDENCE = 0.65
const MAX_LABELS = 12

type LabelInfo = { theme: VisualTheme; name: string }
const LABELS = new Map<string, LabelInfo>()
const normalized = (id: string) => id.trim().toLowerCase().replace(/[_-]+/g, ' ').replace(/\s+/g, ' ')
function addLabels(theme: VisualTheme, entries: [string, string][]) {
  for (const [id, name] of entries) LABELS.set(normalized(id), { theme, name })
}
addLabels('bird', [
  ['bird', '鸟'], ['owl', '猫头鹰'], ['eagle', '鹰'], ['hawk', '鹰'], ['falcon', '隼'], ['parrot', '鹦鹉'],
  ['duck', '鸭子'], ['penguin', '企鹅'], ['swan', '天鹅'], ['chicken', '鸡'], ['rooster', '公鸡'],
  ['pigeon', '鸽子'], ['hummingbird', '蜂鸟'], ['songbird', '鸣禽'], ['waterfowl', '水鸟'],
  ['bird of prey', '猛禽'], ['seagull', '海鸥'], ['crow', '乌鸦'], ['sparrow', '麻雀'], ['peacock', '孔雀'],
])
addLabels('flower', [
  ['flower', '花'], ['sunflower', '向日葵'], ['rose', '玫瑰'], ['daisy', '雏菊'], ['tulip', '郁金香'],
  ['lily', '百合'], ['orchid', '兰花'], ['lotus', '荷花'], ['blossom', '花朵'], ['petal', '花瓣'],
  ['bouquet', '花束'], ['wildflower', '野花'], ['cherry blossom', '樱花'], ['dandelion', '蒲公英'],
])
addLabels('water', [
  ['sea', '海'], ['ocean', '海洋'], ['water', '水'], ['lake', '湖'], ['river', '河'], ['waterfall', '瀑布'],
  ['wave', '浪'], ['waves', '浪'], ['beach', '海滩'], ['shore', '岸边'], ['coast', '海岸'], ['pond', '池塘'],
  ['stream', '溪流'], ['creek', '小溪'], ['seashore', '海滨'], ['reservoir', '水库'],
])
addLabels('mountain', [
  ['mountain', '山'], ['mountains', '山脉'], ['hill', '山丘'], ['peak', '山峰'], ['valley', '山谷'],
  ['volcano', '火山'], ['cliff', '悬崖'], ['ridge', '山脊'], ['canyon', '峡谷'], ['slope', '山坡'],
])
addLabels('instrument', [
  ['guitar', '吉他'], ['acoustic guitar', '木吉他'], ['electric guitar', '电吉他'], ['bass guitar', '贝斯'],
  ['piano', '钢琴'], ['grand piano', '钢琴'], ['musical keyboard', '键盘乐器'], ['violin', '小提琴'],
  ['cello', '大提琴'], ['drum', '鼓'], ['drums', '鼓'], ['drum kit', '架子鼓'], ['percussion', '打击乐器'],
  ['flute', '长笛'], ['trumpet', '小号'], ['saxophone', '萨克斯'], ['musical instrument', '乐器'],
  ['harp', '竖琴'], ['accordion', '手风琴'], ['harmonica', '口琴'], ['banjo', '班卓琴'],
  ['ukulele', '尤克里里'], ['trombone', '长号'], ['clarinet', '单簧管'],
])

const RULES: { theme: VisualTheme; mask: RegExp; words: string[] }[] = [
  {
    theme: 'bird',
    mask: /鸟瞰图?|鸟枪/g,
    words: ['猫头鹰', '啄木鸟', '蜂鸟', '老鹰', '小鸟', '飞鸟', '鸟类', '候鸟', '海鸟', '水鸟', '鸟', '鹰',
      '鸽子', '天鹅', '鸭子', '鹦鹉', '企鹅', '燕子', '白鹭', '仙鹤', '孔雀', '喜鹊', '麻雀', '翠鸟', '猛禽'],
  },
  {
    theme: 'flower',
    mask: /花费|花钱|花时间|花心思|花精力|花销|花掉|花了|花哨|花招|花样|花心|眼花|花白/g,
    words: ['向日葵', '玫瑰花', '玫瑰', '牡丹', '樱花', '桃花', '荷花', '莲花', '兰花', '菊花', '郁金香',
      '百合', '雏菊', '梅花', '杏花', '梨花', '花海', '花束', '花丛', '花园', '花瓣', '鲜花', '花朵',
      '花卉', '赏花', '种花', '插花', '开花', '花草', '花田', '花'],
  },
  {
    theme: 'water',
    mask: /海报|海量|海拔|海鲜|海选|海归|海外|海派|海洛因|花海|上海|海南|青海|水平|水泥|水果|水货|水军|薪水|汽水|香水|风水|喝水|饮水|茶水|开水|热水|冷水|温水|江湖|河南|河北|湖南|湖北|江西|江苏|浙江|黑龙江/g,
    words: ['大海', '海边', '海岸', '海滩', '海面', '海景', '海浪', '海水', '海洋', '海', '水面', '湖水',
      '湖泊', '湖', '河水', '河流', '小河', '河', '江水', '江', '溪流', '小溪', '溪', '瀑布', '池塘',
      '水池', '浪花', '波浪', '水波', '水边', '水上', '水里', '水中', '水流', '水景', '水'],
  },
  {
    theme: 'mountain',
    mask: /山东|山西|唐山|佛山|中山|鞍山|山寨|山人|靠山|人山人海|冰山一角/g,
    words: ['高山', '山峰', '山顶', '山坡', '山谷', '山脊', '山脉', '山路', '登山', '爬山', '山林', '大山',
      '雪山', '青山', '山峦', '山景', '山崖', '悬崖', '火山', '山丘', '山野', '山里', '山上', '山下',
      '山间', '山脚', '山'],
  },
  {
    theme: 'instrument',
    mask: /鼓励|鼓舞|鼓动|鼓吹|鼓噪|鼓掌|一鼓作气/g,
    words: ['乐器', '吉他', '电吉他', '木吉他', '贝斯', '钢琴', '小提琴', '大提琴', '架子鼓', '手鼓',
      '大鼓', '小鼓', '腰鼓', '打鼓', '敲鼓', '击鼓', '鼓手', '鼓声', '长笛', '小号', '萨克斯', '竖琴',
      '口琴', '手风琴', '二胡', '古筝', '琵琶', '笛子', '唢呐', '葫芦丝', '马头琴', '尤克里里', '班卓琴',
      '单簧管', '长号', '鼓'],
  },
]

const NON_NEGATION = /不要错过|别错过|不要忘了|别忘了|不要漏掉|别漏掉|不仅|不只|不光|不但|不止|非常|非得|非但|特别|别人|别的|别处|别样|告别|分别|类别|区别|级别|性别|识别|辨别|别扭|未来|不错|不少/g
const NEGATION = /(?:没有|没拍到|没看到|没拍|没看|没|未拍摄|未拍|未|不要|不用|别|勿|不是|并非|无需|不需要|不|拒绝|避免)[^，。！？；,.!?;：:]{0,10}$/
const CLAUSE = /[，。！？；,.!?;：:\n]/
const CONTRAST = /但是?|可是|不过|而是|却|只有|只|还有|以及|并且|而且|同时|而|所以|因此|于是|然后|后来|结果/

function mask(text: string, pattern: RegExp) {
  return text.replace(pattern, value => ' '.repeat(value.length))
}

function negated(text: string, index: number) {
  const before = text.slice(0, index).split(CLAUSE).at(-1) ?? ''
  const tail = before.split(CONTRAST).at(-1) ?? ''
  return NEGATION.test(tail)
}

export function cueThemes(text: string): VisualTheme[] {
  const themes: VisualTheme[] = []
  if (typeof text !== 'string' || !text) return themes
  const base = mask(text, NON_NEGATION)
  for (const rule of RULES) {
    const cleaned = mask(base, rule.mask)
    const found = rule.words.some(word => {
      for (let at = cleaned.indexOf(word); at >= 0; at = cleaned.indexOf(word, at + word.length)) {
        if (!negated(cleaned, at)) return true
      }
      return false
    })
    if (found) themes.push(rule.theme)
  }
  return themes
}

export function labelName(id: string): LabelInfo | undefined {
  if (typeof id !== 'string') return undefined
  return LABELS.get(normalized(id))
}

export function shotLabels(labels: VisualLabel[]) {
  const found: { id: string; name: string; theme: VisualTheme; confidence: number }[] = []
  for (const label of labels) {
    if (!label || typeof label.id !== 'string' || !Number.isFinite(label.confidence) ||
      label.confidence < VISUAL_CONFIDENCE) continue
    const info = labelName(label.id)
    if (!info) continue
    if (found.some(item => item.name === info.name)) continue
    found.push({ id: label.id, name: info.name, theme: info.theme, confidence: label.confidence })
  }
  return found.sort((a, b) => b.confidence - a.confidence || a.name.localeCompare(b.name))
}

export function describeShot(shot: VisualShot): string {
  const labels = shotLabels(shot.labels).slice(0, 3)
  const quality = Math.round(Math.max(0, Math.min(1, shot.quality)) * 100)
  if (!labels.length) return `未识别主题，不自动匹配 · 画质 ${quality}%`
  const clues = labels.map(label => `${label.name} ${Math.round(label.confidence * 100)}%`).join('、')
  return `画面线索：${clues} · 画质 ${quality}%`
}

export function shotScore(shot: VisualShot): number {
  const best = shotLabels(shot.labels)[0]?.confidence ?? 0
  return Math.round((best * 0.7 + Math.max(0, Math.min(1, shot.quality)) * 0.3) * 1000) / 1000
}

export function matchShots(cues: Cue[], sources: VisualSource[]): VisualMatch[] {
  const used = new Set<string>()
  const matches: VisualMatch[] = []
  const order = new Map(sources.map((item, index) => [item.source, index]))
  for (const cue of cues) {
    const duration = cue.end - cue.start
    if (!(duration > 0)) continue
    const themes = cueThemes(cue.text)
    if (!themes.length) continue
    type Candidate = VisualMatch & { key: string; order: number }
    const best = new Map<string, Candidate>()
    for (const { source, shots } of sources) {
      const sourceOrder = order.get(source) ?? 0
      for (const shot of shots) {
        if (!Number.isFinite(shot.start) || !Number.isFinite(shot.end) || shot.start < 0 || shot.end <= shot.start) continue
        if (shot.end - shot.start + 1e-6 < duration) continue
        for (const label of shotLabels(shot.labels)) {
          if (!themes.includes(label.theme)) continue
          const key = JSON.stringify([source, shot.start, shot.end])
          if (used.has(key)) continue
          const score = Math.round((label.confidence * 0.7 +
            Math.max(0, Math.min(1, shot.quality)) * 0.3) * 1000) / 1000
          const prior = best.get(key)
          if (prior && prior.score >= score) continue
          const quality = Math.round(Math.max(0, Math.min(1, shot.quality)) * 100)
          best.set(key, {
            cueId: cue.id,
            source,
            shot,
            theme: label.theme,
            label: label.name,
            confidence: label.confidence,
            score,
            clipStart: 0,
            clipEnd: 0,
            reason: `画面线索：${label.name}（置信度 ${Math.round(label.confidence * 100)}%）· 画质 ${quality}%`,
            key,
            order: sourceOrder,
          })
        }
      }
    }
    if (!best.size) continue
    const ranked = [...best.values()].sort((a, b) =>
      b.score - a.score || a.order - b.order || a.shot.start - b.shot.start || a.source.localeCompare(b.source))
    const pick = ranked[0]
    if (!pick) continue
    used.add(pick.key)
    const middle = (pick.shot.start + pick.shot.end) / 2
    const clipStart = Math.min(Math.max(pick.shot.start, middle - duration / 2), pick.shot.end - duration)
    matches.push({
      cueId: cue.id,
      source: pick.source,
      shot: pick.shot,
      theme: pick.theme,
      label: pick.label,
      confidence: pick.confidence,
      score: pick.score,
      clipStart,
      clipEnd: clipStart + duration,
      reason: pick.reason,
    })
  }
  return matches
}

export function validVisualShots(value: unknown, duration: number): VisualShot[] {
  const shots: VisualShot[] = []
  if (!Array.isArray(value) || !Number.isFinite(duration) || duration <= 0) return shots
  for (const raw of value.slice(0, 48)) {
    if (!raw || typeof raw !== 'object') continue
    if (!('start' in raw) || !('end' in raw) || !('quality' in raw) || !('labels' in raw)) continue
    const start = raw.start
    const end = raw.end
    const quality = raw.quality
    if (typeof start !== 'number' || typeof end !== 'number' || typeof quality !== 'number') continue
    if (!Number.isFinite(start) || !Number.isFinite(end) || !Number.isFinite(quality)) continue
    if (start < 0 || end <= start || end > duration + 0.001 || quality < 0 || quality > 1) continue
    const rawLabels: unknown = raw.labels
    if (!Array.isArray(rawLabels)) continue
    const labelList: unknown[] = rawLabels
    const labels: VisualLabel[] = []
    for (const label of labelList.slice(0, MAX_LABELS)) {
      if (!label || typeof label !== 'object' || !('id' in label) || !('confidence' in label)) continue
      if (typeof label.id !== 'string' || !label.id || label.id.length > 128) continue
      if (typeof label.confidence !== 'number' || !Number.isFinite(label.confidence)) continue
      if (label.confidence < 0 || label.confidence > 1) continue
      labels.push({ id: label.id, confidence: label.confidence })
    }
    if (!labels.length) continue
    shots.push({ start, end, quality, labels })
  }
  return shots
}
