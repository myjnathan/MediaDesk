import { describe, expect, it } from 'vitest'
import {
  PRO_COPY_FORMAT, PRO_LICENSE_REGISTRY, buildFcpxml, buildSrt, createPhotoHandoffState, createProTimeline,
  diffProTimeline, lintCodeVideoSpec, parseProCopy, planProContinueEdit, reconcilePhotoHandoff,
  reconcileProContinueEdit, resolveProConflict, serializeProCopy, type ProClip, type ProTimeline,
} from '../src/client/pro-handoff.ts'

type ClipPatch = Partial<Pick<ProClip, 'start' | 'end' | 'subtitle' | 'removed'>>

type RawClip = { id: string; source: string; start: number; end: number; subtitle: string; removed: boolean; foo?: number }
type RawCopy = { format?: unknown; version?: unknown; aspect?: unknown; extra?: unknown; clips: RawClip[] }
const parseRaw = (text: string): RawCopy => JSON.parse(text) as RawCopy

function edit(timeline: ProTimeline, changes: Record<string, ClipPatch>): ProTimeline {
  return {
    ...timeline,
    clips: timeline.clips.map((clip) => {
      const patch = changes[clip.id]
      if (!patch) return { ...clip }
      return {
        ...clip,
        ...(patch.start !== undefined ? { start: patch.start } : {}),
        ...(patch.end !== undefined ? { end: patch.end } : {}),
        ...(patch.subtitle !== undefined ? { subtitle: patch.subtitle } : {}),
        ...(patch.removed !== undefined ? { removed: patch.removed } : {}),
      }
    }),
  }
}

function reorder(timeline: ProTimeline, ids: string[]): ProTimeline {
  return {
    ...timeline,
    clips: ids.map((id) => {
      const clip = timeline.clips.find(item => item.id === id)
      if (!clip) throw Error('missing ' + id)
      return { ...clip }
    }),
  }
}

function makeBase(): ProTimeline {
  return createProTimeline({
    title: '湖畔续剪', aspect: '16:9', burnSubtitles: true,
    clips: [
      { id: 'A', source: 'clipA.mp4', start: 0.5, end: 3, subtitle: '开场' },
      { id: 'B', source: 'clipB.mp4', start: 1, end: 2.5, subtitle: '中段' },
    ],
  })
}

const extraClip = { id: 'C', source: 'clipC.mp4', start: 0, end: 1.2, subtitle: '新片段 C' }

describe('M44 working copy and exchange text', () => {
  it('creates versioned copies, serializes and strictly re-parses external edits', () => {
    const base = createProTimeline({
      title: ' 湖畔续剪 ', aspect: '9:16', burnSubtitles: false,
      clips: [
        { id: 'A', source: 'clipA.mp4', start: 0.5, end: 3, subtitle: '  开场\r\n第二行 ' },
        { source: 'clipB.mp4', start: 1, end: 2.5, subtitle: '' },
      ],
    })
    expect(base.format).toBe(PRO_COPY_FORMAT)
    expect(base.version).toBe(1)
    expect(base.title).toBe('湖畔续剪')
    expect(base.aspect).toBe('9:16')
    expect(base.burnSubtitles).toBe(false)
    expect(base.clips[0]).toEqual({ id: 'A', source: 'clipA.mp4', start: 0.5, end: 3, subtitle: '开场\n第二行', removed: false })
    expect(base.clips[1]!.id).toBe('clip-2')

    const text = serializeProCopy(base)
    expect(parseRaw(text)).toMatchObject({ format: 'alca-edit.json', version: 1, aspect: '9:16' })
    expect(parseRaw(text).clips).toHaveLength(2)
    const parsed = parseProCopy(text)
    expect(parsed).toEqual(base)

    const external = parseRaw(text)
    external.clips[0]!.subtitle = '外部软件修改'
    external.clips[1]!.removed = true
    const reparsed = parseProCopy(JSON.stringify(external))
    expect(reparsed.clips[0]!.subtitle).toBe('外部软件修改')
    expect(reparsed.clips[1]!.removed).toBe(true)

    const defaults = createProTimeline({ clips: [{ source: 'a.wav', start: 0, end: 1 }] })
    expect(defaults.aspect).toBe('16:9')
    expect(defaults.burnSubtitles).toBe(true)
    expect(defaults.title).toBe('未命名续剪')

    expect(() => createProTimeline({ clips: [] })).toThrow(/1 至 200/)
    expect(() => createProTimeline({
      clips: [{ id: 'x', source: 'a', start: 0, end: 1 }, { id: 'x', source: 'b', start: 0, end: 1 }],
    })).toThrow(/重复/)
    expect(() => createProTimeline({ clips: [{ source: 'a', start: 2, end: 1 }] })).toThrow(/时间/)

    expect(() => parseProCopy('{bad')).toThrow(/解析/)
    expect(() => parseProCopy(JSON.stringify({ ...parseRaw(text), format: 'other' }))).toThrow(/有效/)
    expect(() => parseProCopy(JSON.stringify({ ...parseRaw(text), version: 2 }))).toThrow(/有效/)
    expect(() => parseProCopy(JSON.stringify({ ...parseRaw(text), aspect: '4:3' }))).toThrow(/比例/)
    expect(() => parseProCopy(JSON.stringify({ ...parseRaw(text), extra: true }))).toThrow(/未知字段/)
    const duplicate = parseRaw(text)
    duplicate.clips[1]!.id = 'A'
    expect(() => parseProCopy(JSON.stringify(duplicate))).toThrow(/重复/)
    const badRange = parseRaw(text)
    badRange.clips[0]!.end = badRange.clips[0]!.start
    expect(() => parseProCopy(JSON.stringify(badRange))).toThrow(/起止/)
    const unknownClip = parseRaw(text)
    unknownClip.clips[0]!.foo = 1
    expect(() => parseProCopy(JSON.stringify(unknownClip))).toThrow(/未知字段/)
  })

  it('builds SRT and FCPXML exchange text skipping removed clips and escaping XML', () => {
    const timeline = createProTimeline({
      title: '续剪 & <测试>', aspect: '9:16',
      clips: [
        { id: 'A', source: 'clip&A.mp4', start: 0.5, end: 2, subtitle: '第一段：字幕' },
        { id: 'B', source: 'clipB.mp4', start: 0, end: 1, subtitle: '被移除' },
        { id: 'C', source: 'clipC.mp4', start: 1, end: 2.5, subtitle: '第二段\n换行' },
        { id: 'D', source: 'clipD.mp4', start: 0, end: 1, subtitle: '' },
      ],
    })
    const edited = edit(timeline, { B: { removed: true } })
    expect(buildSrt(edited)).toBe('1\n00:00:00,000 --> 00:00:01,500\n第一段：字幕\n\n2\n00:00:01,500 --> 00:00:03,000\n第二段\n换行')
    const xml = buildFcpxml(edited)
    expect(xml).toContain('<fcpxml version="1.11">')
    expect(xml).toContain('FFVideoFormat1280p25')
    expect(xml).toContain('width="720" height="1280"')
    expect(xml).toContain('续剪 &amp; &lt;测试&gt;')
    expect(xml).toContain('clip&amp;A.mp4')
    expect(xml).not.toContain('被移除')
    expect((xml.match(/<asset-clip /g) ?? []).length).toBe(3)
    expect(xml).toContain('offset="0/25s"')
    expect(xml).toContain('offset="38/25s"')
    expect(xml).toContain('</fcpxml>')
  })

  it('lists the verified license registry with the blocked non-commercial entry', () => {
    expect(Object.isFrozen(PRO_LICENSE_REGISTRY)).toBe(true)
    expect(PRO_LICENSE_REGISTRY).toHaveLength(6)
    const byId = new Map(PRO_LICENSE_REGISTRY.map(entry => [entry.id, entry]))
    expect(byId.get('onetake')).toMatchObject({ license: 'PolyForm-Noncommercial-1.0.0', status: 'blocked_commercial' })
    expect(byId.get('onetake')!.note).toContain('严禁')
    expect(byId.get('muse-video')!.status).toBe('opt_in_user_credentials_only')
    expect(byId.get('hyperframes')!.license).toBe('Apache-2.0')
    expect(byId.get('reelcue')!.license).toBe('MIT')
  })
})

describe('M44 diffs and non-destructive continuation merge', () => {
  it('computes per-clip diffs for start, end, subtitle, order and removed', () => {
    const base = createProTimeline({
      clips: [
        { id: 'A', source: 'a.mp4', start: 0, end: 3, subtitle: 'A' },
        { id: 'B', source: 'b.mp4', start: 0, end: 2, subtitle: 'B' },
        { id: 'C', source: 'c.mp4', start: 0, end: 1, subtitle: 'C' },
      ],
    })
    const next = edit(createProTimeline({
      clips: [
        { id: 'B', source: 'b.mp4', start: 0, end: 2, subtitle: 'B 改' },
        { id: 'A', source: 'a.mp4', start: 0.5, end: 3, subtitle: 'A' },
        { id: 'D', source: 'd.mp4', start: 0, end: 1, subtitle: 'D' },
      ],
    }), { B: { removed: true } })
    expect(diffProTimeline(base, base)).toEqual([])
    expect(diffProTimeline(base, next)).toEqual([
      { clipId: 'A', field: 'start', base: 0, next: 0.5 },
      { clipId: 'A', field: 'order', base: 0, next: 1 },
      { clipId: 'B', field: 'subtitle', base: 'B', next: 'B 改' },
      { clipId: 'B', field: 'removed', base: false, next: true },
      { clipId: 'B', field: 'order', base: 1, next: 0 },
      { clipId: 'C', field: 'removed', base: false, next: true },
      { clipId: 'D', field: 'order', base: -1, next: 2 },
    ])
  })

  it('keeps dual candidates on same-clip same-field conflicts and applies non-conflicting AI edits', () => {
    const base = makeBase()
    const author = edit(base, { A: { end: 2.4 }, B: { subtitle: '作者手改 B' } })
    const ai = planProContinueEdit(base, extraClip)
    expect(ai.clips[0]!.end).toBe(2.75)
    expect(ai.clips[1]!.subtitle).toBe('中段 （AI 续补）')
    expect(ai.clips.map(clip => clip.id)).toEqual(['A', 'B', 'C'])

    const merge = reconcileProContinueEdit(base, author, ai)
    expect(merge.conflicts).toEqual([
      { clipId: 'A', field: 'end', authorValue: 2.4, aiValue: 2.75, resolution: 'pending' },
      { clipId: 'B', field: 'subtitle', authorValue: '作者手改 B', aiValue: '中段 （AI 续补）', resolution: 'pending' },
    ])
    expect(merge.timeline.clips.find(clip => clip.id === 'A')!.end).toBe(2.4)
    expect(merge.timeline.clips.find(clip => clip.id === 'B')!.subtitle).toBe('作者手改 B')
    expect(merge.timeline.clips.map(clip => clip.id)).toEqual(['A', 'B', 'C'])
    expect(merge.applied).toEqual([{ clipId: 'C', field: 'order', base: -1, next: 2 }])

    const kept = resolveProConflict(merge, 'A', 'end', 'keep_author')
    expect(kept.conflicts[0]!.resolution).toBe('keep_author')
    expect(kept.timeline.clips[0]!.end).toBe(2.4)
    expect(merge.conflicts[0]!.resolution).toBe('pending')

    const adopted = resolveProConflict(merge, 'A', 'end', 'adopt_ai')
    expect(adopted.conflicts[0]!.resolution).toBe('adopt_ai')
    expect(adopted.timeline.clips[0]!.end).toBe(2.75)
    expect(adopted.conflicts[1]!.resolution).toBe('pending')

    const undone = resolveProConflict(merge, 'B', 'subtitle', 'undo')
    expect(undone.conflicts[1]!.resolution).toBe('undo')
    expect(undone.timeline.clips[1]!.subtitle).toBe('作者手改 B')

    expect(() => resolveProConflict(kept, 'A', 'end', 'adopt_ai')).toThrow(/没有待裁决/)
  })

  it('merges non-conflicting AI edits, includes AI-added clip and keeps author-only subtitle', () => {
    const base = makeBase()
    const author = edit(base, { A: { subtitle: '作者只改 A 字幕' } })
    const ai = planProContinueEdit(base, extraClip)
    const merge = reconcileProContinueEdit(base, author, ai)
    expect(merge.conflicts).toEqual([])
    expect(merge.timeline.clips[0]!.subtitle).toBe('作者只改 A 字幕')
    expect(merge.timeline.clips[0]!.end).toBe(2.75)
    expect(merge.timeline.clips[1]!.subtitle).toBe('中段 （AI 续补）')
    expect(merge.timeline.clips.map(clip => clip.id)).toEqual(['A', 'B', 'C'])
  })

  it('turns cross-field range breakage into a conflict and rejects invalid adoption', () => {
    const base = createProTimeline({ clips: [{ id: 'A', source: 'a.mp4', start: 0, end: 3, subtitle: 'A' }] })
    const author = edit(base, { A: { end: 2 } })
    const ai = edit(base, { A: { start: 2.5 } })
    const merge = reconcileProContinueEdit(base, author, ai)
    expect(merge.conflicts).toEqual([{ clipId: 'A', field: 'start', authorValue: 0, aiValue: 2.5, resolution: 'pending' }])
    expect(merge.timeline.clips[0]).toMatchObject({ start: 0, end: 2 })
    expect(() => resolveProConflict(merge, 'A', 'start', 'adopt_ai')).toThrow(/时间范围无效/)
  })

  it('preserves both order candidates and lets the author adopt AI order', () => {
    const base = createProTimeline({
      clips: [
        { id: 'A', source: 'a.mp4', start: 0, end: 2, subtitle: 'A' },
        { id: 'B', source: 'b.mp4', start: 0, end: 2, subtitle: 'B' },
      ],
    })
    const author = reorder(base, ['B', 'A'])
    const ai = { ...base, clips: [...base.clips.map(clip => ({ ...clip })), { id: 'C', source: 'c.mp4', start: 0, end: 1, subtitle: 'C', removed: false }] }
    const merge = reconcileProContinueEdit(base, author, ai)
    const orderConflict = merge.conflicts.find(conflict => conflict.field === 'order')
    expect(orderConflict).toMatchObject({ clipId: '__order__', authorValue: ['B', 'A'], aiValue: ['A', 'B', 'C'], resolution: 'pending' })
    expect(merge.timeline.clips.map(clip => clip.id)).toEqual(['B', 'A', 'C'])
    const adopted = resolveProConflict(merge, '__order__', 'order', 'adopt_ai')
    expect(adopted.timeline.clips.map(clip => clip.id)).toEqual(['A', 'B', 'C'])
    const kept = resolveProConflict(merge, '__order__', 'order', 'keep_author')
    expect(kept.timeline.clips.map(clip => clip.id)).toEqual(['B', 'A', 'C'])
  })

  it('applies AI removal only to untouched clips and protects edited clips', () => {
    const base = createProTimeline({
      clips: [
        { id: 'A', source: 'a.mp4', start: 0, end: 2, subtitle: 'A' },
        { id: 'B', source: 'b.mp4', start: 0, end: 2, subtitle: 'B' },
        { id: 'C', source: 'c.mp4', start: 0, end: 2, subtitle: 'C' },
      ],
    })
    const author = edit(base, { A: { subtitle: '作者改 A' } })
    const ai = { ...base, clips: base.clips.filter(clip => clip.id === 'B').map(clip => ({ ...clip })) }
    const merge = reconcileProContinueEdit(base, author, ai)
    expect(merge.conflicts).toEqual([{ clipId: 'A', field: 'removed', authorValue: false, aiValue: true, resolution: 'pending' }])
    expect(merge.timeline.clips.find(clip => clip.id === 'A')!.removed).toBe(false)
    expect(merge.timeline.clips.find(clip => clip.id === 'C')!.removed).toBe(true)
    expect(merge.timeline.clips.find(clip => clip.id === 'B')!.removed).toBe(false)
  })
})

describe('M44 photo handoff state machine and code-video precheck', () => {
  it('protects author photo edits with dual candidates and undo', () => {
    let state = createPhotoHandoffState()
    expect(state).toMatchObject({ stage: 'clean', current: 'original', authorVersion: null, aiCandidate: null })
    const cleanAi = reconcilePhotoHandoff(state, { type: 'ai_candidate', fingerprint: 'ai-1' })
    expect(cleanAi).toMatchObject({ stage: 'ai_adopted', current: 'ai', aiCandidate: 'ai-1' })
    const undoneClean = reconcilePhotoHandoff(cleanAi, { type: 'undo' })
    expect(undoneClean).toMatchObject({ stage: 'clean', current: 'original', aiCandidate: null })

    state = reconcilePhotoHandoff(state, { type: 'author_edit', fingerprint: 'author-1' })
    expect(state).toMatchObject({ stage: 'author_edited', current: 'author', authorVersion: 'author-1' })
    state = reconcilePhotoHandoff(state, { type: 'ai_candidate', fingerprint: 'ai-2' })
    expect(state).toMatchObject({ stage: 'conflict', current: 'author', authorVersion: 'author-1', aiCandidate: 'ai-2' })
    expect(reconcilePhotoHandoff(state, { type: 'keep_author' })).toMatchObject({ stage: 'author_kept', current: 'author' })
    const adopted = reconcilePhotoHandoff(state, { type: 'adopt_ai' })
    expect(adopted).toMatchObject({ stage: 'ai_adopted', current: 'ai' })
    expect(reconcilePhotoHandoff(adopted, { type: 'undo' })).toMatchObject({ stage: 'conflict', current: 'author' })

    const identical = reconcilePhotoHandoff(
      reconcilePhotoHandoff(createPhotoHandoffState(), { type: 'author_edit', fingerprint: 'same' }),
      { type: 'ai_candidate', fingerprint: 'same' },
    )
    expect(identical).toMatchObject({ stage: 'ai_adopted', current: 'ai' })
    expect(() => reconcilePhotoHandoff(createPhotoHandoffState(), { type: 'adopt_ai' })).toThrow(/候选图/)
    expect(() => reconcilePhotoHandoff(createPhotoHandoffState(), { type: 'keep_author' })).toThrow(/作者手改/)
  })

  it('mirrors the deterministic code-video precheck rules and messages', () => {
    const valid = lintCodeVideoSpec({
      layers: [
        { id: 'plate', tag: 'video' },
        { id: 'headline', tag: 'text', animations: [{ property: 'transform' }, { property: 'opacity' }] },
        { id: 'hero', tag: 'img', animations: [{ property: 'opacity' }] },
        { id: 'foreground', tag: 'video' },
      ],
    })
    expect(valid).toMatchObject({ ok: true, layers: 4, allowedAnimations: ['transform', 'opacity'], errors: [] })
    expect(valid.checks.every(check => check.ok)).toBe(true)

    const duplicate = lintCodeVideoSpec({ layers: [{ id: 'v', tag: 'video' }, { id: 'v', tag: 'video' }] })
    expect(duplicate.ok).toBe(false)
    expect(duplicate.errors).toContainEqual({ code: 'duplicate_id', message: '代码剪辑存在重复的层或视频 ID：v。' })

    const empty = lintCodeVideoSpec({ layers: [{ id: '  ' }] })
    expect(empty.errors).toContainEqual({ code: 'invalid_id', message: '代码剪辑层 ID 不能为空。' })

    const animated = lintCodeVideoSpec({
      layers: [{ id: 'a', animations: [{ property: 'top' }, { property: 'left' }, { property: 'width' }, { property: 'height' }] }],
    })
    expect(animated.errors.map(error => error.code)).toEqual(['layout_animation', 'layout_animation', 'layout_animation', 'layout_animation'])
    expect(animated.errors[0]!.message).toBe('只允许对 transform 或 opacity 做动画，拒绝布局属性动画：top。')
    expect(animated.checks.find(check => check.id === 'animation_properties')!.ok).toBe(false)

    const many = lintCodeVideoSpec({ layers: Array.from({ length: 7 }, (_, index) => ({ id: 'l' + String(index) })) })
    expect(many.errors).toContainEqual({ code: 'too_many_layers', message: '代码剪辑最多允许 6 层，当前 7 层。' })

    const blur = lintCodeVideoSpec({ layers: [{ id: 'b', blur: { fullScreen: true, dynamic: true } }] })
    expect(blur.errors).toContainEqual({ code: 'dynamic_fullscreen_blur', message: '拒绝未预渲的动态全屏模糊，请改用预渲染底板或静态模糊。' })
    expect(lintCodeVideoSpec({ layers: [{ id: 'b', blur: { fullScreen: true, dynamic: true, prerendered: true } }] }).ok).toBe(true)
    expect(lintCodeVideoSpec({ layers: [{ id: 'b', blur: { fullScreen: true, dynamic: false } }] }).ok).toBe(true)
    expect(lintCodeVideoSpec({ layers: [{ id: 'b', blur: { fullScreen: false, dynamic: true } }] }).ok).toBe(true)
  })
})
