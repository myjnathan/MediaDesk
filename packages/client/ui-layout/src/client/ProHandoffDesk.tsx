import { randomUUID } from '@deepseek-ai/dsh-util-crypto'
import { useEffect, useMemo, useRef, useState } from 'react'
import * as eventBridge from './event-bridge.ts'
import type {
  ProAspect, ProBlenderHeroResult, ProCodeLint, ProCodeLayer, ProEnvironment, ProFrustum, ProLicenseStatus,
  ProVideoProbe,
} from './event-bridge.ts'
import type { Ticket } from './event-reconnect.ts'
import type { Cue } from './event-plan.ts'
import {
  PRO_LICENSE_REGISTRY, buildFcpxml, buildSrt, createProTimeline, diffProTimeline, lintCodeVideoSpec,
  parseProCopy, planProContinueEdit, reconcileProContinueEdit, resolveProConflict, serializeProCopy,
  type ProConflict, type ProDiffField, type ProExtraClip, type ProMerge, type ProTimeline,
} from './pro-handoff.ts'
import css from './ProHandoffDesk.module.css'

/** Minimal source shape ProHandoffDesk needs from EventDesk. */
export type ProDeskSource = { name: string; cues: Cue[] }

/** Linked original file or restored ticket with its playback url. */
export type ProDeskLink = { file: File | Ticket; url: string }

/** Properties supplied by EventDesk for the professional handoff mode. */
export type ProHandoffDeskProps = {
  scope: string
  title: string
  sources: ProDeskSource[]
  links: ReadonlyMap<string, ProDeskLink>
  cuts: Cue[]
  onJump: (source: string, start: number) => void
  onDraft: (channel: '抖音', title: string, body: string, photos: File[], movie?: File) => void | Promise<void>
}

type BlenderEngine = 'cycles_metal' | 'eevee'
type CodePosition = 'center' | 'bottom' | 'top'

type SavedPro = {
  aspect: ProAspect
  burnSubtitles: boolean
  timeline: ProTimeline | null
  baseline: ProTimeline | null
  engine: BlenderEngine
  transparentBg: boolean
  cameraYawDeg: number
  cameraDistance: number
  sequenceFrames: number
  heroForCode: boolean
  codeText: string
  codePosition: CodePosition
  codeLayersText: string
  foregroundKeyColor: string
}

type HeroState = { result: ProBlenderHeroResult; heroUrl: string; blendUrl: string }
type SequenceState = {
  url: string
  frames: number
  fps: number
  renderDevice: string
  blenderVersion: string
  elapsedMs: number
  frustum: ProFrustum
}
type TimelineOutput = { url: string; name: string; bytes: Uint8Array<ArrayBuffer>; srt: string; fcpxml: string; probe: ProVideoProbe }
type CodeOutput = { url: string; name: string; bytes: Uint8Array<ArrayBuffer>; lint: ProCodeLint; probe: ProVideoProbe }
type RunContext = {
  signal: AbortSignal
  request: <T>(invoke: (requestId: string) => Promise<T>) => Promise<T>
}

const CANCELLED = '已取消当前操作。'
const DEFAULT_LAYERS_TEXT = JSON.stringify([
  { id: 'plate', tag: 'video' },
  { id: 'headline', tag: 'text', animations: [{ property: 'transform' }, { property: 'opacity' }] },
  { id: 'hero', tag: 'img', animations: [{ property: 'opacity' }] },
  { id: 'foreground', tag: 'video' },
], null, 2)
const FIELD_LABELS: Record<ProDiffField, string> = { start: '起点', end: '终点', subtitle: '字幕', order: '顺序', removed: '移除' }
const LICENSE_LABELS: Record<ProLicenseStatus, string> = {
  allowed_adapter: '允许适配',
  blocked_commercial: '严禁并入商业代码',
  opt_in_user_credentials_only: '仅限自有凭据（默认未配置）',
}

function cancelledError() {
  return Error(CANCELLED)
}

function storageKey(scope: string) {
  return 'alca.pro.1.' + scope
}

function defaultSaved(): SavedPro {
  return {
    aspect: '16:9', burnSubtitles: true, timeline: null, baseline: null,
    engine: 'cycles_metal', transparentBg: true, cameraYawDeg: 25, cameraDistance: 10, sequenceFrames: 8,
    heroForCode: false, codeText: '', codePosition: 'bottom', codeLayersText: DEFAULT_LAYERS_TEXT,
    foregroundKeyColor: '#00ff00',
  }
}

function restoreTimeline(value: unknown): ProTimeline | null {
  if (typeof value !== 'string') return null
  try {
    return parseProCopy(value)
  } catch {
    return null
  }
}

function restoreNumber(value: unknown, min: number, max: number, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max ? value : fallback
}

function restoreSaved(scope: string): SavedPro {
  const fallback = defaultSaved()
  let raw: string | null = null
  try {
    raw = localStorage.getItem(storageKey(scope))
  } catch {
    return fallback
  }
  if (!raw) return fallback
  let value: unknown
  try {
    value = JSON.parse(raw)
  } catch {
    return fallback
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return fallback
  const saved = value as Record<string, unknown>
  const foregroundKeyColor = typeof saved.foregroundKeyColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(saved.foregroundKeyColor)
    ? saved.foregroundKeyColor : fallback.foregroundKeyColor
  return {
    aspect: saved.aspect === '9:16' ? '9:16' : '16:9',
    burnSubtitles: typeof saved.burnSubtitles === 'boolean' ? saved.burnSubtitles : fallback.burnSubtitles,
    timeline: restoreTimeline(saved.timeline),
    baseline: restoreTimeline(saved.baseline),
    engine: saved.engine === 'eevee' ? 'eevee' : 'cycles_metal',
    transparentBg: typeof saved.transparentBg === 'boolean' ? saved.transparentBg : fallback.transparentBg,
    cameraYawDeg: restoreNumber(saved.cameraYawDeg, -180, 180, fallback.cameraYawDeg),
    cameraDistance: restoreNumber(saved.cameraDistance, 2, 24, fallback.cameraDistance),
    sequenceFrames: Math.round(restoreNumber(saved.sequenceFrames, 4, 24, fallback.sequenceFrames)),
    heroForCode: typeof saved.heroForCode === 'boolean' ? saved.heroForCode : fallback.heroForCode,
    codeText: typeof saved.codeText === 'string' ? saved.codeText.slice(0, 600) : fallback.codeText,
    codePosition: saved.codePosition === 'center' || saved.codePosition === 'top' || saved.codePosition === 'bottom'
      ? saved.codePosition : fallback.codePosition,
    codeLayersText: typeof saved.codeLayersText === 'string' && saved.codeLayersText.length <= 8000
      ? saved.codeLayersText : fallback.codeLayersText,
    foregroundKeyColor,
  }
}

function parseLayers(text: string): { layers: ProCodeLayer[]; error: string } {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    return { layers: [], error: '层清单不是有效 JSON。' }
  }
  if (!Array.isArray(raw)) return { layers: [], error: '层清单必须是 JSON 数组。' }
  const layers: ProCodeLayer[] = []
  for (const item of raw) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return { layers: [], error: '层清单条目无效。' }
    const record = item as Record<string, unknown>
    const layer: ProCodeLayer = { id: typeof record.id === 'string' ? record.id : '' }
    if (typeof record.tag === 'string') layer.tag = record.tag
    if (typeof record.role === 'string') layer.role = record.role
    if (Array.isArray(record.animations)) {
      const animations: { property: string }[] = []
      for (const animation of record.animations) {
        if (!animation || typeof animation !== 'object' || Array.isArray(animation)) continue
        const entry = animation as Record<string, unknown>
        if (typeof entry.property === 'string') animations.push({ property: entry.property })
      }
      layer.animations = animations
    }
    if (record.blur && typeof record.blur === 'object' && !Array.isArray(record.blur)) {
      const blur = record.blur as Record<string, unknown>
      layer.blur = {
        ...(typeof blur.fullScreen === 'boolean' ? { fullScreen: blur.fullScreen } : {}),
        ...(typeof blur.dynamic === 'boolean' ? { dynamic: blur.dynamic } : {}),
        ...(typeof blur.prerendered === 'boolean' ? { prerendered: blur.prerendered } : {}),
      }
    }
    layers.push(layer)
  }
  return { layers, error: '' }
}

function formatValue(value: string | number | boolean | string[]): string {
  if (Array.isArray(value)) return value.length ? value.join(' → ') : '（空）'
  if (typeof value === 'boolean') return value ? '是' : '否'
  if (typeof value === 'number') return String(Math.round(value * 1000) / 1000)
  return value.trim() ? value : '（空）'
}

function saveText(name: string, body: string) {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob([body], { type: 'text/plain;charset=utf-8' }))
  link.download = name
  link.click()
  setTimeout(() => { URL.revokeObjectURL(link.href) }, 1000)
}

function picker({ label, accept, pick }: { label: string; accept: string; pick: (file: File) => void }) {
  return <label className={css.picker}>{label}
    <input type="file" accept={accept} aria-label={label} onChange={(event) => {
      const file = event.target.files?.[0]
      event.target.value = ''
      if (file) pick(file)
    }} />
  </label>
}

/**
 * Renders the local professional handoff workspace for one scope: environment probe and license audit,
 * non-destructive copy continuation with conflict preservation, Blender hero gate and three-layer code video.
 * @param props - Scope, title, linked sources, cuts, playback jump and Douyin draft callbacks.
 * @returns The professional handoff region.
 */
export function ProHandoffDesk(props: ProHandoffDeskProps) {
  return <ProWorkspace key={props.scope} {...props} />
}

function ProWorkspace({ scope, title, sources, links, cuts, onJump, onDraft }: ProHandoffDeskProps) {
  const key = storageKey(scope)
  const [work, setWork] = useState<SavedPro>(() => restoreSaved(scope))
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [unsaved, setUnsaved] = useState(false)
  const [env, setEnv] = useState<ProEnvironment | undefined>(undefined)
  const [merge, setMerge] = useState<ProMerge | undefined>(undefined)
  const [hero, setHero] = useState<HeroState | undefined>(undefined)
  const [heroApproved, setHeroApproved] = useState(false)
  const [sequence, setSequence] = useState<SequenceState | undefined>(undefined)
  const [renderOutput, setRenderOutput] = useState<TimelineOutput | undefined>(undefined)
  const [codeOutput, setCodeOutput] = useState<CodeOutput | undefined>(undefined)
  const [plate, setPlate] = useState<File | undefined>(undefined)
  const [foreground, setForeground] = useState<File | undefined>(undefined)

  const alive = useRef(true)
  const runAbort = useRef<AbortController | undefined>(undefined)
  const runToken = useRef(0)
  const requestControllers = useRef(new Map<string, AbortController>())
  const urls = useRef(new Map<string, string>())
  const ownedUrls = useRef(new Set<string>())

  useEffect(() => {
    try {
      localStorage.setItem(key, JSON.stringify({
        ...work,
        timeline: work.timeline ? serializeProCopy(work.timeline) : null,
        baseline: work.baseline ? serializeProCopy(work.baseline) : null,
      }))
      setUnsaved(false)
    } catch {
      setUnsaved(true)
    }
  }, [key, work])

  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
      runAbort.current?.abort()
      runAbort.current = undefined
      runToken.current += 1
      for (const [id, controller] of requestControllers.current) {
        if (!controller.signal.aborted) {
          controller.abort()
          cancelRemote(id)
        }
      }
      requestControllers.current.clear()
      for (const url of ownedUrls.current) URL.revokeObjectURL(url)
      ownedUrls.current.clear()
      urls.current.clear()
    }
  }, [])

  function cancelRemote(id: string) {
    void Promise.resolve().then(() => eventBridge.cancel(id)).catch(() => undefined)
  }

  function update(changes: Partial<SavedPro>) {
    setWork(previous => ({ ...previous, ...changes }))
  }

  function changeAspect(aspect: ProAspect) {
    setWork(previous => ({
      ...previous, aspect,
      timeline: previous.timeline ? { ...previous.timeline, aspect } : null,
    }))
    clearRenderOutput()
  }

  function assignUrl(slot: string, blob: Blob) {
    const previous = urls.current.get(slot)
    if (previous) {
      urls.current.delete(slot)
      if (ownedUrls.current.delete(previous)) URL.revokeObjectURL(previous)
    }
    const url = URL.createObjectURL(blob)
    ownedUrls.current.add(url)
    urls.current.set(slot, url)
    return url
  }

  function clearUrl(slot: string) {
    const previous = urls.current.get(slot)
    if (!previous) return
    urls.current.delete(slot)
    if (ownedUrls.current.delete(previous)) URL.revokeObjectURL(previous)
  }

  function clearRenderOutput() {
    clearUrl('render')
    setRenderOutput(undefined)
  }

  function runRequest<T>(signal: AbortSignal, invoke: (requestId: string) => Promise<T>): Promise<T> {
    if (signal.aborted) return Promise.reject(cancelledError())
    const id = randomUUID()
    const stop = new AbortController()
    requestControllers.current.set(id, stop)
    const onAbort = () => {
      stop.abort()
      cancelRemote(id)
    }
    signal.addEventListener('abort', onAbort, { once: true })
    const invocation = Promise.resolve().then(() => invoke(id))
    void invocation.then(() => undefined, () => undefined)
    const interrupted = new Promise<never>((_, reject) => {
      stop.signal.addEventListener('abort', () => { reject(cancelledError()) }, { once: true })
    })
    return (async () => {
      try {
        return await Promise.race([invocation, interrupted])
      } catch (cause) {
        if (signal.aborted || stop.signal.aborted) throw cancelledError()
        if (cause instanceof Error) throw cause
        throw Error(String(cause))
      } finally {
        signal.removeEventListener('abort', onAbort)
        requestControllers.current.delete(id)
      }
    })()
  }

  async function run(message: string, action: (context: RunContext) => Promise<void>) {
    const controller = new AbortController()
    runAbort.current = controller
    const token = ++runToken.current
    setBusy(message)
    setError('')
    setNotice('')
    try {
      const aborted = new Promise<never>((_, reject) => {
        controller.signal.addEventListener('abort', () => { reject(cancelledError()) }, { once: true })
      })
      await Promise.race([
        action({
          signal: controller.signal,
          request: <T,>(invoke: (requestId: string) => Promise<T>) => runRequest(controller.signal, invoke),
        }),
        aborted,
      ])
    } catch (cause) {
      if (alive.current && token === runToken.current) {
        const text = String(cause instanceof Error ? cause.message : cause)
        if (controller.signal.aborted || text.includes('已取消当前操作')) setNotice('已取消当前操作，已保留现有编辑。')
        else setError(text)
      }
    } finally {
      if (runAbort.current === controller) runAbort.current = undefined
      if (alive.current && token === runToken.current) setBusy('')
    }
  }

  function cancelRunning() {
    runAbort.current?.abort()
  }

  const diffs = useMemo(
    () => work.baseline && work.timeline ? diffProTimeline(work.baseline, work.timeline) : [],
    [work.baseline, work.timeline],
  )
  const layerParse = useMemo(() => parseLayers(work.codeLayersText), [work.codeLayersText])
  const codeLint = useMemo((): ProCodeLint => {
    if (layerParse.error) {
      return {
        ok: false, layers: 0, allowedAnimations: ['transform', 'opacity'],
        errors: [{ code: 'invalid_layers', message: layerParse.error }], checks: [],
      }
    }
    return lintCodeVideoSpec({ layers: layerParse.layers })
  }, [layerParse])
  const foregroundKeyValid = /^#[0-9a-fA-F]{6}$/.test(work.foregroundKeyColor)
  const timeline = work.timeline
  const activeClipCount = timeline ? timeline.clips.filter(clip => !clip.removed).length : 0

  function probeEnvironment() {
    void run('正在探测本机专业环境…', async ({ request }) => {
      const result = await request(id => eventBridge.proProbe(id))
      if (!alive.current) return
      setEnv(result)
      setNotice('已完成只读探测；探测结果不代表已连接或已安装。')
    })
  }

  function createCopy() {
    if (!cuts.length) {
      setError('请先回到「粗剪与三端」选入至少一段采访。')
      return
    }
    try {
      const next = createProTimeline({
        title, aspect: work.aspect, burnSubtitles: work.burnSubtitles,
        clips: cuts.map((cut, index) => ({
          id: cut.id || 'clip-' + String(index + 1), source: cut.source, start: cut.start, end: cut.end, subtitle: cut.text,
        })),
      })
      setWork(previous => ({ ...previous, baseline: next, timeline: next }))
      setMerge(undefined)
      clearRenderOutput()
      setNotice('已创建工作副本，原件不会被修改。')
    } catch (cause) {
      setError(String(cause instanceof Error ? cause.message : cause))
    }
  }

  function changeTimeline(updater: (current: ProTimeline) => ProTimeline) {
    setWork((previous) => {
      if (!previous.timeline) return previous
      return { ...previous, timeline: updater(previous.timeline) }
    })
    setMerge(undefined)
    clearRenderOutput()
  }

  function setClipField(index: number, field: 'start' | 'end' | 'subtitle' | 'removed', value: number | string | boolean) {
    changeTimeline(current => ({
      ...current,
      clips: current.clips.map((clip, position) => {
        if (position !== index) return clip
        if (field === 'start') {
          const start = typeof value === 'number' ? value : Number.NaN
          if (!Number.isFinite(start) || start < 0 || start >= clip.end) return clip
          return { ...clip, start: Math.round(start * 1000) / 1000 }
        }
        if (field === 'end') {
          const end = typeof value === 'number' ? value : Number.NaN
          if (!Number.isFinite(end) || end <= clip.start) return clip
          return { ...clip, end: Math.round(end * 1000) / 1000 }
        }
        if (field === 'subtitle') return { ...clip, subtitle: String(value).slice(0, 500) }
        return { ...clip, removed: Boolean(value) }
      }),
    }))
  }

  function moveClip(index: number, delta: number) {
    changeTimeline((current) => {
      const target = index + delta
      if (target < 0 || target >= current.clips.length) return current
      const clips = [...current.clips]
      const [item] = clips.splice(index, 1)
      if (!item) return current
      clips.splice(target, 0, item)
      return { ...current, clips }
    })
  }

  function importCopy(file: File) {
    void run('正在读取外部工作副本…', async () => {
      if (file.size > 1_000_000) throw Error('工作副本为空或过大。')
      const text = await file.text()
      if (!alive.current) return
      const imported = parseProCopy(text)
      setWork(previous => ({
        ...previous, timeline: imported,
        baseline: previous.baseline ?? previous.timeline ?? createBaselineOf(imported),
      }))
      setMerge(undefined)
      clearRenderOutput()
      setNotice('已导入外部修改的 .alca-edit.json 工作副本。')
    })
  }

  function createBaselineOf(imported: ProTimeline): ProTimeline {
    return { ...imported, clips: imported.clips.map(clip => ({ ...clip })) }
  }

  function nextExtraClip(current: ProTimeline): ProExtraClip | undefined {
    const used = new Set<string>()
    for (const source of [work.baseline, current]) {
      if (!source) continue
      for (const clip of source.clips) {
        used.add(clip.source + '|' + clip.start.toFixed(3) + '|' + clip.end.toFixed(3))
      }
    }
    for (const source of sources) {
      for (const cue of source.cues) {
        const id = cue.source + '|' + cue.start.toFixed(3) + '|' + cue.end.toFixed(3)
        if (used.has(id)) continue
        return { id: 'ai-' + String(current.clips.length + 1), source: cue.source, start: cue.start, end: cue.end, subtitle: cue.text }
      }
    }
    return undefined
  }

  function continueEdit() {
    if (!work.baseline || !work.timeline) {
      setError('请先创建或导入工作副本。')
      return
    }
    const ai = planProContinueEdit(work.baseline, nextExtraClip(work.timeline))
    const result = reconcileProContinueEdit(work.baseline, work.timeline, ai)
    setMerge(result)
    setWork(previous => ({ ...previous, timeline: result.timeline }))
    clearRenderOutput()
    if (result.conflicts.length) setNotice(`AI 续剪发现 ${String(result.conflicts.length)} 处冲突，已保留手改与 AI 双候选，请逐项裁决。`)
    else setNotice(`AI 续剪已合入 ${String(result.applied.length)} 处改动。`)
  }

  function decide(conflict: ProConflict, decision: 'keep_author' | 'adopt_ai' | 'undo') {
    if (!merge) return
    try {
      const next = resolveProConflict(merge, conflict.clipId, conflict.field, decision)
      setMerge(next)
      setWork(previous => ({ ...previous, timeline: next.timeline }))
      clearRenderOutput()
    } catch (cause) {
      setError(String(cause instanceof Error ? cause.message : cause))
    }
  }

  function renderTimelineOutput() {
    const current = work.timeline
    if (!current) {
      setError('请先创建工作副本。')
      return
    }
    void run('正在导出续剪 MP4…', async ({ request, signal }) => {
      const active = current.clips.filter(clip => !clip.removed)
      if (!active.length) throw Error('没有可导出的片段。')
      const clips = active.map((clip) => {
        const link = links.get(clip.source)
        if (!link) throw Error('请先重新关联原件 ' + clip.source)
        return { file: link.file, start: clip.start, end: clip.end, subtitle: clip.subtitle }
      })
      const result = await request(id => eventBridge.proRenderEdit({
        title, aspect: current.aspect, burnSubtitles: current.burnSubtitles, clips,
      }, id))
      if (signal.aborted || !alive.current) return
      const url = assignUrl('render', new Blob([result.video], { type: 'video/mp4' }))
      setRenderOutput({ url, name: title + '.mp4', bytes: result.video, srt: result.srt, fcpxml: result.fcpxml, probe: result.probe })
    })
  }

  function handOffDouyin() {
    if (!renderOutput) return
    const output = renderOutput
    void run('正在转入抖音草稿…', async () => {
      const movie = new File([output.bytes], output.name, { type: 'video/mp4' })
      await onDraft('抖音', title, title + ' · 专业续剪成片', [], movie)
    })
  }

  function renderHero() {
    void run('正在渲染 Blender 单帧定妆…', async ({ request, signal }) => {
      const result = await request(id => eventBridge.proBlenderHero({
        aspect: work.aspect, engine: work.engine, transparentBg: work.transparentBg,
        cameraYawDeg: work.cameraYawDeg, cameraDistance: work.cameraDistance, title,
      }, id))
      if (signal.aborted || !alive.current) return
      const heroUrl = assignUrl('hero', new Blob([result.heroPng], { type: 'image/png' }))
      const blendUrl = assignUrl('blend', new Blob([result.blendBytes], { type: 'application/octet-stream' }))
      clearUrl('sequence')
      setSequence(undefined)
      setHero({ result, heroUrl, blendUrl })
      setHeroApproved(false)
      setNotice('单帧定妆完成，请检查视锥与预览后决定是否通过门禁。')
    })
  }

  function renderSequence() {
    if (!heroApproved) {
      setError('请先通过单帧定妆门禁。')
      return
    }
    void run('正在渲染 Blender 短序列…', async ({ request, signal }) => {
      const result = await request(id => eventBridge.proBlenderSeq({
        aspect: work.aspect, engine: work.engine, transparentBg: false,
        cameraYawDeg: work.cameraYawDeg, cameraDistance: work.cameraDistance, title,
        heroApproved: true, frames: work.sequenceFrames,
      }, id))
      if (signal.aborted || !alive.current) return
      const url = assignUrl('sequence', new Blob([result.video], { type: 'video/mp4' }))
      setSequence({
        url, frames: result.frames, fps: result.fps, renderDevice: result.renderDevice,
        blenderVersion: result.blenderVersion, elapsedMs: result.elapsedMs, frustum: result.frustum,
      })
      setNotice('Blender 短序列已渲染完成。')
    })
  }

  function renderCodeVideo() {
    if (!plate) {
      setError('请选择底板视频。')
      return
    }
    if (layerParse.error || !codeLint.ok) {
      setError(layerParse.error || codeLint.errors[0]?.message || '代码剪辑预检未通过。')
      return
    }
    if (foreground && !foregroundKeyValid) {
      setError('抠像颜色须为 #RRGGBB。')
      return
    }
    const layers = layerParse.layers
    const heroBytes = work.heroForCode && hero ? hero.result.heroPng : undefined
    const headline = work.codeText.trim() ? { text: work.codeText.trim(), position: work.codePosition } : undefined
    const foregroundFile = foreground
    void run('正在渲染三层代码剪辑…', async ({ request, signal }) => {
      const result = await request(id => eventBridge.proCodeVideo({
        aspect: work.aspect, layers, plate: { file: plate },
        ...(headline ? { headline } : {}),
        ...(heroBytes ? { heroPng: { bytes: heroBytes } } : {}),
        ...(foregroundFile ? { foreground: { file: foregroundFile, keyColor: work.foregroundKeyColor } } : {}),
      }, id))
      if (signal.aborted || !alive.current) return
      const url = assignUrl('code', new Blob([result.video], { type: 'video/mp4' }))
      setCodeOutput({ url, name: '代码剪辑.mp4', bytes: result.video, lint: result.lint, probe: result.probe })
      setNotice('三层代码剪辑已渲染完成。')
    })
  }

  return <section className={css.pro} aria-label="专业续剪制作台">
    <header className={css.bar}>
      <strong>专业续剪制作台</strong>
      {busy && <button type="button" onClick={cancelRunning}>取消</button>}
      {busy && <span role="status">{busy}</span>}
      {notice && <span role="status">{notice}</span>}
      {unsaved && <span role="alert">本机保存失败，请先导出工作副本再离开。</span>}
      {error && <span role="alert">{error}</span>}
    </header>
    <fieldset disabled={!!busy} className={css.stack}>
      <section className={css.card} aria-label="环境探测与许可审计">
        <div className={css.row}>
          <strong>环境探测与开源许可审计</strong>
          <button type="button" onClick={probeEnvironment}>探测本机专业环境</button>
          {env && <small>探测耗时 {env.elapsedMs} ms · 只读探测，不代表已连接</small>}
        </div>
        {env && <>
          {env.handoff.t042Blocked
            ? <div className={css.alertBox} role="status">{env.handoff.t042Message}</div>
            : <small>{env.handoff.t042Message}</small>}
          <div className={css.table}>
            <table aria-label="签名应用探测">
              <thead><tr><th>应用</th><th>状态</th><th>路径</th></tr></thead>
              <tbody>{env.apps.map(app => <tr key={app.name}>
                <td>{app.name}</td>
                <td>{app.installed ? '已安装（签名校验通过）' : '未安装'}</td>
                <td>{app.path ?? '—'}</td>
              </tr>)}</tbody>
            </table>
          </div>
          <div className={css.table}>
            <table aria-label="命令行工具探测">
              <thead><tr><th>工具</th><th>状态</th><th>版本</th></tr></thead>
              <tbody>{env.tools.map(tool => <tr key={tool.name}>
                <td>{tool.name}</td>
                <td>{tool.installed ? '已安装' : '未安装'}</td>
                <td>{tool.version ?? '—'}</td>
              </tr>)}</tbody>
            </table>
          </div>
          <small>
            Blender {env.blender.installed ? (env.blender.version ?? '已安装') : '未安装'} ·
            CYCLES METAL {env.blender.metalAvailable ? '可用' : '不可用'}（{env.blender.metalDevices.join('、') || '无设备'}）·
            {env.blender.eeveeEngine ?? 'EEVEE 未检测'} {env.blender.eeveeAvailable ? '可用' : '不可用'} ·
            中文字体 {env.cjkFont ?? '未找到'}
          </small>
          {env.blender.error && <span role="alert">{env.blender.error}</span>}
        </>}
        <div className={css.table}>
          <table aria-label="开源生态许可审计">
            <thead><tr><th>生态</th><th>许可</th><th>状态</th><th>说明</th></tr></thead>
            <tbody>{PRO_LICENSE_REGISTRY.map(entry => <tr key={entry.id}>
              <td>{entry.name}</td>
              <td>{entry.license}</td>
              <td><span className={css.badge} data-status={entry.status}>{LICENSE_LABELS[entry.status]}</span></td>
              <td>{entry.note}</td>
            </tr>)}</tbody>
          </table>
        </div>
        <small>所有处理仅在本机完成，不强绑定付费云端；被阻断的非商用条目严禁拷贝或并入商业 Alca 代码。</small>
      </section>

      <section className={css.card} aria-label="非破坏副本续剪">
        <div className={css.row}>
          <strong>非破坏工作副本续剪</strong>
          <select aria-label="输出比例" value={work.aspect} onChange={(event) => { changeAspect(event.target.value === '9:16' ? '9:16' : '16:9') }}>
            <option value="16:9">16:9 · 1280×720</option>
            <option value="9:16">9:16 · 720×1280</option>
          </select>
          <label className={css.check}><input type="checkbox" aria-label="烧录字幕"
            checked={work.burnSubtitles} onChange={(event) => { update({ burnSubtitles: event.target.checked }) }} />烧录字幕</label>
          <button type="button" disabled={!cuts.length} onClick={createCopy}>从选段创建工作副本</button>
        </div>
        <small>工作副本保存为独立 .alca-edit.json，配套生成 .srt 与 .fcpxml 交换文本；原件只读不改。</small>
        {!timeline
          ? <small>尚未创建工作副本。请在「粗剪与三端」选段后创建，或导入外部修改的 .alca-edit.json。</small>
          : <>
            <div className={css.row}>
              <strong>{timeline.title} · {timeline.clips.length} 段 · {activeClipCount} 段生效</strong>
              <button type="button" onClick={() => { saveText(timeline.title + '.alca-edit.json', serializeProCopy(timeline)) }}>导出 .alca-edit.json</button>
              <button type="button" onClick={() => { saveText(timeline.title + '.srt', buildSrt(timeline)) }}>下载字幕 SRT</button>
              <button type="button" onClick={() => { saveText(timeline.title + '.fcpxml', buildFcpxml(timeline)) }}>下载交换 FCPXML</button>
            </div>
            {timeline.clips.map((clip, index) => <div className={css.clip} key={clip.id} data-removed={clip.removed}>
              <div className={css.clipRow}>
                <strong>第 {index + 1} 段 · {clip.source}</strong>
                <button type="button" disabled={!links.has(clip.source)} aria-label={'跳播第 ' + String(index + 1) + ' 段'}
                  onClick={() => { onJump(clip.source, clip.start) }}>跳播 {clip.start.toFixed(1)}s</button>
                <button type="button" aria-label={'上移第 ' + String(index + 1) + ' 段'} disabled={index === 0}
                  onClick={() => { moveClip(index, -1) }}>上移</button>
                <button type="button" aria-label={'下移第 ' + String(index + 1) + ' 段'} disabled={index === timeline.clips.length - 1}
                  onClick={() => { moveClip(index, 1) }}>下移</button>
                <button type="button" aria-label={(clip.removed ? '恢复第 ' : '移除第 ') + String(index + 1) + ' 段'}
                  onClick={() => { setClipField(index, 'removed', !clip.removed) }}>{clip.removed ? '恢复' : '移除'}</button>
              </div>
              <div className={css.row}>
                <label className={css.inline}>起点 秒
                  <input type="number" step={0.1} min={0} aria-label={'片段 ' + String(index + 1) + ' 起点'}
                    value={clip.start} onChange={(event) => {
                      if (event.target.value === '') return
                      setClipField(index, 'start', Number(event.target.value))
                    }} />
                </label>
                <label className={css.inline}>终点 秒
                  <input type="number" step={0.1} min={0} aria-label={'片段 ' + String(index + 1) + ' 终点'}
                    value={clip.end} onChange={(event) => {
                      if (event.target.value === '') return
                      setClipField(index, 'end', Number(event.target.value))
                    }} />
                </label>
                <small>时长 {(clip.end - clip.start).toFixed(2)} 秒{clip.removed ? ' · 已移除（不参与导出）' : ''}</small>
              </div>
              <textarea rows={2} aria-label={'片段 ' + String(index + 1) + ' 字幕'} value={clip.subtitle}
                onChange={(event) => { setClipField(index, 'subtitle', event.target.value) }} />
            </div>)}
            <div className={css.row}>
              {picker({ label: '导入已改工作副本', accept: '.json,application/json', pick: importCopy })}
              <button type="button" disabled={!work.baseline} onClick={continueEdit}>AI 续剪并比对</button>
            </div>
            <div className={css.field}>
              <strong>手改差异</strong>
              {diffs.length === 0
                ? <small>暂无手改差异。</small>
                : <ul className={css.diffs}>{diffs.map(diff => <li key={diff.clipId + ':' + diff.field + ':' + String(diff.base) + ':' + String(diff.next)}>
                  {diff.clipId} · {FIELD_LABELS[diff.field]}：{formatValue(diff.base)} → {formatValue(diff.next)}
                </li>)}</ul>}
            </div>
            {merge && <>
              <small>
                {merge.applied.length === 0 ? '没有自动合入的 AI 改动。' : '已合入 AI 改动：' + merge.applied.map(item => item.clipId + '·' + FIELD_LABELS[item.field]).join('、')}
              </small>
              <div className={css.field} aria-label="续剪冲突裁决">
                <strong>冲突裁决（{merge.conflicts.filter(conflict => conflict.resolution === 'pending').length} 处待裁决）</strong>
                {merge.conflicts.length === 0 && <small>无冲突。</small>}
                {merge.conflicts.map(conflict => <div className={css.conflict} key={conflict.clipId + ':' + conflict.field} data-resolution={conflict.resolution}>
                  <div className={css.values}>
                    <strong>冲突 · {conflict.clipId === '__order__' ? '整体顺序' : '片段 ' + conflict.clipId} · {FIELD_LABELS[conflict.field]}</strong>
                    <div>作者手改：{formatValue(conflict.authorValue)}</div>
                    <div>AI 候选：{formatValue(conflict.aiValue)}</div>
                    <small>{conflict.resolution === 'pending' ? '待裁决' : conflict.resolution === 'keep_author' ? '已保留手改' : conflict.resolution === 'adopt_ai' ? '已采纳 AI' : '已撤销'}</small>
                  </div>
                  {conflict.resolution === 'pending' && <div className={css.actions}>
                    <button type="button" aria-label={'保留手改 ' + conflict.clipId + ' ' + conflict.field}
                      onClick={() => { decide(conflict, 'keep_author') }}>保留手改</button>
                    <button type="button" aria-label={'采纳 AI ' + conflict.clipId + ' ' + conflict.field}
                      onClick={() => { decide(conflict, 'adopt_ai') }}>采纳 AI</button>
                    <button type="button" aria-label={'撤销 ' + conflict.clipId + ' ' + conflict.field}
                      onClick={() => { decide(conflict, 'undo') }}>撤销</button>
                  </div>}
                </div>)}
              </div>
            </>}
            <div className={css.row}>
              <button type="button" disabled={!activeClipCount} onClick={renderTimelineOutput}>导出续剪 MP4</button>
              <button type="button" disabled={!renderOutput} onClick={handOffDouyin}>转入抖音草稿</button>
            </div>
            {renderOutput && <div className={css.player}>
              <video controls src={renderOutput.url} aria-label="续剪成片预览" />
              <small>实测 {renderOutput.probe.width}×{renderOutput.probe.height} · {renderOutput.probe.duration.toFixed(2)} 秒 · 音频 {renderOutput.probe.audio ? '保留' : '无'}</small>
              <div className={css.row}>
                <a href={renderOutput.url} download={renderOutput.name}>下载 {renderOutput.name}</a>
                <button type="button" onClick={() => { saveText(title + '-成片.srt', renderOutput.srt) }}>下载成片字幕 SRT</button>
                <button type="button" onClick={() => { saveText(title + '-成片.fcpxml', renderOutput.fcpxml) }}>下载成片交换 FCPXML</button>
              </div>
            </div>}
          </>}
      </section>

      <section className={css.card} aria-label="Blender 单帧定妆门禁">
        <div className={css.row}>
          <strong>Blender 5.3.1 真 3D 单帧定妆门禁</strong>
          <select aria-label="Blender 引擎" value={work.engine}
            onChange={(event) => { update({ engine: event.target.value === 'eevee' ? 'eevee' : 'cycles_metal' }) }}>
            <option value="cycles_metal">CYCLES · METAL GPU</option>
            <option value="eevee">BLENDER_EEVEE</option>
          </select>
          <label className={css.check}><input type="checkbox" aria-label="透明背景 RGBA"
            checked={work.transparentBg} onChange={(event) => { update({ transparentBg: event.target.checked }) }} />透明背景 RGBA</label>
        </div>
        <div className={css.row}>
          <label className={css.inline}>相机角度 度
            <input type="number" step={5} min={-180} max={180} aria-label="相机角度" value={work.cameraYawDeg}
              onChange={(event) => {
                if (event.target.value === '') return
                const value = Number(event.target.value)
                if (Number.isFinite(value)) update({ cameraYawDeg: Math.max(-180, Math.min(180, value)) })
              }} />
          </label>
          <label className={css.inline}>相机距离
            <input type="number" step={0.5} min={2} max={24} aria-label="相机距离" value={work.cameraDistance}
              onChange={(event) => {
                if (event.target.value === '') return
                const value = Number(event.target.value)
                if (Number.isFinite(value)) update({ cameraDistance: Math.max(2, Math.min(24, value)) })
              }} />
          </label>
          <button type="button" onClick={renderHero}>渲染单帧定妆</button>
        </div>
        <small>CYCLES 模式显式锁定 METAL GPU，无 METAL 设备时直接报错，绝不静默退回 CPU；每次定妆保存 .blend 检查点。</small>
        {hero && <>
          <div className={css.player}>
            <img className={css.hero} src={hero.heroUrl} alt="单帧定妆预览" />
            <small>
              {hero.result.renderDevice} · Blender {hero.result.blenderVersion} · {hero.result.elapsedMs} ms ·
              文字模式 {hero.result.textMode === 'geometric_badge' ? '几何铭牌' : hero.result.textMode}
            </small>
            <small>
              视锥投影 X [{hero.result.frustum.minX.toFixed(3)}, {hero.result.frustum.maxX.toFixed(3)}] ·
              Y [{hero.result.frustum.minY.toFixed(3)}, {hero.result.frustum.maxY.toFixed(3)}]
            </small>
            <small>
              Z 最小 {hero.result.frustum.minZ.toFixed(2)} ·
              安全边界 [{String(hero.result.frustum.safeMargin)}, {String(1 - hero.result.frustum.safeMargin)}]
            </small>
            {hero.result.frustum.clipped
              ? <span role="alert">视锥告警：主体超出安全框，请调整相机距离后重渲。</span>
              : <small className={css.pass}>视锥安全：在安全框内（8 顶点包围盒投影）。</small>}
            <div className={css.row}>
              <a href={hero.blendUrl} download={title + '.blend'}>下载 .blend 检查点</a>
              <a href={hero.heroUrl} download={title + '-hero.png'}>下载定妆 PNG</a>
              <label className={css.check}>
                <input type="checkbox" aria-label="通过单帧定妆门禁" checked={heroApproved}
                  disabled={hero.result.frustum.clipped}
                  onChange={(event) => { setHeroApproved(event.target.checked) }} />通过单帧定妆门禁
              </label>
            </div>
            {hero.result.frustum.clipped && <small>主体出框，无法通过门禁。</small>}
          </div>
        </>}
        <div className={css.row}>
          <label className={css.inline}>序列帧数
            <input type="number" step={1} min={4} max={24} aria-label="序列帧数" value={work.sequenceFrames}
              onChange={(event) => {
                if (event.target.value === '') return
                const value = Math.round(Number(event.target.value))
                if (Number.isFinite(value)) update({ sequenceFrames: Math.max(4, Math.min(24, value)) })
              }} />
          </label>
          <button type="button" disabled={!heroApproved || !hero} onClick={renderSequence}>渲染短序列</button>
        </div>
        <small>短序列须先通过单帧定妆门禁；未通过前拒绝启动序列渲染（4–24 帧，12 fps）。</small>
        {sequence && <div className={css.player}>
          <video controls src={sequence.url} aria-label="短序列预览" />
          <small>
            {sequence.frames} 帧 · {sequence.fps} fps · {sequence.renderDevice} ·
            Blender {sequence.blenderVersion} · {sequence.elapsedMs} ms
          </small>
          {sequence.frustum.clipped && <span role="alert">短序列存在出框帧，请调整相机距离。</span>}
          <a href={sequence.url} download={title + '-sequence.mp4'}>下载短序列 MP4</a>
        </div>}
      </section>

      <section className={css.card} aria-label="三层夹心代码剪辑">
        <div className={css.row}>
          <strong>三层夹心代码剪辑</strong>
          {picker({ label: '选择底板视频', accept: 'video/*', pick: (file) => { setPlate(file) } })}
          {plate && <small>底板：{plate.name}</small>}
        </div>
        <label className={css.field}>中文大字
          <textarea rows={2} aria-label="中文大字" value={work.codeText} placeholder="输入居中或底部动态中文大字"
            onChange={(event) => { update({ codeText: event.target.value }) }} />
        </label>
        <div className={css.row}>
          <label className={css.inline}>大字位置
            <select aria-label="大字位置" value={work.codePosition} onChange={(event) => {
              const value = event.target.value === 'center' || event.target.value === 'top' ? event.target.value : 'bottom'
              update({ codePosition: value })
            }}>
              <option value="center">居中</option>
              <option value="bottom">底部</option>
              <option value="top">顶部</option>
            </select>
          </label>
          <label className={css.check}>
            <input type="checkbox" aria-label="叠加定妆 3D PNG" checked={work.heroForCode} disabled={!hero}
              onChange={(event) => { update({ heroForCode: event.target.checked }) }} />叠加定妆 3D PNG
          </label>
        </div>
        <div className={css.row}>
          {picker({ label: '选择绿幕前景', accept: 'video/*', pick: (file) => { setForeground(file) } })}
          {foreground && <>
            <small>前景：{foreground.name}</small>
            <button type="button" onClick={() => { setForeground(undefined) }}>移除绿幕前景</button>
          </>}
          <label className={css.inline}>抠像颜色
            <input type="text" aria-label="抠像颜色" value={work.foregroundKeyColor} maxLength={7}
              onChange={(event) => { update({ foregroundKeyColor: event.target.value }) }} />
          </label>
        </div>
        {foreground && !foregroundKeyValid && <span role="alert">抠像颜色须为 #RRGGBB。</span>}
        <small>绿色或蓝色主导的抠像颜色会自动叠加对应的 despill 去色溢；原声保持零偏移。</small>
        <details className={css.details}>
          <summary>高级：层与动画预检清单</summary>
          <textarea className={css.layersText} rows={8} aria-label="层与动画预检清单" value={work.codeLayersText}
            onChange={(event) => { update({ codeLayersText: event.target.value }) }} />
        </details>
        <div className={css.field} aria-label="代码剪辑预检">
          <strong>确定性预检</strong>
          {layerParse.error
            ? <span role="alert">{layerParse.error}</span>
            : <>
              <span className={codeLint.ok ? css.pass : css.fail}>{codeLint.ok ? '预检通过' : '预检未通过'}</span>
              {codeLint.errors.length > 0 && <ul className={css.checks}>
                {codeLint.errors.map(error => <li key={error.code + error.message}>{error.message}</li>)}
              </ul>}
              {codeLint.ok && <small>{codeLint.checks.map(check => check.message).join(' · ')}</small>}
            </>}
        </div>
        <div className={css.row}>
          <button type="button" disabled={!plate || !codeLint.ok || layerParse.error !== '' || (!!foreground && !foregroundKeyValid)}
            onClick={renderCodeVideo}>渲染三层代码剪辑</button>
        </div>
        {codeOutput && <div className={css.player}>
          <video controls src={codeOutput.url} aria-label="代码剪辑预览" />
          <small>实测 {codeOutput.probe.width}×{codeOutput.probe.height} · {codeOutput.probe.duration.toFixed(2)} 秒 · 音频 {codeOutput.probe.audio ? '保留' : '无'}</small>
          <a href={codeOutput.url} download={codeOutput.name}>下载 {codeOutput.name}</a>
        </div>}
      </section>
    </fieldset>
  </section>
}
