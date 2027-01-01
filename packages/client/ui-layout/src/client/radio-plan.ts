/** Pure radio program planning, risk auditing, track locking and package formatting. */

/** Reference-only broadcast QC disclaimer shared across text and UI. */
export const RADIO_DISCLAIMER = '仅对应参考指标，不声称达到任何广播电台播出认证；机器质检不替代人工耳机试听。'

/** Honest notice used whenever no host recording exists. */
export const RADIO_HOST_MISSING_NOTICE = '主持录音缺失 · 仅交付采访分件与串词'

/** Preset labels revealed only after exiting blind preview. */
export const radioStyleLabels = { A: '温暖铺底', B: '清晰播讲', C: '通透轻快' } as const

/** Blind preview direction identifier. */
export type RadioStyleDirection = keyof typeof radioStyleLabels

/** One selected subtitle cue with source time and speaker. */
export type RadioCue = {
  id: string
  source: string
  start: number
  end: number
  text: string
  speaker: string
}

/** Whether a verified host recording accompanies the interview clips. */
export type RadioHostStatus = 'present' | 'missing_host_recording'

/** Risk category produced by `auditRadioCuts`. */
export type RadioRiskKind =
  | 'negation'
  | 'correction'
  | 'withdrawal'
  | 'orphan_question'
  | 'orphan_answer'
  | 'unverified_speaker'

/** One context audit warning with the neighbouring cue ids to replay. */
export type RadioRisk = {
  id: string
  kind: RadioRiskKind
  severity: 'warning' | 'info'
  cueId: string
  contextCueIds: string[]
  message: string
}

/** Four-track radio mixer identifiers. */
export type RadioTrackId = 'interview' | 'host' | 'ambience' | 'music'

/** One editable mixer track with lock protection. */
export type RadioTrack = {
  id: RadioTrackId
  name: string
  gainDb: number
  fadeInSec: number
  fadeOutSec: number
  muted: boolean
  locked: boolean
  available: boolean
}

/** Partial mixer track update. */
export type RadioTrackPatch = Partial<Pick<RadioTrack, 'gainDb' | 'fadeInSec' | 'fadeOutSec' | 'muted' | 'locked'>>

/** Options for building the radio rundown. */
export type RadioRundownOptions = {
  hostStatus?: RadioHostStatus
  hostRecording?: boolean
  topicGapSec?: number
  sourceLicenses?: Record<string, string>
  intro?: string
  outro?: string
  transitions?: Record<string, string>
}

/** One topic-grouped rundown block with its generated or edited transition. */
export type RadioRundownBlock = {
  id: string
  index: number
  topic: string
  source: string
  cueIds: string[]
  start: number
  end: number
  durationSec: number
  transition: string
}

/** One cue in air order with cumulative program clock. */
export type RadioRundownItem = {
  index: number
  cueId: string
  blockIndex: number
  source: string
  speaker: string
  text: string
  start: number
  end: number
  durationSec: number
  airStart: number
  airEnd: number
}

/** Source authorization row shown in the source table. */
export type RadioSourceRow = {
  source: string
  cueCount: number
  speakers: string[]
  durationSec: number
  license: string
}

/** Complete radio rundown with honest host status and disclaimer. */
export type RadioRundown = {
  title: string
  hostStatus: RadioHostStatus
  hostNotice: string
  intro: string
  outro: string
  blocks: RadioRundownBlock[]
  runningOrder: RadioRundownItem[]
  totalDurationSec: number
  durationSec: number
  sourceTable: RadioSourceRow[]
  disclaimer: string
}

/** Measured QC metrics subset used by package formatting. */
export type RadioQcMetricsSummary = {
  codec?: string | undefined
  sampleRate?: number | undefined
  channels?: number | undefined
  bitsPerSample?: number | undefined
  bitRate?: number | undefined
  duration?: number | undefined
  integratedLufs?: number | null | undefined
  truePeakDbtp?: number | null | undefined
  lra?: number | null | undefined
  vocalClarityDb?: number | null | undefined
  silent?: boolean | undefined
  pumpingDetected?: boolean | undefined
  pumpingEvents?: number | undefined
}

/** Measured QC result subset used by package formatting and UI display. */
export type RadioQcSummary = {
  metrics: RadioQcMetricsSummary
  checks?: {
    id: string
    label: string
    ok: boolean
    actual: string
    expected: string
    message: string
  }[] | undefined
  passed: boolean
  warnings?: string[] | undefined
  disclaimer?: string | undefined
}

/** Source authorization entry supplied to package formatting. */
export type RadioSourceEntry = {
  source: string
  license?: string | undefined
  authorized?: boolean | undefined
  note?: string | undefined
}

/** Text package with transcript, running order, source table and measured QC. */
export type RadioPackage = {
  transcript: string
  runningOrder: string
  sourceTable: string
  qc: string
  text: string
}

const ADJACENT_SEC = 30
const ANSWER_SEC = 20
const NEGATION = /不是|并非|不对|没有|未必|不意味着|不等于|不一定|不算/
const CORRECTION = /更正|纠正|改错|改口|说错|错了|准确地说|确切地说|应该是|其实我|补充一下|修正|准确讲/
const WITHDRAWAL = /撤回|收回|撤销|作废|不算了|当我没说|别播|别放|删掉|删除|删去|忽略(?:刚才|上一句|这句)|(?:上一句|刚才那句).{0,8}(?:不算|作废|撤回|收回|删)/
const QUESTION = new RegExp([
  '[？?]\\s*$',
  '[？?]',
  '(怎么|怎样|如何|为什么|为何|什么|哪里|哪儿|哪个|哪些|谁|多少|几时|几点|是否|能否|能不能|可不可以|有没有|是不是|对不对|好不好|行不行|吗|呢|请问|想问|问一下)(?:[。！!，,\\s]|$)',
  '请.{0,12}(介绍|说说|讲讲|分享|谈谈|演示|示范)',
].join('|'))
const UNVERIFIED_SPEAKER = /待核实|未核实|未知|存疑|不确定|不详|匿名/

function compactText(text: string): string {
  return text.replace(/[\s\p{P}\p{S}]+/gu, '')
}

function round3(value: number): number {
  return Math.round(value * 1000) / 1000
}

function isQuestion(text: string): boolean {
  return QUESTION.test(text)
}

function riskKindOf(text: string): 'withdrawal' | 'correction' | 'negation' | undefined {
  if (WITHDRAWAL.test(text)) return 'withdrawal'
  if (CORRECTION.test(text)) return 'correction'
  if (NEGATION.test(text)) return 'negation'
  return undefined
}

const RISK_MESSAGES: Record<RadioRiskKind, string> = {
  withdrawal: '相邻句含撤回/收回表述，只选这一句可能播出了已被撤回的内容，请回听上下文。',
  correction: '相邻句含更正/纠正表述，只选这一句可能留下已被更正的旧说法，请回听上下文。',
  negation: '相邻句含否定表述（如“不是/并非/不对”），只选这一句可能改变原意，请回听上下文。',
  orphan_question: '只选入问句而漏掉相邻答句，听众可能听不到下文，请回听上下文。',
  orphan_answer: '只选入答句而漏掉相邻问句，听众可能听不懂来由，请回听上下文。',
  unverified_speaker: '说话人未核实或未填写，播出前请确认身份，避免错误归属。',
}

/**
 * Audits selected cuts against all cues for skipped negation/correction/withdrawal neighbours, orphan Q&A and unverified speakers.
 * @param allCues - Every parsed cue across sources.
 * @param selectedIds - Selected cue ids in edit order.
 * @returns Deterministic risk rows that never modify the selection.
 */
export function auditRadioCuts(allCues: RadioCue[], selectedIds: string[] | ReadonlySet<string>): RadioRisk[] {
  const chosen = new Set<string>(selectedIds)
  const byId = new Map(allCues.map(cue => [cue.id, cue]))
  const sources = new Map<string, RadioCue[]>()
  for (const cue of allCues) {
    const list = sources.get(cue.source) ?? []
    list.push(cue)
    sources.set(cue.source, list)
  }
  for (const list of sources.values()) list.sort((a, b) => a.start - b.start || a.end - b.end)

  const risks: RadioRisk[] = []
  const seen = new Set<string>()
  const push = (risk: RadioRisk) => {
    if (seen.has(risk.id)) return
    seen.add(risk.id)
    risks.push(risk)
  }
  for (const cue of allCues) {
    if (!chosen.has(cue.id)) continue
    const list = sources.get(cue.source) ?? []
    const position = list.findIndex(item => item.id === cue.id)
    const prev = position > 0 ? list[position - 1] : undefined
    const next = position >= 0 ? list[position + 1] : undefined
    const adjacent: RadioCue[] = []
    if (prev && cue.start - prev.end <= ADJACENT_SEC) adjacent.push(prev)
    if (next && next.start - cue.end <= ADJACENT_SEC) adjacent.push(next)
    for (const neighbour of adjacent) {
      if (chosen.has(neighbour.id)) continue
      if (neighbour.source !== cue.source) continue
      const kind = riskKindOf(neighbour.text)
      if (!kind) continue
      push({
        id: `risk:${kind}:${cue.id}:${neighbour.id}`, kind, severity: 'warning', cueId: cue.id,
        contextCueIds: [cue.id, neighbour.id], message: RISK_MESSAGES[kind],
      })
    }
    if (isQuestion(cue.text)) {
      const answer = next && next.start - cue.end <= ANSWER_SEC && !isQuestion(next.text) ? next : undefined
      if (!answer || !chosen.has(answer.id)) {
        push({
          id: `risk:orphan_question:${cue.id}`, kind: 'orphan_question', severity: 'warning', cueId: cue.id,
          contextCueIds: answer ? [cue.id, answer.id] : [cue.id], message: RISK_MESSAGES.orphan_question,
        })
      }
    } else if (prev && cue.start - prev.end <= ANSWER_SEC && isQuestion(prev.text) && !chosen.has(prev.id)) {
      push({
        id: `risk:orphan_answer:${cue.id}`, kind: 'orphan_answer', severity: 'warning', cueId: cue.id,
        contextCueIds: [prev.id, cue.id], message: RISK_MESSAGES.orphan_answer,
      })
    }
    const speaker = cue.speaker.trim()
    if (!speaker || UNVERIFIED_SPEAKER.test(speaker)) {
      push({
        id: `risk:unverified_speaker:${cue.id}`, kind: 'unverified_speaker', severity: 'warning', cueId: cue.id,
        contextCueIds: [cue.id], message: RISK_MESSAGES.unverified_speaker,
      })
    }
  }
  if (risks.length === 0 && chosen.size === 0 && byId.size > 0) return []
  return risks
}

function topicOf(cues: RadioCue[]): string {
  const picked = cues.find(cue => compactText(cue.text).length >= 4) ?? cues[0]
  const cleaned = picked ? picked.text.replace(/\s+/g, ' ').trim() : ''
  if (!cleaned) return '未命名话题'
  return cleaned.length > 18 ? cleaned.slice(0, 18) + '…' : cleaned
}

/**
 * Builds a topic-grouped rundown with intro, transitions, outro, source table and honest host status.
 * @param title - Program title.
 * @param cues - Selected cues in intended edit order.
 * @param options - Host recording presence, grouping gap, licenses and manual text overrides.
 * @returns Rundown blocks, running order with air clock, source table and disclaimer.
 */
export function buildRadioRundown(title: string, cues: RadioCue[], options: RadioRundownOptions = {}): RadioRundown {
  const gap = options.topicGapSec ?? 20
  const hostStatus: RadioHostStatus = options.hostStatus ?? (options.hostRecording ? 'present' : 'missing_host_recording')
  const hostNotice = hostStatus === 'present' ? '' : RADIO_HOST_MISSING_NOTICE
  const grouped: RadioCue[][] = []
  for (const cue of cues) {
    const last = grouped.at(-1)
    const previous = last?.at(-1)
    if (!last || !previous || cue.source !== previous.source || cue.start - previous.end > gap) grouped.push([cue])
    else last.push(cue)
  }
  const blocks: RadioRundownBlock[] = []
  const runningOrder: RadioRundownItem[] = []
  let clock = 0
  for (const [blockIndex, members] of grouped.entries()) {
    const first = members[0]
    if (!first) continue
    const source = first.source || '现场'
    const topic = topicOf(members)
    const previousBlock = blocks.at(-1)
    const generated = previousBlock && previousBlock.source === first.source
      ? `主持人：接下来继续听来自${source}的访谈。`
      : blockIndex === 0
        ? `主持人：下面请听来自${source}的访谈，话题是“${topic}”。`
        : `主持人：接下来请听来自${source}的访谈，话题是“${topic}”。`
    const transition = options.transitions?.[String(blockIndex)] ?? generated
    const start = Math.min(...members.map(cue => cue.start))
    const end = Math.max(...members.map(cue => cue.end))
    const durationSec = members.reduce((sum, cue) => sum + (cue.end - cue.start), 0)
    blocks.push({
      id: 'block:' + String(blockIndex) + ':' + members.map(cue => cue.id).join('|'),
      index: blockIndex, topic, source, cueIds: members.map(cue => cue.id),
      start, end, durationSec: round3(durationSec), transition,
    })
    for (const cue of members) {
      const airStart = clock
      const length = cue.end - cue.start
      clock += length
      runningOrder.push({
        index: runningOrder.length, cueId: cue.id, blockIndex, source: cue.source,
        speaker: cue.speaker.trim() || '未核实', text: cue.text,
        start: cue.start, end: cue.end, durationSec: round3(length),
        airStart: round3(airStart), airEnd: round3(clock),
      })
    }
  }
  const topics = [...new Set(blocks.map(block => block.topic))].slice(0, 3).join('、')
  const intro = options.intro ?? (cues.length
    ? `主持人：各位听众好，欢迎收听《${title}》。本期节目收录 ${String(cues.length)} 段访谈，围绕${topics}展开。`
    : `《${title}》暂无可播出的选入片段。`)
  const missingTail = hostStatus === 'missing_host_recording' ? '主持录音缺失，以上串词仅随采访分件交付。' : ''
  const outro = options.outro ?? (cues.length
    ? `主持人：以上就是本期节目的访谈内容，感谢收听。${missingTail}`
    : `暂无选入片段，节目单尚未生成。${missingTail}`)
  const sourceMap = new Map<string, { cues: RadioCue[]; duration: number }>()
  for (const cue of cues) {
    const entry = sourceMap.get(cue.source) ?? { cues: [], duration: 0 }
    entry.cues.push(cue)
    entry.duration += cue.end - cue.start
    sourceMap.set(cue.source, entry)
  }
  const sourceTable: RadioSourceRow[] = []
  for (const [source, entry] of sourceMap) {
    const speakers = [...new Set(entry.cues.map(cue => cue.speaker.trim()).filter(Boolean))]
    sourceTable.push({
      source,
      cueCount: entry.cues.length,
      speakers: speakers.length ? speakers : ['未核实'],
      durationSec: round3(entry.duration),
      license: options.sourceLicenses?.[source] ?? '未标注',
    })
  }
  const totalDurationSec = round3(cues.reduce((sum, cue) => sum + (cue.end - cue.start), 0))
  return {
    title, hostStatus, hostNotice, intro, outro, blocks, runningOrder,
    totalDurationSec, durationSec: totalDurationSec, sourceTable,
    disclaimer: RADIO_DISCLAIMER,
  }
}

function applyTrackPatch(track: RadioTrack, patch: RadioTrackPatch): RadioTrack {
  const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))
  return {
    ...track,
    ...(patch.gainDb === undefined ? {} : { gainDb: clamp(patch.gainDb, -60, 24) }),
    ...(patch.fadeInSec === undefined ? {} : { fadeInSec: clamp(patch.fadeInSec, 0, 30) }),
    ...(patch.fadeOutSec === undefined ? {} : { fadeOutSec: clamp(patch.fadeOutSec, 0, 30) }),
    ...(patch.muted === undefined ? {} : { muted: patch.muted }),
    ...(patch.locked === undefined ? {} : { locked: patch.locked }),
  }
}

/**
 * Applies one track patch and skips locked tracks during batch or auto-balance updates; a single explicit unlock is allowed.
 * @param tracks - Current four-track array.
 * @param target - One track id, an id list or `'all'` for batch updates.
 * @param patch - Volume, fade, mute or lock fields.
 * @returns New track array leaving locked tracks unchanged except explicit single-track unlock.
 */
export function applyScopedTrackUpdate(
  tracks: RadioTrack[],
  target: RadioTrackId | RadioTrackId[] | 'all',
  patch: RadioTrackPatch,
): RadioTrack[] {
  const batch = target === 'all' || Array.isArray(target)
  const ids = new Set<RadioTrackId>(target === 'all' ? tracks.map(track => track.id) : Array.isArray(target) ? target : [target])
  return tracks.map((track) => {
    if (!ids.has(track.id)) return track
    if (track.locked) {
      if (!batch && patch.locked === false) return { ...track, locked: false }
      return track
    }
    return applyTrackPatch(track, patch)
  })
}

/**
 * Creates the default four mixer tracks with availability flags.
 * @param options - Whether host, ambience or programmatic music inputs exist.
 * @returns Four tracks in interview, host, ambience, music order.
 */
export function defaultRadioTracks(options: { hasHost?: boolean; hasAmbience?: boolean; hasMusic?: boolean } = {}): RadioTrack[] {
  const hasHost = options.hasHost ?? false
  const hasAmbience = options.hasAmbience ?? false
  const hasMusic = options.hasMusic ?? true
  return [
    { id: 'interview', name: '采访', gainDb: 0, fadeInSec: 0.2, fadeOutSec: 0.4, muted: false, locked: false, available: true },
    { id: 'host', name: '主持', gainDb: 0, fadeInSec: 0.2, fadeOutSec: 0.4, muted: false, locked: false, available: hasHost },
    { id: 'ambience', name: '现场环境', gainDb: -18, fadeInSec: 0.8, fadeOutSec: 1.2, muted: !hasAmbience, locked: false, available: hasAmbience },
    { id: 'music', name: '音乐铺底', gainDb: -20, fadeInSec: 1, fadeOutSec: 1.5, muted: !hasMusic, locked: false, available: hasMusic },
  ]
}

function formatNumberField(value: number | null | undefined, digits: number): string {
  return value === null || value === undefined || !Number.isFinite(value) ? '未测得' : value.toFixed(digits)
}

function formatQcSection(qc: RadioQcSummary | null | undefined): string {
  if (!qc) return `实测质检摘要\n尚未运行实测质检，导出后将根据实际成品文件测量。\n免责声明：${RADIO_DISCLAIMER}`
  const metrics = qc.metrics
  const warnings = qc.warnings && qc.warnings.length ? qc.warnings.join('；') : '无'
  const bits = metrics.bitsPerSample ? `${String(metrics.bitsPerSample)} bit` : '—'
  const codec = metrics.codec ?? '未测得'
  const bitRate = metrics.bitRate !== undefined && Number.isFinite(metrics.bitRate)
    ? `${String(Math.round(metrics.bitRate / 1000))} kbps` : '未测得'
  const pumping = metrics.pumpingDetected
    ? `可能抽吸（${String(metrics.pumpingEvents ?? 0)} 处）` : '未检出'
  const failed = (qc.checks ?? []).filter(check => !check.ok).map(check => `${check.label}：${check.message}`)
  const lines = [
    '实测质检摘要',
    `判定：${qc.passed ? '质检通过' : '质检未通过'}`,
    `集成响度：${formatNumberField(metrics.integratedLufs, 1)} LUFS（参考 -14 ± 1.0 LU）`,
    `真实峰值：${formatNumberField(metrics.truePeakDbtp, 1)} dBTP（参考 ≤ -1.0 dBTP）`,
    `采样率：${metrics.sampleRate !== undefined ? `${String(metrics.sampleRate)} Hz` : '未测得'}`,
    `位深/编码：${bits} · ${codec}`,
    `比特率：${bitRate}`,
    `1–4 kHz 清晰度：${formatNumberField(metrics.vocalClarityDb, 1)} dB`,
    `抽吸检测：${pumping}`,
    `告警：${warnings}`,
  ]
  if (failed.length) lines.push(`未通过项：${failed.join('；')}`)
  if (metrics.silent) lines.push('静音提示：成品接近静音，无法作为有效播出参考。')
  lines.push(`免责声明：${RADIO_DISCLAIMER}`)
  return lines.join('\n')
}

/**
 * Formats transcript, running order, source authorization table and measured QC into a downloadable package.
 * @param rundown - Built rundown including host notice and disclaimer.
 * @param qc - Latest measured QC result, or null when export QC has not run.
 * @param sources - Source authorization entries; missing entries are marked unverified.
 * @returns Individual sections and one combined UTF-8 text package.
 */
export function formatRadioPackage(
  rundown: RadioRundown,
  qc: RadioQcSummary | null | undefined,
  sources: RadioSourceEntry[] = [],
): RadioPackage {
  const transcriptLines: string[] = [`《${rundown.title}》文字稿`]
  if (rundown.hostNotice) transcriptLines.push(rundown.hostNotice)
  transcriptLines.push('', `导语：${rundown.intro}`)
  for (const block of rundown.blocks) {
    transcriptLines.push('', `串词：${block.transition}`)
    for (const item of rundown.runningOrder.filter(row => row.blockIndex === block.index)) {
      transcriptLines.push(`${item.speaker || '未核实'}：${item.text}（${item.source} ${formatRadioClock(item.start)}–${formatRadioClock(item.end)}）`)
    }
  }
  transcriptLines.push('', `结束语：${rundown.outro}`, '', rundown.disclaimer)
  const transcript = transcriptLines.join('\n')

  const orderLines = [`《${rundown.title}》节目单`, `总时长：${formatRadioClock(rundown.totalDurationSec)}`]
  for (const item of rundown.runningOrder) {
    orderLines.push(`${String(item.index + 1).padStart(2, '0')}  ${formatRadioClock(item.airStart)}–${formatRadioClock(item.airEnd)}  ${item.speaker || '未核实'}  ${item.source}  ${item.text}`)
  }
  orderLines.push('', rundown.disclaimer)
  const runningOrder = orderLines.join('\n')

  const entryMap = new Map(sources.map(entry => [entry.source, entry]))
  const tableLines = ['来源授权表', '来源 | 授权状态 | 授权说明 | 句数 | 时长 | 说话人']
  for (const row of rundown.sourceTable) {
    const entry = entryMap.get(row.source)
    const status = entry?.authorized === true ? '已授权' : entry?.authorized === false ? '未授权' : '待核实'
    const license = entry?.license ?? row.license
    const note = entry?.note ? `（${entry.note}）` : ''
    tableLines.push(`${row.source} | ${status} | ${license}${note} | ${String(row.cueCount)} | ${row.durationSec.toFixed(1)} s | ${row.speakers.join('、')}`)
  }
  if (!rundown.sourceTable.length) tableLines.push('（暂无来源）')
  tableLines.push('', rundown.disclaimer)
  const sourceTable = tableLines.join('\n')

  const qcText = formatQcSection(qc)
  const text = [transcript, runningOrder, sourceTable, qcText].join('\n\n---\n\n')
  return { transcript, runningOrder, sourceTable, qc: qcText, text }
}

/**
 * Formats seconds as `mm:ss` or `hh:mm:ss` for program clocks.
 * @param seconds - Non-negative duration in seconds.
 * @returns Zero-padded clock string.
 */
export function formatRadioClock(seconds: number): string {
  const total = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0))
  const pad = (value: number) => String(value).padStart(2, '0')
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const remaining = total % 60
  return (hours > 0 ? pad(hours) + ':' : '') + pad(minutes) + ':' + pad(remaining)
}
