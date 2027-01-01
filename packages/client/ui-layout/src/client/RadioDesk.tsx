import { randomUUID } from '@deepseek-ai/dsh-util-crypto'
import { useEffect, useMemo, useRef, useState } from 'react'
import * as eventBridge from './event-bridge.ts'
import type {
  RadioMixResult,
  RadioMixSpec,
  RadioPreviewSpec,
  RadioQcResult,
  RadioSegmentInput,
  RadioStyleDirection,
  RadioStyleProfile,
  RadioTrackFields,
} from './event-bridge.ts'
import type { Ticket } from './event-reconnect.ts'
import type { Cue } from './event-plan.ts'
import {
  RADIO_DISCLAIMER,
  RADIO_HOST_MISSING_NOTICE,
  applyScopedTrackUpdate,
  auditRadioCuts,
  buildRadioRundown,
  defaultRadioTracks,
  formatRadioClock,
  formatRadioPackage,
  radioStyleLabels,
  type RadioCue,
  type RadioRisk,
  type RadioRundown,
  type RadioTrack,
  type RadioTrackId,
  type RadioTrackPatch,
} from './radio-plan.ts'
import css from './RadioDesk.module.css'

/** Minimal source shape RadioDesk needs from EventDesk. */
export type RadioDeskSource = { name: string; cues: Cue[] }

/** Linked original file or restored ticket with its playback url. */
export type RadioDeskLink = { file: File | Ticket; url: string }

/** Properties supplied by EventDesk for the radio production mode. */
export type RadioDeskProps = {
  scope: string
  title: string
  sources: RadioDeskSource[]
  links: ReadonlyMap<string, RadioDeskLink>
  cuts: Cue[]
  onJump: (source: string, start: number) => void
}

type RadioTextEdits = {
  intro?: string | undefined
  outro?: string | undefined
  transitions?: Record<string, string> | undefined
}

type SavedRadio = {
  edits: RadioTextEdits
  tracks: RadioTrack[]
  abMode: 'A' | 'B'
  previewDirection: RadioStyleDirection
  withVoice: boolean
  blind: boolean
}

type MediaFile = { file: File; duration: number }
type PreviewAudio = { direction: RadioStyleDirection; url: string; withVoice: boolean }
type Playback = { url: string; result: RadioMixResult }
type ExportFile = { url: string; name: string; format: 'wav' | 'mp3' }
type ListenTarget = { source: string; url: string; time: number }
type RunContext = {
  signal: AbortSignal
  request: <T>(invoke: (requestId: string) => Promise<T>) => Promise<T>
}

const CANCELLED = '已取消当前操作。'

function cancelledError() {
  return Error(CANCELLED)
}

function storageKey(scope: string) {
  return 'alca.radio.1.' + scope
}

function defaultSaved(): SavedRadio {
  return {
    edits: {}, tracks: defaultRadioTracks(), abMode: 'B',
    previewDirection: 'A', withVoice: false, blind: true,
  }
}

function restoreTracks(value: unknown): RadioTrack[] {
  const base = defaultRadioTracks()
  if (!Array.isArray(value)) return base
  const list: readonly unknown[] = value
  return base.map((track) => {
    const item = list.find(entry => entry !== null && typeof entry === 'object' && 'id' in entry && entry.id === track.id)
    if (!item || typeof item !== 'object') return track
    return {
      ...track,
      ...('gainDb' in item && typeof item.gainDb === 'number' && Number.isFinite(item.gainDb) ? { gainDb: item.gainDb } : {}),
      ...('fadeInSec' in item && typeof item.fadeInSec === 'number' && Number.isFinite(item.fadeInSec) ? { fadeInSec: item.fadeInSec } : {}),
      ...('fadeOutSec' in item && typeof item.fadeOutSec === 'number' && Number.isFinite(item.fadeOutSec) ? { fadeOutSec: item.fadeOutSec } : {}),
      ...('muted' in item && typeof item.muted === 'boolean' ? { muted: item.muted } : {}),
      ...('locked' in item && typeof item.locked === 'boolean' ? { locked: item.locked } : {}),
    }
  })
}

function restoreEdits(value: unknown): RadioTextEdits {
  if (!value || typeof value !== 'object') return {}
  const edits: RadioTextEdits = {}
  if ('intro' in value && typeof value.intro === 'string') edits.intro = value.intro
  if ('outro' in value && typeof value.outro === 'string') edits.outro = value.outro
  if ('transitions' in value && value.transitions && typeof value.transitions === 'object' && !Array.isArray(value.transitions)) {
    const transitions: Record<string, string> = {}
    for (const [key, text] of Object.entries(value.transitions)) {
      if (typeof text === 'string' && key.length <= 16) transitions[key] = text
    }
    edits.transitions = transitions
  }
  return edits
}

function restoreRadio(scope: string): SavedRadio {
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
  if (!value || typeof value !== 'object') return fallback
  const saved: SavedRadio = {
    edits: 'edits' in value ? restoreEdits(value.edits) : {},
    tracks: 'tracks' in value ? restoreTracks(value.tracks) : fallback.tracks,
    abMode: 'abMode' in value && (value.abMode === 'A' || value.abMode === 'B') ? value.abMode : fallback.abMode,
    previewDirection: 'previewDirection' in value && (value.previewDirection === 'A' || value.previewDirection === 'B' || value.previewDirection === 'C')
      ? value.previewDirection : fallback.previewDirection,
    withVoice: 'withVoice' in value && typeof value.withVoice === 'boolean' ? value.withVoice : fallback.withVoice,
    blind: 'blind' in value && typeof value.blind === 'boolean' ? value.blind : fallback.blind,
  }
  return saved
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

function SpectrumImage({ png }: { png: Uint8Array<ArrayBuffer> }) {
  const url = useMemo(() => URL.createObjectURL(new Blob([png], { type: 'image/png' })), [png])
  useEffect(() => () => { URL.revokeObjectURL(url) }, [url])
  return <img className={css.spectrum} src={url} alt="频谱图" />
}

function QcPanel({ qc }: { qc: RadioQcResult }) {
  const metrics = qc.metrics
  const lufs = metrics.integratedLufs === null ? '未测得' : metrics.integratedLufs.toFixed(1)
  const peak = metrics.truePeakDbtp === null ? '未测得' : metrics.truePeakDbtp.toFixed(1)
  const clarity = metrics.vocalClarityDb === null ? '未测得' : metrics.vocalClarityDb.toFixed(1) + ' dB'
  const depth = metrics.bitsPerSample ? String(metrics.bitsPerSample) + ' bit' : '—'
  const bitRate = Math.round(metrics.bitRate / 1000)
  return <section className={css.qc} aria-label="实测质检">
    <div className={css.row}>
      <strong>实测质检</strong>
      <span className={qc.passed ? css.pass : css.fail}>{qc.passed ? '质检通过' : '质检未通过'}</span>
      <small>{metrics.codec}{metrics.format ? ' · ' + metrics.format : ''}</small>
    </div>
    <div className={css.metrics}>
      <div>集成响度 {lufs} LUFS</div>
      <small>目标 -14 ± 1.0 LU</small>
      <div>真实峰值 {peak} dBTP</div>
      <small>上限 ≤ -1.0 dBTP</small>
      <div>采样率 {metrics.sampleRate} Hz</div>
      <small>参考 48000 Hz</small>
      <div>位深 {depth}</div>
      <small>比特率 {bitRate} kbps · 声道 {metrics.channels}</small>
      <div>1–4 kHz 清晰度 {clarity}</div>
      <small>1–4 kHz 相对全频 RMS 差值</small>
      <div>抽吸检测：{metrics.pumpingDetected ? '可能抽吸（' + String(metrics.pumpingEvents) + ' 处）' : '未检出'}</div>
      <small>LRA {metrics.lra === null ? '未测得' : metrics.lra.toFixed(1) + ' LU'} · 时长 {metrics.duration.toFixed(1)} s</small>
    </div>
    {qc.warnings.length > 0 && <div className={css.warnings}>
      <strong>告警</strong>
      {qc.warnings.map((warning, index) => <p key={String(index)}>{warning}</p>)}
    </div>}
    <small>{qc.disclaimer || RADIO_DISCLAIMER}</small>
    <SpectrumImage png={qc.spectrumPng} />
  </section>
}

/**
 * Renders the local radio program workspace for one scope with rundown editing, track locking, blind previews, A/B and measured QC.
 * @param props - Scope, title, linked sources, cuts and context replay callback supplied by EventDesk.
 * @returns The radio production region.
 */
export function RadioDesk(props: RadioDeskProps) {
  return <RadioWorkspace key={props.scope} {...props} />
}

function RadioWorkspace({ scope, title, sources, links, cuts, onJump }: RadioDeskProps) {
  const key = storageKey(scope)
  const [work, setWork] = useState<SavedRadio>(() => restoreRadio(scope))
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [unsaved, setUnsaved] = useState(false)
  const [hostFile, setHostFile] = useState<MediaFile | undefined>(undefined)
  const [ambienceFile, setAmbienceFile] = useState<MediaFile | undefined>(undefined)
  const [musicFile, setMusicFile] = useState<MediaFile | undefined>(undefined)
  const [styleProfile, setStyleProfile] = useState<RadioStyleProfile | undefined>(undefined)
  const [preview, setPreview] = useState<PreviewAudio | undefined>(undefined)
  const [abResults, setAbResults] = useState<Partial<Record<'A' | 'B', Playback>>>({})
  const [exports, setExports] = useState<Partial<Record<'wav' | 'mp3', ExportFile>>>({})
  const [qc, setQc] = useState<RadioQcResult | undefined>(undefined)
  const [listen, setListen] = useState<ListenTarget | undefined>(undefined)

  const alive = useRef(true)
  const runAbort = useRef<AbortController | undefined>(undefined)
  const runToken = useRef(0)
  const requestControllers = useRef(new Map<string, AbortController>())
  const ownedUrls = useRef(new Set<string>())
  const previewUrl = useRef<string | undefined>(undefined)
  const abUrls = useRef<Record<'A' | 'B', string | undefined>>({ A: undefined, B: undefined })
  const exportUrls = useRef<Record<'wav' | 'mp3', string | undefined>>({ wav: undefined, mp3: undefined })
  const listenRef = useRef<HTMLAudioElement | null>(null)

  useEffect(() => {
    try {
      localStorage.setItem(key, JSON.stringify(work))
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
    }
  }, [])

  useEffect(() => {
    const node = listenRef.current
    if (!listen || !node) return
    node.currentTime = listen.time
    void node.play().catch(() => undefined)
  }, [listen])

  function cancelRemote(id: string) {
    void Promise.resolve().then(() => eventBridge.cancel(id)).catch(() => undefined)
  }

  function trackUrl(url: string) {
    ownedUrls.current.add(url)
    return url
  }

  function revokeUrl(url: string | undefined) {
    if (!url) return
    if (ownedUrls.current.delete(url)) URL.revokeObjectURL(url)
  }

  function update(change: Partial<SavedRadio>) {
    setWork(previous => ({ ...previous, ...change }))
  }

  function updateTracks(updater: (tracks: RadioTrack[]) => RadioTrack[]) {
    setWork(previous => ({ ...previous, tracks: updater(previous.tracks) }))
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
        if (controller.signal.aborted || text.includes('已取消当前操作')) setNotice('已取消当前操作，已保留手改参数与节目单。')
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

  const allCues = useMemo<RadioCue[]>(() => sources.flatMap(source => source.cues), [sources])
  const selectedIds = useMemo(() => cuts.map(cut => cut.id), [cuts])
  const hostRecording = Boolean(hostFile)
  const sourceLicenses = useMemo(() => {
    const licenses: Record<string, string> = {}
    for (const source of sources) licenses[source.name] = links.has(source.name) ? '已关联原件' : '未关联原件'
    return licenses
  }, [sources, links])
  const rundown = useMemo<RadioRundown>(() => buildRadioRundown(title, cuts, {
    hostStatus: hostRecording ? 'present' : 'missing_host_recording',
    sourceLicenses,
  }), [title, cuts, hostRecording, sourceLicenses])
  const risks = useMemo(() => auditRadioCuts(allCues, selectedIds), [allCues, selectedIds])
  const sourceTableText = useMemo(() => sources.map(source => ({
    source: source.name,
    license: links.has(source.name) ? '已关联原件' : '未关联原件',
    authorized: links.has(source.name),
  })), [sources, links])
  const packageText = useMemo(
    () => formatRadioPackage(rundown, qc ?? null, sourceTableText).text,
    [rundown, qc, sourceTableText],
  )
  const introValue = work.edits.intro ?? rundown.intro
  const outroValue = work.edits.outro ?? rundown.outro
  const transitionValue = (blockIndex: number, generated: string) =>
    work.edits.transitions?.[String(blockIndex)] ?? generated
  const linkedCuts = cuts.filter(cut => links.has(cut.source))
  const programDuration = cuts.reduce((sum, cut) => sum + cut.end - cut.start, 0)

  function editTransition(blockIndex: number, value: string) {
    const transitions = { ...(work.edits.transitions ?? {}), [String(blockIndex)]: value }
    update({ edits: { ...work.edits, transitions } })
  }

  function replayRisk(risk: RadioRisk) {
    for (const cueId of risk.contextCueIds) {
      const cue = allCues.find(item => item.id === cueId)
      if (!cue) continue
      onJump(cue.source, cue.start)
      const url = links.get(cue.source)?.url
      if (url) setListen({ source: cue.source, url, time: cue.start })
      return
    }
  }

  function addMedia(kind: 'host' | 'ambience' | 'music', file: File) {
    const label = kind === 'host' ? '主持录音' : kind === 'ambience' ? '现场环境' : '音乐铺底'
    void run('正在读取' + label + '…', async ({ request }) => {
      const info = await request(id => eventBridge.inspect(file, id))
      if (!alive.current) return
      if (!info.audio) throw Error('请选择包含音轨的文件。')
      const media: MediaFile = { file, duration: info.duration }
      if (kind === 'host') {
        setHostFile(media)
        updateTracks(tracks => applyScopedTrackUpdate(tracks, 'host', { muted: false }))
      } else if (kind === 'ambience') {
        setAmbienceFile(media)
        updateTracks(tracks => applyScopedTrackUpdate(tracks, 'ambience', { muted: false }))
      } else {
        setMusicFile(media)
        updateTracks(tracks => applyScopedTrackUpdate(tracks, 'music', { muted: false }))
      }
    })
  }

  function autoBalance() {
    const target: Record<RadioTrackId, RadioTrackPatch> = {
      interview: { gainDb: 0, fadeInSec: 0.2, fadeOutSec: 0.4 },
      host: { gainDb: 0, fadeInSec: 0.2, fadeOutSec: 0.4 },
      ambience: { gainDb: -18, fadeInSec: 0.8, fadeOutSec: 1.2 },
      music: { gainDb: -20, fadeInSec: 1, fadeOutSec: 1.5 },
    }
    updateTracks((tracks) => {
      let next = tracks
      for (const track of tracks) next = applyScopedTrackUpdate(next, track.id, target[track.id])
      return next
    })
  }

  function analyzeReference(file: File) {
    void run('正在分析参考风格…', async ({ request }) => {
      const profile = await request(id => eventBridge.radioStyle(file, id))
      if (!alive.current) return
      setStyleProfile(profile)
    })
  }

  function buildPreviewSpec(direction: RadioStyleDirection, withVoice: boolean): RadioPreviewSpec {
    if (!cuts.length) throw Error('请先回到「粗剪与三端」选入至少一段采访。')
    const durationSec = Math.min(20, Math.max(3, Math.round(programDuration * 10) / 10))
    const cutPointsSec = rundown.runningOrder.slice(0, -1).map(item => item.airEnd)
      .filter(point => point > 0.5 && point < durationSec - 0.5).slice(0, 12)
    let voiceClip: RadioSegmentInput | undefined
    if (withVoice) {
      const cut = linkedCuts[0]
      const link = cut ? links.get(cut.source) : undefined
      if (!cut || !link) throw Error('请先关联采访原件后再叠加人声试听。')
      voiceClip = { file: link.file, start: cut.start, end: cut.end }
    }
    return {
      direction, durationSec,
      ...(cutPointsSec.length ? { cutPointsSec } : {}),
      withVoice,
      ...(voiceClip ? { voiceClip } : {}),
    }
  }

  function playPreset(direction: RadioStyleDirection) {
    update({ previewDirection: direction })
    const withVoice = work.withVoice
    void run('正在合成方案 ' + direction + '…', async ({ request }) => {
      const spec = buildPreviewSpec(direction, withVoice)
      const bytes = await request(id => eventBridge.radioPreview(spec, id))
      if (!alive.current) return
      const url = trackUrl(URL.createObjectURL(new Blob([bytes], { type: 'audio/wav' })))
      revokeUrl(previewUrl.current)
      previewUrl.current = url
      setPreview({ direction, url, withVoice: spec.withVoice === true })
    })
  }

  function buildMixSpec(processing: 'raw' | 'broadcast_ref', format: 'wav' | 'mp3'): RadioMixSpec {
    if (!cuts.length) throw Error('请先在「粗剪与三端」选入至少一段采访。')
    const clips = cuts.map((cut) => {
      const link = links.get(cut.source)
      if (!link) throw Error('请先重新关联 ' + cut.source)
      return { file: link.file, start: cut.start, end: cut.end }
    })
    const fields = (track: RadioTrack | undefined): RadioTrackFields => track ? {
      gainDb: track.gainDb, fadeInSec: track.fadeInSec, fadeOutSec: track.fadeOutSec,
      muted: track.muted, locked: track.locked,
    } : {}
    const trackOf = (id: RadioTrackId) => work.tracks.find(track => track.id === id)
    const rangeOf = (media: MediaFile) => Math.min(media.duration, Math.max(0.2, programDuration))
    const hostTrack = trackOf('host')
    const ambienceTrack = trackOf('ambience')
    const musicTrack = trackOf('music')
    const interviewTrack = trackOf('interview')
    const spec: RadioMixSpec = {
      clips, processing, format,
      ...(interviewTrack ? { interviewTrack: fields(interviewTrack) } : {}),
      ...(hostFile && hostTrack && !hostTrack.muted
        ? { host: { file: hostFile.file, start: 0, end: rangeOf(hostFile), ...fields(hostTrack) } } : {}),
      ...(ambienceFile && ambienceTrack && !ambienceTrack.muted
        ? { ambience: { file: ambienceFile.file, start: 0, end: rangeOf(ambienceFile), ...fields(ambienceTrack) } } : {}),
      ...(musicTrack && !musicTrack.muted
        ? { music: musicFile
          ? { file: musicFile.file, start: 0, end: rangeOf(musicFile), ...fields(musicTrack) }
          : { direction: work.previewDirection, ...fields(musicTrack) } }
        : {}),
      ...(styleProfile ? {
        styleProfile: {
          lowRatio: styleProfile.lowRatio, midRatio: styleProfile.midRatio, highRatio: styleProfile.highRatio,
          silenceRatio: styleProfile.silenceRatio, lra: styleProfile.lra,
        },
      } : {}),
    }
    return spec
  }

  function chooseAB(mode: 'A' | 'B') {
    update({ abMode: mode })
    const processing: 'raw' | 'broadcast_ref' = mode === 'A' ? 'raw' : 'broadcast_ref'
    void run(mode === 'A' ? '正在渲染原声…' : '正在渲染广播参考处理…', async ({ request }) => {
      const spec = buildMixSpec(processing, 'wav')
      const result = await request(id => eventBridge.radioMix(spec, id))
      if (!alive.current) return
      const url = trackUrl(URL.createObjectURL(new Blob([result.audio], { type: 'audio/wav' })))
      revokeUrl(abUrls.current[mode])
      abUrls.current[mode] = url
      setAbResults(previous => ({ ...previous, [mode]: { url, result } }))
      setQc(result.qc)
    })
  }

  function restoreRaw() {
    update({ abMode: 'A' })
    if (!abResults.A) {
      chooseAB('A')
      return
    }
    setQc(abResults.A.result.qc)
  }

  function exportFormat(format: 'wav' | 'mp3') {
    const processing: 'raw' | 'broadcast_ref' = work.abMode === 'A' ? 'raw' : 'broadcast_ref'
    const targetName = '广播节目.' + format
    void run('正在导出 ' + format.toUpperCase() + ' 并实测质检…', async ({ request }) => {
      const spec = buildMixSpec(processing, format)
      const result = await request(id => eventBridge.radioMix(spec, id))
      if (!alive.current) return
      const type = format === 'wav' ? 'audio/wav' : 'audio/mpeg'
      const url = trackUrl(URL.createObjectURL(new Blob([result.audio], { type })))
      revokeUrl(exportUrls.current[format])
      exportUrls.current[format] = url
      setExports(previous => ({ ...previous, [format]: { url, name: targetName, format } }))
      setQc(result.qc)
    })
  }

  function downloadPackage() {
    const blob = new Blob([packageText], { type: 'text/plain;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = (title || '广播节目') + '-节目包.txt'
    link.click()
    setTimeout(() => { URL.revokeObjectURL(url) }, 1000)
  }

  const selectedPlayback = abResults[work.abMode]
  const styleSummary = styleProfile ? {
    bands: `低频 ${String(Math.round(styleProfile.lowRatio * 100))}% · 中频 ` +
      `${String(Math.round(styleProfile.midRatio * 100))}% · 高频 ${String(Math.round(styleProfile.highRatio * 100))}%`,
    silence: `静音/空间 ${String(Math.round(styleProfile.silenceRatio * 100))}%`,
    lra: `动态范围 LRA ${styleProfile.lra === null ? '未测得' : styleProfile.lra.toFixed(1)}`,
  } : undefined

  return <section className={css.radio} aria-label="广播节目制作台">
    <header className={css.bar}>
      <strong>广播节目制作台</strong>
      {busy && <button type="button" onClick={cancelRunning}>取消</button>}
      {busy && <span role="status">{busy}</span>}
      {notice && <span role="status">{notice}</span>}
      {unsaved && <span role="alert">本机保存失败，请先下载节目包再离开。</span>}
      {error && <span role="alert">{error}</span>}
    </header>
    <fieldset disabled={!!busy} className={css.stack}>
      <div className={css.hostRow}>
        {!hostRecording
          ? <div className={css.hostAlert} role="status">{RADIO_HOST_MISSING_NOTICE}</div>
          : <small>主持录音已关联：{hostFile?.file.name}</small>}
        {picker({ label: '添加主持录音', accept: 'audio/*', pick: (file) => { addMedia('host', file) } })}
        {hostFile && <button type="button" onClick={() => { setHostFile(undefined) }}>移除主持录音</button>}
      </div>

      <section className={css.card}>
        <div className={css.row}>
          <strong>节目单与文稿</strong>
          <small>{cuts.length} 段 · {formatRadioClock(programDuration)} · 仅在本机制作</small>
        </div>
        <label className={css.field}>导语
          <textarea aria-label="导语" rows={3} value={introValue}
            onChange={(event) => { update({ edits: { ...work.edits, intro: event.target.value } }) }} />
        </label>
        {rundown.blocks.map((block, index) => <label className={css.field} key={block.id}>
          串词 {index + 1} · {block.source}
          <textarea aria-label={'串词 ' + String(index + 1)} rows={2}
            value={transitionValue(block.index, block.transition)}
            onChange={(event) => { editTransition(block.index, event.target.value) }} />
        </label>)}
        <label className={css.field}>结束语
          <textarea aria-label="结束语" rows={2} value={outroValue}
            onChange={(event) => { update({ edits: { ...work.edits, outro: event.target.value } }) }} />
        </label>
        <div className={css.order}>
          <strong>播出顺序</strong>
          {rundown.runningOrder.length === 0 && <small>尚未选入采访片段。</small>}
          {rundown.runningOrder.map(item => <div className={css.orderRow} key={item.cueId}>
            <button type="button" onClick={() => {
              const link = links.get(item.source)
              onJump(item.source, item.start)
              if (link) setListen({ source: item.source, url: link.url, time: item.start })
            }} aria-label={'试听 ' + item.source + ' ' + formatRadioClock(item.start)}>
              {formatRadioClock(item.airStart)}–{formatRadioClock(item.airEnd)}
            </button>
            <small>{item.speaker} · {item.source}</small>
            <span>{item.text}</span>
          </div>)}
        </div>
        <div className={css.sourceTable}>
          <strong>来源授权表</strong>
          <table>
            <thead>
              <tr><th>来源</th><th>授权</th><th>句数</th><th>时长</th><th>说话人</th></tr>
            </thead>
            <tbody>
              {rundown.sourceTable.map(row => <tr key={row.source}>
                <td>{row.source}</td>
                <td>{row.license}</td>
                <td>{row.cueCount}</td>
                <td>{row.durationSec.toFixed(1)} s</td>
                <td>{row.speakers.join('、')}</td>
              </tr>)}
            </tbody>
          </table>
        </div>
      </section>

      <section className={css.card}>
        <strong>风险审计</strong>
        {risks.length === 0
          ? <small>未发现上下文风险。</small>
          : <ul className={css.risks}>{risks.map(risk => <li key={risk.id}>
            <span>{risk.message}</span>
            <button type="button" onClick={() => { replayRisk(risk) }}>回听上下文</button>
          </li>)}</ul>}
      </section>

      {listen && <section className={css.card} aria-label="回听上下文">
        <div className={css.row}>
          <strong>回听上下文</strong>
          <small>{listen.source} {formatRadioClock(listen.time)}</small>
        </div>
        <audio ref={listenRef} controls preload="metadata" src={listen.url} aria-label="回听播放器" />
      </section>}

      <section className={css.card}>
        <div className={css.row}>
          <strong>四轨控制</strong>
          <button type="button" onClick={autoBalance}>自动平衡（保留锁定轨）</button>
        </div>
        <div className={css.tracks}>
          {work.tracks.map((track) => {
            const unavailable = (track.id === 'host' && !hostFile) || (track.id === 'ambience' && !ambienceFile)
            const setTrack = (patch: RadioTrackPatch) => {
              updateTracks(tracks => applyScopedTrackUpdate(tracks, track.id, patch))
            }
            return <div className={css.track} key={track.id} data-locked={track.locked}>
              <div className={css.row}>
                <strong>{track.name}</strong>
                {unavailable && <small>未提供</small>}
                {track.id === 'music' && !musicFile && <small>程序化原创铺底（方案 {work.previewDirection}）</small>}
                {track.locked && <small>已锁定</small>}
              </div>
              <label className={css.inline}>增益 dB
                <input type="number" step={0.5} min={-60} max={24} aria-label={track.name + ' 增益'}
                  disabled={!!busy || track.locked} value={track.gainDb}
                  onChange={(event) => {
                    if (event.target.value === '') return
                    const value = Number(event.target.value)
                    if (Number.isFinite(value)) setTrack({ gainDb: value })
                  }} />
              </label>
              <label className={css.inline}>淡入 秒
                <input type="number" step={0.1} min={0} max={30} aria-label={track.name + ' 淡入'}
                  disabled={!!busy || track.locked} value={track.fadeInSec}
                  onChange={(event) => {
                    if (event.target.value === '') return
                    const value = Number(event.target.value)
                    if (Number.isFinite(value)) setTrack({ fadeInSec: value })
                  }} />
              </label>
              <label className={css.inline}>淡出 秒
                <input type="number" step={0.1} min={0} max={30} aria-label={track.name + ' 淡出'}
                  disabled={!!busy || track.locked} value={track.fadeOutSec}
                  onChange={(event) => {
                    if (event.target.value === '') return
                    const value = Number(event.target.value)
                    if (Number.isFinite(value)) setTrack({ fadeOutSec: value })
                  }} />
              </label>
              <div className={css.row}>
                <label className={css.check}><input type="checkbox" aria-label={track.name + ' 静音'}
                  checked={track.muted} disabled={!!busy || track.locked}
                  onChange={(event) => { setTrack({ muted: event.target.checked }) }} />静音</label>
                <label className={css.check}><input type="checkbox" aria-label={track.name + ' 锁定'}
                  checked={track.locked} disabled={!!busy}
                  onChange={(event) => { setTrack({ locked: event.target.checked }) }} />锁定</label>
              </div>
            </div>
          })}
        </div>
        <div className={css.row}>
          {picker({ label: '添加现场环境', accept: 'audio/*', pick: (file) => { addMedia('ambience', file) } })}
          {ambienceFile && <button type="button" onClick={() => { setAmbienceFile(undefined) }}>移除现场环境</button>}
          {picker({ label: '添加音乐铺底', accept: 'audio/*', pick: (file) => { addMedia('music', file) } })}
          {musicFile && <button type="button" onClick={() => { setMusicFile(undefined) }}>移除音乐铺底</button>}
        </div>
        <small>未提供分轨时仅使用采访与可用的原创铺底；锁定轨道不会被自动平衡或批量调整改动。</small>
      </section>

      <section className={css.card}>
        <strong>参考风格分析</strong>
        <small>可选本地参考音频：只提取频段、空间与动态特征，不照抄旋律或原音频片段。</small>
        <div className={css.row}>
          {picker({ label: '选择参考音频', accept: 'audio/*', pick: analyzeReference })}
        </div>
        {styleProfile && styleSummary && <div className={css.style}>
          <div>{styleSummary.bands}</div>
          <div>{styleSummary.silence}</div>
          <div>{styleSummary.lra}</div>
          <div>建议风格 {styleProfile.suggestedLabel}</div>
          {styleProfile.suggestions.map((item, index) => <small key={String(index)}>{item}</small>)}
        </div>}
      </section>

      <section className={css.card}>
        <strong>盲听预览</strong>
        <small>三套本地原创程序化配乐方向，按切点加入柔和转场提示音。</small>
        <div className={css.row}>
          {(['A', 'B', 'C'] as const).map(direction => <button type="button" key={direction}
            aria-pressed={work.previewDirection === direction} onClick={() => { playPreset(direction) }}>方案 {direction}</button>)}
        </div>
        <div className={css.row}>
          <label className={css.check}><input type="checkbox" aria-label="叠加人声试听"
            checked={work.withVoice} disabled={!!busy}
            onChange={(event) => { update({ withVoice: event.target.checked }) }} />叠加人声试听</label>
          <label className={css.check}><input type="checkbox" aria-label="盲听（隐藏预设风格名）"
            checked={work.blind} disabled={!!busy}
            onChange={(event) => { update({ blind: event.target.checked }) }} />盲听（隐藏预设风格名）</label>
        </div>
        {!work.blind && <small>预设风格：方案 A {radioStyleLabels.A} · 方案 B {radioStyleLabels.B} · 方案 C {radioStyleLabels.C}</small>}
        {preview && <div className={css.player}>
          <small>{preview.withVoice ? '已叠加人声试听' : '仅配乐铺底'}</small>
          <audio controls src={preview.url} aria-label={'方案 ' + preview.direction + ' 试听'} />
        </div>}
      </section>

      <section className={css.card}>
        <strong>试听与导出</strong>
        <div className={css.row}>
          <button type="button" aria-pressed={work.abMode === 'A'} onClick={() => { chooseAB('A') }}>A 原声</button>
          <button type="button" aria-pressed={work.abMode === 'B'} onClick={() => { chooseAB('B') }}>B 广播参考处理</button>
          <button type="button" onClick={restoreRaw}>一键恢复原声</button>
        </div>
        {selectedPlayback && <div className={css.player}>
          <audio controls src={selectedPlayback.url} aria-label="成品试听" />
        </div>}
        <div className={css.row}>
          <button type="button" onClick={() => { exportFormat('wav') }}>导出 24-bit WAV</button>
          <button type="button" onClick={() => { exportFormat('mp3') }}>导出 192k MP3</button>
          <button type="button" onClick={downloadPackage}>下载节目包（文字稿+节目单+来源+实测参数）</button>
        </div>
        {exports.wav && <a href={exports.wav.url} download={exports.wav.name}>下载 {exports.wav.name}</a>}
        {exports.mp3 && <a href={exports.mp3.url} download={exports.mp3.name}>下载 {exports.mp3.name}</a>}
        <small>参考导出为 48 kHz 24-bit WAV（pcm_s24le）与 48 kHz 192 kbps MP3；当前切换决定导出用原声还是广播参考处理。</small>
        <details className={css.details}>
          <summary>节目包预览</summary>
          <pre className={css.package} aria-label="节目包预览">{packageText}</pre>
        </details>
      </section>

      {qc && <QcPanel qc={qc} />}
      <small className={css.disclaimer}>{RADIO_DISCLAIMER}</small>
    </fieldset>
  </section>
}
