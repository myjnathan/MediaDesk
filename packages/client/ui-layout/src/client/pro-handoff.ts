/** Pure professional handoff timelines, exchange text, non-destructive merge, photo state machine and code-video precheck. */

/** File format marker for exported `.alca-edit.json` working copies. */
export const PRO_COPY_FORMAT = 'alca-edit.json'
/** Working copy schema version. */
export const PRO_COPY_VERSION = 1

/** Verified open-source ecosystem review registry; blocked entries must never be copied into Alca. */
export type ProLicenseStatus = 'allowed_adapter' | 'blocked_commercial' | 'opt_in_user_credentials_only'

/** One reviewed external ecosystem entry. */
export type ProLicenseEntry = {
  readonly id: string
  readonly name: string
  readonly license: string
  readonly status: ProLicenseStatus
  readonly note: string
}

/** Read-only license registry mirroring the desktop probe registry. */
export const PRO_LICENSE_REGISTRY: readonly ProLicenseEntry[] = Object.freeze([
  Object.freeze({
    id: 'hyperframes', name: 'heygen-com/hyperframes', license: 'Apache-2.0', status: 'allowed_adapter',
    note: '可选第三方素材/模型许可另算',
  }),
  Object.freeze({
    id: 'mcp-for-blender', name: 'ahujasid/mcp-for-blender', license: 'MIT', status: 'allowed_adapter',
    note: '原名 blender-mcp',
  }),
  Object.freeze({
    id: 'cinema-skill', name: 'cinema-skill / cinematic-skills', license: 'MIT', status: 'allowed_adapter',
    note: '引入前需核对目标仓与具体 commit',
  }),
  Object.freeze({
    id: 'reelcue', name: 'bmz404/ReelCue', license: 'MIT', status: 'allowed_adapter',
    note: '核心代码与文档 MIT；样本与 ReelCue Studio 商业条款另算',
  }),
  Object.freeze({
    id: 'onetake', name: 'feitangyuan/onetake (Cash-OneTake)', license: 'PolyForm-Noncommercial-1.0.0',
    status: 'blocked_commercial',
    note: '仅限非商用；严禁拷贝或并入商业 Alca 代码，仅作流程概念参考',
  }),
  Object.freeze({
    id: 'muse-video', name: 'Muse Video 2.0 (云端数字人)', license: 'Commercial SaaS',
    status: 'opt_in_user_credentials_only',
    note: '默认未配置；不强绑定付费云端',
  }),
])

/** Output aspect ratio supported by timeline and code-video renders. */
export type ProAspect = '16:9' | '9:16'

/** One clip in a non-destructive working copy. */
export type ProClip = {
  id: string
  source: string
  start: number
  end: number
  subtitle: string
  removed: boolean
}

/** Versioned `.alca-edit.json` working copy. */
export type ProTimeline = {
  format: typeof PRO_COPY_FORMAT
  version: typeof PRO_COPY_VERSION
  title: string
  aspect: ProAspect
  burnSubtitles: boolean
  clips: ProClip[]
}

/** Fields compared between timeline versions. */
export type ProDiffField = 'start' | 'end' | 'subtitle' | 'order' | 'removed'

/** Comparable scalar field values. */
export type ProDiffValue = string | number | boolean

/** One deterministic field difference. */
export type ProDiff = {
  clipId: string
  field: ProDiffField
  base: ProDiffValue
  next: ProDiffValue
}

/** Conflict value, including clip order arrays. */
export type ProConflictValue = ProDiffValue | string[]

/** Resolution chosen by the author for one conflict. */
export type ProConflictResolution = 'pending' | 'keep_author' | 'adopt_ai' | 'undo'

/** One same-clip same-field conflict with dual candidates preserved. */
export type ProConflict = {
  clipId: string
  field: ProDiffField
  authorValue: ProConflictValue
  aiValue: ProConflictValue
  resolution: ProConflictResolution
}

/** Non-destructive merge result with applied AI edits and pending conflicts. */
export type ProMerge = {
  base: ProTimeline
  author: ProTimeline
  ai: ProTimeline
  timeline: ProTimeline
  conflicts: ProConflict[]
  applied: ProDiff[]
}

/** Pure photo handoff state machine stage. */
export type ProPhotoHandoffStage = 'clean' | 'author_edited' | 'ai_adopted' | 'conflict' | 'author_kept'

/** Working image owner in the photo handoff state machine. */
export type ProPhotoVersion = 'original' | 'author' | 'ai'

/** Photo handoff state protecting author edits from silent AI overwrite. */
export type ProPhotoHandoffState = {
  stage: ProPhotoHandoffStage
  current: ProPhotoVersion
  authorVersion: string | null
  aiCandidate: string | null
  previous: ProPhotoVersion | null
}

/** Events accepted by `reconcilePhotoHandoff`. */
export type ProPhotoHandoffEvent =
  | { type: 'author_edit'; fingerprint: string }
  | { type: 'ai_candidate'; fingerprint: string }
  | { type: 'adopt_ai' }
  | { type: 'keep_author' }
  | { type: 'undo' }

/** Declarative layer used by the deterministic code-video precheck. */
export type ProCodeLayer = {
  id: string
  tag?: string | undefined
  role?: string | undefined
  animations?: { property: string }[] | undefined
  blur?: { fullScreen?: boolean | undefined; dynamic?: boolean | undefined; prerendered?: boolean | undefined } | undefined
}

/** Deterministic code-video precheck result mirroring the desktop engine. */
export type ProCodeLintResult = {
  ok: boolean
  layers: number
  allowedAnimations: ['transform', 'opacity']
  errors: { code: string; message: string }[]
  checks: { id: string; ok: boolean; message: string }[]
}

/** Input accepted by `createProTimeline`. */
export type ProTimelineInput = {
  title?: string | undefined
  aspect?: ProAspect | undefined
  burnSubtitles?: boolean | undefined
  clips: { id?: string | undefined; source: string; start: number; end: number; subtitle?: string | undefined }[]
}

/** Input accepted by `planProContinueEdit` as an extra AI-suggested clip. */
export type ProExtraClip = { id?: string | undefined; source: string; start: number; end: number; subtitle?: string | undefined }

const MAX_COPY_BYTES = 1_000_000
const MAX_CLIPS = 200
const MAX_SUBTITLE = 500
const MAX_LAYERS = 6

function round3(value: number): number {
  return Math.round(value * 1000) / 1000
}

function cloneClip(clip: ProClip): ProClip {
  return { id: clip.id, source: clip.source, start: clip.start, end: clip.end, subtitle: clip.subtitle, removed: clip.removed }
}

function cloneTimeline(timeline: ProTimeline): ProTimeline {
  return {
    format: PRO_COPY_FORMAT, version: PRO_COPY_VERSION, title: timeline.title,
    aspect: timeline.aspect, burnSubtitles: timeline.burnSubtitles,
    clips: timeline.clips.map(cloneClip),
  }
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

function sameIds(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((id, index) => id === b[index])
}

function srtTime(seconds: number): string {
  const totalMs = Math.max(0, Math.round(seconds * 1000))
  const pad = (value: number, length = 2) => String(value).padStart(length, '0')
  const ms = totalMs % 1000
  const totalSeconds = Math.floor(totalMs / 1000)
  return `${pad(Math.floor(totalSeconds / 3600))}:${pad(Math.floor(totalSeconds / 60) % 60)}:${pad(totalSeconds % 60)},${pad(ms, 3)}`
}

function fcpxTime(seconds: number): string {
  return `${Math.round(seconds * 25)}/25s`
}

function xmlEscape(value: string): string {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;').replaceAll("'", '&apos;')
}

/**
 * Creates a versioned working copy from selected cuts without touching originals.
 * @param input - Title, aspect, burn flag and ordered clips.
 * @returns New `.alca-edit.json` timeline.
 */
export function createProTimeline(input: ProTimelineInput): ProTimeline {
  const title = (input.title ?? '').trim() || '未命名续剪'
  const aspectInput: unknown = input.aspect ?? '16:9'
  if (aspectInput !== '16:9' && aspectInput !== '9:16') throw Error('输出比例无效。')
  const aspect: ProAspect = aspectInput
  const burnSubtitles = input.burnSubtitles ?? true
  if (!Array.isArray(input.clips) || input.clips.length === 0 || input.clips.length > MAX_CLIPS) {
    throw Error('请选择 1 至 200 段素材创建工作副本。')
  }
  const clips: ProClip[] = []
  const seen = new Set<string>()
  for (const [index, raw] of input.clips.entries()) {
    const id = (raw.id ?? '').trim() || `clip-${String(index + 1)}`
    if (seen.has(id)) throw Error('片段 ID 重复，请为每一段使用不同 ID。')
    seen.add(id)
    const source = typeof raw.source === 'string' ? raw.source.trim() : ''
    if (!source) throw Error('片段缺少来源文件。')
    if (!isFiniteNumber(raw.start) || !isFiniteNumber(raw.end) || raw.start < 0 || raw.end <= raw.start) {
      throw Error('片段起止时间无效。')
    }
    const subtitle = (raw.subtitle ?? '').replaceAll('\r\n', '\n').replaceAll('\r', '\n').trim()
    if (subtitle.length > MAX_SUBTITLE) throw Error('单段字幕不能超过 500 字。')
    clips.push({ id, source, start: round3(raw.start), end: round3(raw.end), subtitle, removed: false })
  }
  return { format: PRO_COPY_FORMAT, version: PRO_COPY_VERSION, title: title.slice(0, 120), aspect, burnSubtitles, clips }
}

/**
 * Serializes a timeline into deterministic `.alca-edit.json` text.
 * @param timeline - Timeline to export.
 * @returns Pretty-printed JSON copy.
 */
export function serializeProCopy(timeline: ProTimeline): string {
  return JSON.stringify({
    format: PRO_COPY_FORMAT,
    version: PRO_COPY_VERSION,
    title: timeline.title,
    aspect: timeline.aspect,
    burnSubtitles: timeline.burnSubtitles,
    clips: timeline.clips.map(clip => ({
      id: clip.id, source: clip.source, start: clip.start, end: clip.end, subtitle: clip.subtitle, removed: clip.removed,
    })),
  }, null, 2)
}

/**
 * Strictly parses externally edited `.alca-edit.json` text back into a timeline.
 * @param text - Raw JSON file text.
 * @returns Validated timeline.
 */
export function parseProCopy(text: string): ProTimeline {
  if (typeof text !== 'string' || text.length > MAX_COPY_BYTES) throw Error('工作副本为空或过大。')
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    throw Error('无法解析 .alca-edit.json 工作副本。')
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw Error('不是有效的 .alca-edit.json 工作副本。')
  const record = parsed as Record<string, unknown>
  if (record.format !== PRO_COPY_FORMAT || record.version !== PRO_COPY_VERSION) throw Error('不是有效的 .alca-edit.json 工作副本。')
  for (const key of Object.keys(record)) {
    if (!['format', 'version', 'title', 'aspect', 'burnSubtitles', 'clips'].includes(key)) throw Error('工作副本包含未知字段：' + key + '。')
  }
  const title = record.title
  const aspect = record.aspect
  const burnSubtitles = record.burnSubtitles
  const rawClips = record.clips
  if (typeof title !== 'string' || title.length > 120) throw Error('工作副本标题无效。')
  if (aspect !== '16:9' && aspect !== '9:16') throw Error('工作副本输出比例无效。')
  if (typeof burnSubtitles !== 'boolean') throw Error('工作副本字幕开关无效。')
  if (!Array.isArray(rawClips) || rawClips.length === 0 || rawClips.length > MAX_CLIPS) throw Error('工作副本片段数量无效。')
  const clips: ProClip[] = []
  const seen = new Set<string>()
  for (const item of rawClips) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) throw Error('工作副本片段无效。')
    const clip = item as Record<string, unknown>
    for (const key of Object.keys(clip)) {
      if (!['id', 'source', 'start', 'end', 'subtitle', 'removed'].includes(key)) throw Error('工作副本片段包含未知字段：' + key + '。')
    }
    if (typeof clip.id !== 'string' || !clip.id.trim() || clip.id.length > 80) throw Error('工作副本片段 ID 无效。')
    if (seen.has(clip.id)) throw Error('工作副本片段 ID 重复：' + clip.id + '。')
    seen.add(clip.id)
    if (typeof clip.source !== 'string' || !clip.source.trim() || clip.source.length > 512) throw Error('工作副本片段来源无效。')
    if (!isFiniteNumber(clip.start) || !isFiniteNumber(clip.end) || clip.start < 0 || clip.end <= clip.start) {
      throw Error('工作副本片段起止时间无效。')
    }
    if (typeof clip.subtitle !== 'string' || clip.subtitle.length > MAX_SUBTITLE) throw Error('工作副本片段字幕无效。')
    if (typeof clip.removed !== 'boolean') throw Error('工作副本片段移除标记无效。')
    clips.push({
      id: clip.id, source: clip.source, start: round3(clip.start), end: round3(clip.end),
      subtitle: clip.subtitle, removed: clip.removed,
    })
  }
  return { format: PRO_COPY_FORMAT, version: PRO_COPY_VERSION, title, aspect, burnSubtitles, clips }
}

/**
 * Builds sequential SRT text for active clips with captions.
 * @param timeline - Working copy.
 * @returns SRT text; empty when no active clip has a caption.
 */
export function buildSrt(timeline: ProTimeline): string {
  const cues: string[] = []
  let cursor = 0
  for (const clip of timeline.clips) {
    if (clip.removed) continue
    const length = clip.end - clip.start
    const text = clip.subtitle.trim()
    if (text) cues.push(`${cues.length + 1}\n${srtTime(cursor)} --> ${srtTime(cursor + length)}\n${text}`)
    cursor += length
  }
  return cues.join('\n\n')
}

/**
 * Builds a minimal FCPXML 1.11 exchange document for active clips.
 * @param timeline - Working copy.
 * @returns FCPXML text using relative source names; desktop render returns the authoritative path-based FCPXML.
 */
export function buildFcpxml(timeline: ProTimeline): string {
  const active = timeline.clips.filter(clip => !clip.removed)
  const width = timeline.aspect === '16:9' ? 1280 : 720
  const height = timeline.aspect === '16:9' ? 720 : 1280
  const assets = new Map<string, string>()
  const assetLines: string[] = []
  for (const clip of active) {
    if (assets.has(clip.source)) continue
    const ref = 'r' + String(assets.size + 2)
    assets.set(clip.source, ref)
    const hasVideo = !/\.(wav|mp3|m4a|aac|flac)$/i.test(clip.source)
    assetLines.push(`    <asset id="${ref}" name="${xmlEscape(clip.source)}" start="0s" duration="${fcpxTime(clip.end)}" hasVideo="${hasVideo ? '1' : '0'}" hasAudio="1" src="${xmlEscape('file:///' + encodeURIComponent(clip.source))}"/>`)
  }
  const spine: string[] = []
  let cursor = 0
  for (const clip of active) {
    const ref = assets.get(clip.source) ?? 'r2'
    const length = clip.end - clip.start
    spine.push(`            <asset-clip ref="${ref}" offset="${fcpxTime(cursor)}" name="${xmlEscape(clip.source)}" start="${fcpxTime(clip.start)}" duration="${fcpxTime(length)}" tcFormat="NDF"/>`)
    cursor += length
  }
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<!DOCTYPE fcpxml>',
    '<fcpxml version="1.11">',
    '  <resources>',
    `    <format id="r1" name="FFVideoFormat${height}p25" frameDuration="1/25s" width="${width}" height="${height}"/>`,
    ...assetLines,
    '  </resources>',
    '  <library>',
    '    <event name="Alca 专业续剪">',
    `      <project name="${xmlEscape(timeline.title || '专业续剪')}">`,
    `        <sequence format="r1" duration="${fcpxTime(cursor)}" tcStart="0s" tcFormat="NDF" audioLayout="stereo" audioRate="48k">`,
    '          <spine>',
    ...spine,
    '          </spine>',
    '        </sequence>',
    '      </project>',
    '    </event>',
    '  </library>',
    '</fcpxml>',
  ].join('\n')
}

/**
 * Computes deterministic per-clip differences for start, end, subtitle, order and removed.
 * @param base - Earlier timeline.
 * @param next - Later timeline.
 * @returns Ordered list of changed fields.
 */
export function diffProTimeline(base: ProTimeline, next: ProTimeline): ProDiff[] {
  const diffs: ProDiff[] = []
  const baseIndex = new Map(base.clips.map((clip, index) => [clip.id, index]))
  const nextIndex = new Map(next.clips.map((clip, index) => [clip.id, index]))
  const nextById = new Map(next.clips.map(clip => [clip.id, clip]))
  for (const [index, clip] of base.clips.entries()) {
    const candidate = nextById.get(clip.id)
    if (!candidate) {
      diffs.push({ clipId: clip.id, field: 'removed', base: clip.removed, next: true })
      continue
    }
    if (candidate.start !== clip.start) diffs.push({ clipId: clip.id, field: 'start', base: clip.start, next: candidate.start })
    if (candidate.end !== clip.end) diffs.push({ clipId: clip.id, field: 'end', base: clip.end, next: candidate.end })
    if (candidate.subtitle !== clip.subtitle) diffs.push({ clipId: clip.id, field: 'subtitle', base: clip.subtitle, next: candidate.subtitle })
    if (candidate.removed !== clip.removed) diffs.push({ clipId: clip.id, field: 'removed', base: clip.removed, next: candidate.removed })
    const target = nextIndex.get(clip.id)
    if (target !== undefined && target !== index) {
      diffs.push({ clipId: clip.id, field: 'order', base: index, next: target })
    }
  }
  for (const [index, clip] of next.clips.entries()) {
    if (baseIndex.has(clip.id)) continue
    diffs.push({ clipId: clip.id, field: 'order', base: -1, next: index })
  }
  return diffs
}

type FieldMutation = { clipId: string; field: 'start' | 'end' | 'subtitle' | 'removed'; value: ProConflictValue }

function applyFieldMutation(timeline: ProTimeline, mutation: FieldMutation): void {
  const clip = timeline.clips.find(item => item.id === mutation.clipId)
  if (!clip) return
  if (mutation.field === 'subtitle') {
    if (typeof mutation.value !== 'string') throw Error('AI 字幕候选无效。')
    clip.subtitle = mutation.value
    return
  }
  if (mutation.field === 'removed') {
    if (typeof mutation.value !== 'boolean') throw Error('AI 移除候选无效。')
    clip.removed = mutation.value
    return
  }
  if (!isFiniteNumber(mutation.value)) throw Error('AI 时间候选无效。')
  const next = { ...clip, [mutation.field]: round3(mutation.value) }
  if (next.start < 0 || next.end <= next.start) throw Error('采纳后时间范围无效，请保留手改或撤销。')
  clip.start = next.start
  clip.end = next.end
}

function applyOrder(timeline: ProTimeline, order: readonly string[]): void {
  const byId = new Map(timeline.clips.map(clip => [clip.id, clip]))
  const ordered: ProClip[] = []
  const used = new Set<string>()
  for (const id of order) {
    const clip = byId.get(id)
    if (!clip || used.has(id)) continue
    ordered.push(clip)
    used.add(id)
  }
  for (const clip of timeline.clips) {
    if (used.has(clip.id)) continue
    ordered.push(clip)
  }
  timeline.clips = ordered
}

/**
 * Merges an AI continuation into an author-edited copy without silently overwriting same-clip same-field hand edits.
 * Non-conflicting AI edits and newly added clips are applied; conflicting fields keep both candidates pending.
 * Non-conflicting AI edits and newly added clips are applied; conflicting fields keep both candidates pending.
 * @param base - Original working copy before hand edits.
 * @param author - Hand-edited copy.
 * @param ai - AI continuation derived from the base copy.
 * @returns Merged timeline, pending conflicts and applied diffs.
 */
export function reconcileProContinueEdit(base: ProTimeline, author: ProTimeline, ai: ProTimeline): ProMerge {
  const merged = cloneTimeline(author)
  const baseMap = new Map(base.clips.map(clip => [clip.id, clip]))
  const authorMap = new Map(author.clips.map(clip => [clip.id, clip]))
  const aiMap = new Map(ai.clips.map(clip => [clip.id, clip]))
  const conflicts: ProConflict[] = []
  const applied: ProDiff[] = []

  for (const baseClip of base.clips) {
    const aiClip = aiMap.get(baseClip.id)
    const authorClip = authorMap.get(baseClip.id)
    if (!authorClip) continue
    if (!aiClip) {
      if (baseClip.removed) continue
      const authorTouched = authorClip.start !== baseClip.start || authorClip.end !== baseClip.end ||
        authorClip.subtitle !== baseClip.subtitle || authorClip.removed !== baseClip.removed
      if (!authorTouched && !authorClip.removed) {
        applyFieldMutation(merged, { clipId: baseClip.id, field: 'removed', value: true })
        applied.push({ clipId: baseClip.id, field: 'removed', base: false, next: true })
      } else if (!authorClip.removed) {
        conflicts.push({
          clipId: baseClip.id, field: 'removed', authorValue: authorClip.removed, aiValue: true, resolution: 'pending',
        })
      }
      continue
    }
    const considerNumber = (field: 'start' | 'end', baseValue: number, aiValue: number, authorValue: number) => {
      if (aiValue === baseValue) return
      if (authorValue !== baseValue) {
        if (authorValue !== aiValue) conflicts.push({ clipId: baseClip.id, field, authorValue, aiValue, resolution: 'pending' })
        return
      }
      const target = merged.clips.find(clip => clip.id === baseClip.id)
      const nextStart = field === 'start' ? aiValue : (target?.start ?? baseClip.start)
      const nextEnd = field === 'end' ? aiValue : (target?.end ?? baseClip.end)
      if (nextStart < 0 || nextEnd <= nextStart) {
        conflicts.push({ clipId: baseClip.id, field, authorValue, aiValue, resolution: 'pending' })
        return
      }
      applyFieldMutation(merged, { clipId: baseClip.id, field, value: aiValue })
      applied.push({ clipId: baseClip.id, field, base: baseValue, next: aiValue })
    }
    considerNumber('start', baseClip.start, aiClip.start, authorClip.start)
    considerNumber('end', baseClip.end, aiClip.end, authorClip.end)
    if (aiClip.subtitle !== baseClip.subtitle) {
      if (authorClip.subtitle !== baseClip.subtitle) {
        if (authorClip.subtitle !== aiClip.subtitle) {
          conflicts.push({
            clipId: baseClip.id, field: 'subtitle', authorValue: authorClip.subtitle,
            aiValue: aiClip.subtitle, resolution: 'pending',
          })
        }
      } else {
        applyFieldMutation(merged, { clipId: baseClip.id, field: 'subtitle', value: aiClip.subtitle })
        applied.push({ clipId: baseClip.id, field: 'subtitle', base: baseClip.subtitle, next: aiClip.subtitle })
      }
    }
    if (aiClip.removed !== baseClip.removed) {
      if (authorClip.removed !== baseClip.removed) {
        if (authorClip.removed !== aiClip.removed) {
          conflicts.push({
            clipId: baseClip.id, field: 'removed', authorValue: authorClip.removed,
            aiValue: aiClip.removed, resolution: 'pending',
          })
        }
      } else {
        applyFieldMutation(merged, { clipId: baseClip.id, field: 'removed', value: aiClip.removed })
        applied.push({ clipId: baseClip.id, field: 'removed', base: baseClip.removed, next: aiClip.removed })
      }
    }
  }

  for (const aiClip of ai.clips) {
    if (baseMap.has(aiClip.id)) continue
    const existing = authorMap.get(aiClip.id)
    if (existing) {
      for (const field of ['start', 'end', 'subtitle', 'removed'] as const) {
        if (existing[field] === aiClip[field]) continue
        conflicts.push({
          clipId: aiClip.id, field, authorValue: existing[field],
          aiValue: aiClip[field], resolution: 'pending',
        })
      }
      continue
    }
    merged.clips.push(cloneClip(aiClip))
    applied.push({ clipId: aiClip.id, field: 'order', base: -1, next: merged.clips.length - 1 })
  }

  const baseOrder = base.clips.map(clip => clip.id)
  const authorOrder = author.clips.map(clip => clip.id)
  const aiOrder = ai.clips.map(clip => clip.id)
  const aiChangedOrder = !sameIds(aiOrder, baseOrder)
  if (aiChangedOrder) {
    const authorChangedOrder = !sameIds(authorOrder, baseOrder)
    if (authorChangedOrder) {
      if (!sameIds(authorOrder, aiOrder)) {
        conflicts.push({
          clipId: '__order__', field: 'order', authorValue: [...authorOrder], aiValue: [...aiOrder], resolution: 'pending',
        })
      }
    } else {
      applyOrder(merged, aiOrder)
      for (const [index, id] of aiOrder.entries()) {
        const before = baseOrder.indexOf(id)
        if (before >= 0 && before !== index) applied.push({ clipId: id, field: 'order', base: before, next: index })
      }
    }
  }

  return {
    base: cloneTimeline(base), author: cloneTimeline(author), ai: cloneTimeline(ai),
    timeline: merged, conflicts, applied,
  }
}

/**
 * Applies one author decision to a pending conflict and returns a new merge.
 * @param merge - Current merge result.
 * @param clipId - Conflict clip id (or `__order__` for timeline order).
 * @param field - Conflicting field.
 * @param decision - Keep hand edit, adopt AI candidate, or undo AI proposal.
 * @returns New merge with updated resolution and timeline.
 */
export function resolveProConflict(
  merge: ProMerge, clipId: string, field: ProDiffField, decision: 'keep_author' | 'adopt_ai' | 'undo',
): ProMerge {
  const conflict = merge.conflicts.find(item => item.clipId === clipId && item.field === field && item.resolution === 'pending')
  if (!conflict) throw Error('没有待裁决的冲突。')
  const next: ProMerge = {
    base: cloneTimeline(merge.base), author: cloneTimeline(merge.author), ai: cloneTimeline(merge.ai),
    timeline: cloneTimeline(merge.timeline), applied: [...merge.applied],
    conflicts: merge.conflicts.map(item => ({
      ...item,
      ...(Array.isArray(item.authorValue) ? { authorValue: [...item.authorValue] } : {}),
    })),
  }
  const target = next.conflicts.find(item => item.clipId === clipId && item.field === field)
  if (!target) throw Error('没有待裁决的冲突。')
  target.resolution = decision
  if (decision === 'adopt_ai') {
    if (field === 'order') {
      if (!Array.isArray(conflict.aiValue)) throw Error('AI 顺序候选无效。')
      applyOrder(next.timeline, conflict.aiValue)
    } else {
      applyFieldMutation(next.timeline, { clipId, field, value: conflict.aiValue })
    }
  }
  return next
}

/**
 * Plans a deterministic AI continuation from a base copy: shortens clip A, appends a subtitle suffix to clip B and adds one extra clip.
 * @param base - Base copy the AI works from.
 * @param extra - Optional new clip to append.
 * @returns AI candidate timeline.
 */
export function planProContinueEdit(base: ProTimeline, extra?: ProExtraClip): ProTimeline {
  const ai = cloneTimeline(base)
  const active = ai.clips.filter(clip => !clip.removed)
  const first = active[0]
  if (first) {
    const shortenedEnd = round3(first.end - 0.25)
    if (shortenedEnd - first.start >= 0.5) first.end = shortenedEnd
  }
  const second = active[1]
  if (second) {
    const suffix = '（AI 续补）'
    second.subtitle = (second.subtitle.trim() ? second.subtitle.trim() + ' ' : '') + suffix
    if (second.subtitle.length > MAX_SUBTITLE) second.subtitle = second.subtitle.slice(0, MAX_SUBTITLE)
  }
  if (extra) {
    const exists = ai.clips.some(clip => clip.source === extra.source &&
      Math.abs(clip.start - extra.start) < 1e-6 && Math.abs(clip.end - extra.end) < 1e-6)
    if (!exists) {
      let id = (extra.id ?? '').trim() || `ai-${String(ai.clips.length + 1)}`
      while (ai.clips.some(clip => clip.id === id)) id = id + '-ai'
      if (isFiniteNumber(extra.start) && isFiniteNumber(extra.end) && extra.start >= 0 && extra.end > extra.start) {
        const subtitle = (extra.subtitle ?? '').trim().slice(0, MAX_SUBTITLE)
        ai.clips.push({ id, source: extra.source, start: round3(extra.start), end: round3(extra.end), subtitle, removed: false })
      }
    }
  }
  return ai
}

/**
 * Creates the initial photo handoff state before any author edit or AI candidate.
 * @returns Clean state owning the original image.
 */
export function createPhotoHandoffState(): ProPhotoHandoffState {
  return { stage: 'clean', current: 'original', authorVersion: null, aiCandidate: null, previous: null }
}

/**
 * Pure photo retouch state machine: author edits are protected from silent AI overwrite and surface a conflict with dual candidates.
 * @param state - Current photo handoff state.
 * @param event - Author edit, AI candidate, adopt, keep or undo.
 * @returns Next state.
 */
export function reconcilePhotoHandoff(state: ProPhotoHandoffState, event: ProPhotoHandoffEvent): ProPhotoHandoffState {
  if (event.type === 'author_edit') {
    const authorVersion = event.fingerprint.trim()
    if (!authorVersion) throw Error('作者手改图指纹无效。')
    if (state.authorVersion === authorVersion) {
      return { ...state, current: 'author', stage: state.aiCandidate !== null && state.aiCandidate !== authorVersion ? 'conflict' : 'author_edited' }
    }
    const conflict = state.aiCandidate !== null && state.aiCandidate !== authorVersion
    return {
      ...state, authorVersion, current: 'author', stage: conflict ? 'conflict' : 'author_edited',
      previous: state.current === 'author' ? state.previous : state.current,
    }
  }
  if (event.type === 'ai_candidate') {
    const aiCandidate = event.fingerprint.trim()
    if (!aiCandidate) throw Error('AI 候选图指纹无效。')
    if (state.authorVersion !== null && state.authorVersion !== aiCandidate) {
      return { ...state, aiCandidate, current: 'author', stage: 'conflict', previous: 'author' }
    }
    return { ...state, aiCandidate, current: 'ai', stage: 'ai_adopted', previous: state.current }
  }
  if (event.type === 'adopt_ai') {
    if (state.aiCandidate === null) throw Error('没有可采纳的 AI 候选图。')
    return { ...state, current: 'ai', stage: 'ai_adopted', previous: state.current }
  }
  if (event.type === 'keep_author') {
    if (state.authorVersion === null) throw Error('没有可保留的作者手改图。')
    return { ...state, current: 'author', stage: 'author_kept', previous: state.current }
  }
  const current = state.previous ?? (state.authorVersion !== null ? 'author' : 'original')
  if (current === 'ai') return { ...state, current: 'ai', stage: 'ai_adopted', previous: null }
  if (state.authorVersion !== null) {
    const conflict = state.aiCandidate !== null && state.aiCandidate !== state.authorVersion
    return { ...state, current: 'author', previous: null, stage: conflict ? 'conflict' : 'author_edited' }
  }
  return { ...state, current: 'original', previous: null, stage: 'clean', aiCandidate: null }
}

/**
 * Deterministic code-video precheck mirroring the desktop engine: unique ids, transform/opacity animations only,
 * at most 6 layers, and no dynamic full-screen blur without pre-render.
 * @param spec - Layer list to validate.
 * @returns Lint verdict with localized errors and checks.
 */
export function lintCodeVideoSpec(spec: { layers: ProCodeLayer[] }): ProCodeLintResult {
  const list = Array.isArray(spec.layers) ? spec.layers : []
  const errors: { code: string; message: string }[] = []
  const tooMany = list.length > MAX_LAYERS
  if (tooMany) errors.push({ code: 'too_many_layers', message: `代码剪辑最多允许 ${MAX_LAYERS} 层，当前 ${list.length} 层。` })
  const seen = new Set<string>()
  const duplicates: string[] = []
  let hasEmptyId = false
  for (const layer of list) {
    const id = typeof layer.id === 'string' ? layer.id.trim() : ''
    if (!id) { hasEmptyId = true; continue }
    if (seen.has(id)) {
      if (!duplicates.includes(id)) duplicates.push(id)
    } else {
      seen.add(id)
    }
  }
  if (hasEmptyId) errors.push({ code: 'invalid_id', message: '代码剪辑层 ID 不能为空。' })
  for (const id of duplicates) errors.push({ code: 'duplicate_id', message: `代码剪辑存在重复的层或视频 ID：${id}。` })
  const badAnimations: string[] = []
  for (const layer of list) {
    for (const animation of layer.animations ?? []) {
      const property = typeof animation.property === 'string' ? animation.property.trim() : ''
      if (property !== 'transform' && property !== 'opacity') {
        const label = property || '（空）'
        if (!badAnimations.includes(label)) badAnimations.push(label)
      }
    }
  }
  for (const property of badAnimations) {
    errors.push({ code: 'layout_animation', message: `只允许对 transform 或 opacity 做动画，拒绝布局属性动画：${property}。` })
  }
  const dynamicBlur = list.some(layer => layer.blur?.fullScreen === true && layer.blur.dynamic === true && layer.blur.prerendered !== true)
  if (dynamicBlur) errors.push({ code: 'dynamic_fullscreen_blur', message: '拒绝未预渲的动态全屏模糊，请改用预渲染底板或静态模糊。' })
  const checks = [
    { id: 'layers_limit', ok: !tooMany, message: tooMany ? `超过 ${MAX_LAYERS} 层（当前 ${list.length} 层）` : `层数 ${list.length} ≤ ${MAX_LAYERS}` },
    { id: 'unique_ids', ok: duplicates.length === 0 && !hasEmptyId, message: duplicates.length === 0 && !hasEmptyId ? '层与视频 ID 唯一' : `存在重复或空 ID：${[...duplicates, ...(hasEmptyId ? ['（空）'] : [])].join('、')}` },
    { id: 'animation_properties', ok: badAnimations.length === 0, message: badAnimations.length === 0 ? '仅使用 transform/opacity 动画' : '存在不允许的动画属性：' + badAnimations.join('、') },
    { id: 'static_blur', ok: !dynamicBlur, message: dynamicBlur ? '存在未预渲的动态全屏模糊' : '无未预渲动态全屏模糊' },
  ]
  return { ok: errors.length === 0, layers: list.length, allowedAnimations: ['transform', 'opacity'], errors, checks }
}
