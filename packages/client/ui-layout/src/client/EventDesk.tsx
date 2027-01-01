type Props = {
  scope: string
  onClose: () => void
  onDraft: (channel: '小红书' | '抖音' | '公众号', title: string, body: string, photos: File[], movie?: File) => void | Promise<void>
}

import { randomUUID } from '@deepseek-ai/dsh-util-crypto'
import { grant, resume, type Ticket } from './event-reconnect.ts'
import { remember, recover, linkId } from './event-links.ts'
import { useEffect, useCallback, useMemo, useRef, useState } from 'react'
import { analyse, cutBudgets, edition, parseCues, planRoughCut, type Cue } from './event-plan.ts'
import { align, channels as detectChannels, inspect, render, transcribe, scenes as findScenes, visual as analysePictures } from './event-bridge.ts'
import { describeShot, matchShots, shotScore, validVisualShots, type VisualShot } from './event-visual.ts'
import css from './EventDesk.module.css'

type Source = {
  binding?: string
  grant?: string
  name: string
  size: number
  modified: number
  media: undefined | Awaited<ReturnType<typeof inspect>>
  cues: Cue[]
}
const channels = { red: '小红书', douyin: '抖音', article: '公众号' } as const
const labels = { radio: '广播串词', cover: '封面文字', ...channels }
type Sheet = keyof typeof labels
type Work = {
  title: string
  sources: Source[]
  order: string[]
  edits: Partial<Record<Sheet, string>>
}
type Linked = { file: File | Ticket; url: string }
type Output = { name: string; url: string; format: string; track: string | undefined; visual?: boolean }
type Scan = { status: 'loading' } | { status: 'ready'; times: number[] } | { status: 'error'; message: string }
type VisualScan = { status: 'loading' } | { status: 'ready'; shots: VisualShot[] } | { status: 'error'; message: string }
type HintMode = 'rttm' | 'channels'
type Hint = { cueId: string; start: number; end: number; text: string; label: string }
type HintScan = { status: 'loading'; mode: HintMode }
  | { status: 'ready'; mode: HintMode; hints: Hint[] }
  | { status: 'error'; mode: HintMode; message: string }
type SuggestionItem = { cueId: string; speaker?: string; side?: 'left' | 'right' }

const sceneKey = (s: Source) => JSON.stringify([s.name, s.size, s.modified, s.binding ?? ''])

function sceneClock(seconds: number) {
  const tenths = Math.round(seconds * 10)
  return stamp(tenths / 10) + '.' + String(tenths % 10)
}

function restore(key: string): Work {
  try {
    const saved = localStorage.getItem(key)
    if (saved) {
      const value = JSON.parse(saved) as Work
      if (typeof value.title === 'string' && Array.isArray(value.sources) &&
        value.sources.every(s => typeof s.name === 'string' && Array.isArray(s.cues) &&
          s.cues.every(c => c.source === s.name && typeof c.text === 'string' &&
            c.start >= 0 && c.end > c.start && c.end <= (s.media?.duration ?? 0))) &&
        Array.isArray(value.order) && typeof value.edits === 'object' && !Object.is(value.edits, null)) return value
    }
  } catch {
    // Storage availability is checked again on each change.
  }
  return { title: '', sources: [], order: [], edits: {} }
}

function stamp(seconds: number) {
  const pad = (n: number) => String(Math.floor(n)).padStart(2, '0')
  return (seconds >= 3600 ? pad(seconds / 3600) + ':' : '') + pad(seconds / 60 % 60) + ':' + pad(seconds % 60)
}

function saveText(name: string, body: string) {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob([body], { type: 'text/plain;charset=utf-8' }))
  link.download = name
  link.click()
  setTimeout(() => { URL.revokeObjectURL(link.href) }, 1000)
}

function picker({ label, accept, multiple, pick }: {
  label: string
  accept: string
  multiple?: boolean
  pick: (files: File[]) => void
}) {
  return <label className={css.picker}>{label}
    <input type="file" accept={accept} multiple={multiple} aria-label={label} onChange={(e) => {
      const files = Array.from(e.target.files ?? [])
      e.target.value = ''
      if (files.length) pick(files)
    }} />
  </label>
}

function release(output?: Output) {
  if (output) URL.revokeObjectURL(output.url)
  if (output?.track) URL.revokeObjectURL(output.track)
}

export function EventDesk(props: Props) {
  return <Workspace key={props.scope} {...props} />
}

function Workspace({ scope, onDraft, onClose }: Props) {
  const key = 'alca.event.1.' + scope
  const [work, setWork] = useState(() => restore(key))
  const [history, setHistory] = useState<Work[]>([])
  const [query, setQuery] = useState('')
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [budget, setBudget] = useState<number>(60)
  const [unsaved, setUnsaved] = useState(false)
  const [output, setOutput] = useState<Output>()
  const [scans, setScans] = useState<Record<string, Scan>>({})
  const scanTokens = useRef(new Map<string, number>())
  const scanSeq = useRef(0)
  const scanLoading = useRef(new Set<string>())
  const [speakerScans, setSpeakerScans] = useState<Record<string, HintScan>>({})
  const speakerTokens = useRef(new Map<string, number>())
  const speakerSeq = useRef(0)
  const speakerLoading = useRef(new Set<string>())
  const [visualScans, setVisualScans] = useState<Record<string, VisualScan>>({})
  const visualTokens = useRef(new Map<string, number>())
  const visualSeq = useRef(0)
  const visualLoading = useRef(new Set<string>())
  const touchedCues = useRef(new Set<string>())
  const liveSources = useRef(work.sources)
  useEffect(() => { liveSources.current = work.sources }, [work.sources])
  const [filesById, setLinks] = useState(new Map<string, Linked>())
  const links = useMemo(() => {
    const map = new Map<string, Linked>()
    for (const s of work.sources) {
      const link = filesById.get(linkId(s))
      if (link) map.set(s.name, link)
    }
    return map
  }, [filesById, work.sources])
  const players = useRef(new Map<string, HTMLMediaElement>())
  const resources = useRef({ active: false, urls: new Set<string>(), output: undefined as Output | undefined })
  const mount = useCallback((node: HTMLElement | null) => {
    const state = resources.current
    state.active = Boolean(node)
    if (!node) {
      for (const url of state.urls) URL.revokeObjectURL(url)
      release(state.output)
    }
  }, [])
  const initialSources = useRef(work.sources)
  const [recovering, setRecovering] = useState(work.sources.length > 0)
  useEffect(() => {
    const sources = initialSources.current
    if (sources.length === 0) return

    const controller = new AbortController()
    const cancelled = () => controller.signal.aborted

    void (async () => {
      try {
        const recovered = await recover(key, sources)
        if (controller.signal.aborted || !resources.current.active) return

        const next = new Map<string, Linked>()
        recovered.forEach((file, id) => {
          const url = URL.createObjectURL(file)
          resources.current.urls.add(url)
          next.set(id, { file, url })
        })
        for (const source of sources) {
          const id = linkId(source)
          if (next.has(id) || !source.grant) continue
          const restored = await resume(source, key)
          if (cancelled()) return
          if (restored) next.set(id, restored)
        }
        setLinks(next)
      } catch {
        if (!controller.signal.aborted) setError('未能恢复素材，请重新关联。')
      } finally {
        if (!controller.signal.aborted && resources.current.active) setRecovering(false)
      }
    })()

    return () => {
      controller.abort()
    }
  }, [key])

  const { sources, order, edits } = work
  const title = work.title.trim() || '活动现场'
  const all = useMemo(() => sources.flatMap(s => s.cues), [sources])
  const index = useMemo(() => new Map(all.map(c => [c.id, c])), [all])
  const hintMaps = useMemo(() => {
    const maps = new Map<string, Map<string, Hint>>()
    for (const [sourceKey, scan] of Object.entries(speakerScans)) {
      if (scan.status === 'ready') maps.set(sourceKey, new Map(scan.hints.map(hint => [hint.cueId, hint])))
    }
    return maps
  }, [speakerScans])
  const cuts = useMemo(() => order.flatMap(id => index.get(id) ?? []), [order, index])
  const visualSources = useMemo(() => sources.flatMap((s) => {
    if (!s.media?.video || !links.has(s.name)) return []
    const scan = visualScans[sceneKey(s)]
    if (scan?.status !== 'ready') return []
    return [{ source: s.name, shots: scan.shots }]
  }), [sources, links, visualScans])
  const visualMatches = useMemo(() => matchShots(cuts, visualSources), [cuts, visualSources])
  const matchByCue = useMemo(() => new Map(visualMatches.map(m => [m.cueId, m])), [visualMatches])
  const visualAnalyzed = visualSources.length > 0
  const visualPending = sources.some((s) => {
    if (!s.media?.video) return false
    const key = sceneKey(s)
    return visualScans[key]?.status === 'loading' || visualLoading.current.has(key)
  })
  const suggested = useMemo(() => analyse(all), [all])
  const reasons = useMemo(() => {
    const map = new Map<string, string>()
    for (const group of suggested.groups) for (const id of group.cueIds) map.set(id, group.reason)
    return map
  }, [suggested])
  const copy = useMemo(() => cuts.length ? edition(title, cuts) : null, [title, cuts])
  const photos = sources.filter(s => !s.media)
  const missing = sources.some(s => !links.has(s.name))
  const linkedCuts = cuts.length > 0 && cuts.every(c => links.has(c.source))
  const needle = query.trim().toLowerCase()
  const matches = (c: Cue) => [c.source, c.speaker, c.text].some(t => t.toLowerCase().includes(needle))

  function update(change: Partial<Work>, undo = false) {
    if (!resources.current.active) return
    setNotice('')
    const next = { ...work, ...change }
    setHistory(undo ? history.slice(0, -1) : [...history.slice(-29), work])
    if (next.order !== order || next.sources !== sources) {
      release(resources.current.output)
      resources.current.output = undefined
      setOutput(undefined)
    }
    setWork(next)
    try {
      localStorage.setItem(key, JSON.stringify(next))
      setUnsaved(false)
    } catch {
      setUnsaved(true)
    }
  }

  async function run(message: string, action: () => Promise<void>) {
    setBusy(message)
    setError('')
    try {
      await action()
    } catch (cause) {
      setError(String(cause instanceof Error ? cause.message : cause))
    } finally {
      setBusy('')
    }
  }

  function add(files: File[], reconnect = false) {
    void run('正在检查素材…', async () => {
      const inactive = () => !resources.current.active
      const next = [...sources]
      const bound = new Map(filesById)
      const failed: string[] = []
      for (const file of files) {
        try {
          const prior = next.find(s => s.name === file.name)
          if (reconnect && !prior || prior && (prior.size !== file.size || prior.modified !== file.lastModified))
            throw Error('与原件不匹配，请选择原文件或更名后另行添加。')
          if (prior && bound.has(linkId(prior))) continue
          const binding = randomUUID()
          const id = linkId({ name: file.name, size: file.size, modified: file.lastModified, binding })
          const photo = /^image\/(png|jpeg|webp|avif|gif|heic|heif)$/.test(file.type)
          const media = photo ? undefined : await inspect(file)
          if (!resources.current.active) return
          if (prior && (prior.media?.duration !== media?.duration || prior.media?.audio !== media?.audio ||
            prior.media?.video !== media?.video)) throw Error('媒体信息不匹配。')
          if (media && !media.audio && !media.video) throw Error('没有可用的音轨或画面。')
          const ticket = await grant(file, key)
          if (inactive()) return
          if (prior) {
            const updated = { ...prior, binding }
            if (ticket) updated.grant = ticket
            else delete updated.grant
            next[next.indexOf(prior)] = updated
          }
          const url = URL.createObjectURL(file)
          resources.current.urls.add(url)
          bound.set(id, { file, url })
          if (!prior) next.push({
            binding, name: file.name, size: file.size, modified: file.lastModified, media, cues: [], ...(ticket ? { grant: ticket } : {}),
          })
        } catch (reason) {
          failed.push(file.name + ' · ' + String(reason))
        }
      }
      if (!resources.current.active) return
      const bindings = new Map<File, string>()
      for (const [id, { file }] of bound) if (file instanceof File) bindings.set(file, id)
      remember(key, [...bindings.keys()], bindings)
      setLinks(bound)
      if (next.some((item, i) => item !== sources[i])) update({ sources: next })
      setError(failed.join(' · '))
    })
  }

  function reconnectFiles(files: File[]) {
    add(files, true)
  }

  function subtitle(source: Source, read: () => Promise<string>) {
    void run('正在读取 ' + source.name + ' 的字幕…', async () => {
      const cues = parseCues(await read(), source.name, source.media?.duration ?? 0)
      if (!cues.length) throw Error('未找到有效字幕，请检查 SRT 时间码后重试。')
      update({
        sources: sources.map(s => s === source ? { ...s, cues } : s),
        order: order.filter(id => index.get(id)?.source !== source.name),
      })
    })
  }

  function edit(source: Source, cue: Cue, patch: Partial<Cue>) {
    touchedCues.current.add(sceneKey(source) + '|' + cue.id)
    update({ sources: sources.map(s => s.name === cue.source
      ? { ...s, cues: s.cues.map(c => c === cue ? { ...cue, ...patch } : c) } : s) })
  }

  function jumpTo(source: string, time: number) {
    const player = players.current.get(source)
    if (!player) return
    for (const other of players.current.values()) if (player !== other && !other.paused) other.pause()
    player.currentTime = time
    player.scrollIntoView({ block: 'nearest' })
    void player.play().catch(() => { setError('无法播放，请检查原件或用播放器手动重试。') })
  }

  function jump(cue: Cue) {
    jumpTo(cue.source, cue.start)
  }

  function findShots(source: Source) {
    const link = links.get(source.name)
    if (!link) return
    const key = sceneKey(source)
    if (scanLoading.current.has(key)) return
    const token = ++scanSeq.current
    scanTokens.current.set(key, token)
    scanLoading.current.add(key)
    setScans(prev => ({ ...prev, [key]: { status: 'loading' } }))
    void (async () => {
      let next: Scan
      try {
        const times = await findScenes(link.file)
        const unique = [...new Set(times.filter(t => Number.isFinite(t) && t >= 0)
          .map(t => Math.round(t * 1000) / 1000))].sort((a, b) => a - b)
        next = { status: 'ready', times: unique }
      } catch (cause) {
        next = { status: 'error', message: String(cause instanceof Error ? cause.message : cause) }
      }
      if (!resources.current.active || scanTokens.current.get(key) !== token) return
      scanLoading.current.delete(key)
      scanTokens.current.delete(key)
      if (!liveSources.current.some(s => sceneKey(s) === key)) {
        setScans((prev) => {
          if (!(key in prev)) return prev
          const rest = { ...prev }
          Reflect.deleteProperty(rest, key)
          return rest
        })
        return
      }
      setScans(prev => ({ ...prev, [key]: next }))
    })()
  }

  function invalidateVisualPreview() {
    const current = resources.current.output
    if (!current?.visual) return
    release(current)
    resources.current.output = undefined
    setOutput(undefined)
  }

  function analyseVisual(source: Source) {
    const link = links.get(source.name)
    if (!link) return
    const key = sceneKey(source)
    if (visualLoading.current.has(key)) return
    const token = ++visualSeq.current
    visualTokens.current.set(key, token)
    visualLoading.current.add(key)
    invalidateVisualPreview()
    setVisualScans(prev => ({ ...prev, [key]: { status: 'loading' } }))
    const duration = source.media?.duration ?? 0
    void (async () => {
      let next: VisualScan
      try {
        next = { status: 'ready', shots: validVisualShots(await analysePictures(link.file), duration) }
      } catch (cause) {
        next = { status: 'error', message: String(cause instanceof Error ? cause.message : cause) }
      }
      if (!resources.current.active || visualTokens.current.get(key) !== token) return
      visualLoading.current.delete(key)
      visualTokens.current.delete(key)
      if (!liveSources.current.some(s => sceneKey(s) === key)) {
        setVisualScans((prev) => {
          if (!(key in prev)) return prev
          const rest = { ...prev }
          Reflect.deleteProperty(rest, key)
          return rest
        })
        return
      }
      invalidateVisualPreview()
      setVisualScans(prev => ({ ...prev, [key]: next }))
    })()
  }

  function analyseHints(source: Source, mode: HintMode, action: (ranges: { id: string; start: number; end: number }[]) => Promise<SuggestionItem[]>) {
    const key = sceneKey(source)
    if (speakerLoading.current.has(key)) return
    const token = ++speakerSeq.current
    speakerTokens.current.set(key, token)
    speakerLoading.current.add(key)
    setSpeakerScans(prev => ({ ...prev, [key]: { status: 'loading', mode } }))
    const snapshots = new Map(source.cues.map(c => [c.id, { start: c.start, end: c.end, text: c.text }]))
    const ranges = source.cues.map(c => ({ id: c.id, start: c.start, end: c.end }))
    void (async () => {
      let next: HintScan
      try {
        const list = await action(ranges)
        const hints: Hint[] = []
        const seen = new Set<string>()
        if (Array.isArray(list)) {
          for (const item of list) {
            if (!item || typeof item !== 'object') continue
            const snapshot = snapshots.get(item.cueId)
            if (!snapshot || seen.has(item.cueId)) continue
            const label = mode === 'rttm'
              ? (typeof item.speaker === 'string' && item.speaker ? item.speaker : undefined)
              : item.side === 'left' ? '左麦' : item.side === 'right' ? '右麦' : undefined
            if (!label || label.length > 64) continue
            seen.add(item.cueId)
            hints.push({ cueId: item.cueId, ...snapshot, label })
          }
        }
        next = { status: 'ready', mode, hints }
      } catch (cause) {
        next = { status: 'error', mode, message: String(cause instanceof Error ? cause.message : cause) }
      }
      if (!resources.current.active || speakerTokens.current.get(key) !== token) return
      speakerLoading.current.delete(key)
      speakerTokens.current.delete(key)
      if (!liveSources.current.some(s => sceneKey(s) === key)) {
        setSpeakerScans((prev) => {
          if (!(key in prev)) return prev
          const rest = { ...prev }
          Reflect.deleteProperty(rest, key)
          return rest
        })
        return
      }
      setSpeakerScans(prev => ({ ...prev, [key]: next }))
    })()
  }

  function readRttm(source: Source, files: File[]) {
    const first = files[0]
    const link = links.get(source.name)
    if (!first || !link) return
    analyseHints(source, 'rttm', async (ranges) => {
      if (first.size > 1024 * 1024) throw Error('RTTM 文件过大，请缩小标注范围。')
      const text = await first.text()
      if (typeof text !== 'string') throw Error('无法读取本机 RTTM 文件。')
      return align(link.file, text, ranges)
    })
  }

  function detectMics(source: Source) {
    const link = links.get(source.name)
    if (!link) return
    analyseHints(source, 'channels', ranges => detectChannels(link.file, ranges))
  }

  function adopt(source: Source, cue: Cue, label: string) {
    if (cue.speaker.trim() || touchedCues.current.has(sceneKey(source) + '|' + cue.id)) return
    update({ sources: sources.map(s => s.name === cue.source
      ? { ...s, cues: s.cues.map(c => c === cue ? { ...c, speaker: label } : c) } : s) })
  }

  function move(from: number, to: number) {
    const next = [...order]
    next.splice(to, 0, ...next.splice(from, 1))
    update({ order: next })
  }

  function exportFile(format: 'wav' | 'mp3' | 'mp4') {
    void run('正在制作 ' + format.toUpperCase() + '…', async () => {
      const clips = cuts.map(({ source, start, end }) => {
        const link = links.get(source)
        if (!link) throw Error('请先重新关联 ' + source)
        return { file: link.file, start, end }
      })
      const result = await render(clips, format)
      if (!resources.current.active) {  URL.revokeObjectURL(result.url); return }
      const track = format === 'mp4' && copy ? URL.createObjectURL(new Blob([
        'WEBVTT\n\n' + copy.srt.replace(/(\d\d:\d\d:\d\d),(\d{3})/g, '$1.$2'),
      ], { type: 'text/vtt' })) : undefined
      release(resources.current.output)
      resources.current.output = { ...result, format, track }
      setOutput(resources.current.output)
    })
  }

  function exportVisual() {
    void run('正在生成配画 MP4…', async () => {
      const clips = cuts.map((cue) => {
        const link = links.get(cue.source)
        if (!link) throw Error('请先重新关联 ' + cue.source)
        const match = matchByCue.get(cue.id)
        if (!match) return { file: link.file, start: cue.start, end: cue.end }
        const picture = links.get(match.source)
        if (!picture) throw Error('请先重新关联 ' + match.source)
        return {
          file: link.file, start: cue.start, end: cue.end,
          picture: { file: picture.file, start: match.clipStart, duration: cue.end - cue.start },
        }
      })
      const result = await render(clips, 'mp4')
      if (!resources.current.active) { URL.revokeObjectURL(result.url); return }
      const track = copy ? URL.createObjectURL(new Blob([
        'WEBVTT\n\n' + copy.srt.replace(/(\d\d:\d\d:\d\d),(\d{3})/g, '$1.$2'),
      ], { type: 'text/vtt' })) : undefined
      release(resources.current.output)
      resources.current.output = { ...result, name: '活动配画.mp4', format: 'mp4', track, visual: true }
      setOutput(resources.current.output)
    })
  }

  function handOff(sheet: keyof typeof channels, body: string) {
    void run('正在转入' + channels[sheet] + '…', async () => {
      if (sheet === 'douyin' && output?.format === 'mp4') {
        const response = await fetch(output.url)
        if (!response.ok) throw Error('无法读取粗剪，请重新导出。')
        const movie = new File([await response.blob()], output.name, { type: 'video/mp4' })
        if (resources.current.active) await onDraft(channels[sheet], title, body, [], movie)
        return
      }
      const images = photos.map((s) => {
        const file = links.get(s.name)?.file
        if (!(file instanceof File)) throw Error('请重新关联照片 ' + s.name)
        return file
      })
      await onDraft(channels[sheet], title, body, images)
    })
  }

  const media = sources.filter(s => s.media)
  const cutSources = media.filter(s => cuts.some(c => c.source === s.name))
  const visualRenderable = linkedCuts && !cutSources.some(s => !s.media?.audio) &&
    visualMatches.length > 0 && !visualPending
  const visible = all.filter(matches)
  function addRecommended() {
    const visibleIds = needle ? new Set(visible.map(c => c.id)) : undefined
    const plan = planRoughCut(all, order, budget, visibleIds)
    if (plan.added.length) update({ order: plan.order })
    setNotice(plan.message)
  }
  return <section className={css.desk} ref={mount} aria-label="活动制作台">
    <header className={css.bar}>
      <strong>活动制作台</strong>
      <button type="button" disabled={!!busy || !history.length} onClick={() => {
        const last = history.at(-1)
        if (last) update(last, true)
      }}>撤销</button>
      <button type="button" onClick={onClose}>关闭</button>
      {busy && <span role="status">{busy}</span>}
      {unsaved && <span role="alert">本机保存失败，请先下载稿件再关闭。</span>}
      {error && <span role="alert">{error}</span>}
    </header>
    <fieldset disabled={!!busy || recovering} className={css.stack}>
      <input aria-label="活动标题" className={css.title} placeholder="给这场活动起个标题" value={work.title}
        onChange={(e) => { update({ title: e.target.value }) }} />
      <div className={css.row}>
        {picker({ label: '添加素材', accept: 'audio/*,video/*,image/*', multiple: true, pick: add })}
        {missing && !recovering && picker({ label: '重新关联原件', accept: 'audio/*,video/*,image/*', multiple: true, pick: reconnectFiles })}
        <small>{media.length} 段音视频 · {photos.length} 张照片</small>
      </div>
      <small>{recovering ? '正在恢复素材…' : missing ?
        '待重新关联：' + sources.filter(s => !links.has(s.name)).map(s => s.name).join('、') + '。文字和剪辑顺序已保留。' :
        '可一次选择多段采访、活动视频和配图。仅在本机处理。'}</small>
      {photos.length > 0 && <div className={css.photos}>{photos.map(s =>
        <figure key={s.name}>
          {links.has(s.name) ? <img src={links.get(s.name)?.url} alt={s.name} /> : <small>待关联</small>}
          <figcaption>{s.name}</figcaption>
          <button type="button" onClick={() => { update({ sources: sources.filter(p => p !== s) }) }}>移除照片</button>
        </figure>)}</div>}
      {all.length > 0 && <div className={css.row}>
        <input type="search" aria-label="搜索全文" placeholder="搜索原话、说话人或文件名"
          value={query} onChange={(e) => { setQuery(e.target.value) }} />
        <small>{visible.length} / {all.length} 句</small>
        <button type="button" disabled={!visible.length} onClick={() => {
          update({ order: [...new Set([...order, ...visible.map(c => c.id)])] }) }}>{needle ? '全选结果' : '全选'}</button>
        <select aria-label="推荐总时长" value={budget} onChange={(e) => { setBudget(Number(e.target.value)) }}>
          {cutBudgets.map(seconds => <option key={seconds} value={seconds}>{seconds} 秒</option>)}
        </select>
        <button type="button" disabled={!suggested.groups.length} onClick={addRecommended}>选入推荐重点</button>
        {notice && <small role="status">{notice}</small>}
      </div>}
      {media.map((s) => {
        const info = s.media
        if (!info) return null
        const file = links.get(s.name)
        const capture = (node: HTMLMediaElement | null) => {
          if (node) players.current.set(s.name, node)
          else players.current.delete(s.name)
        }
        const readSubtitle = (files: File[]) => {
          const first = files[0]
          if (first) subtitle(s, () => first.text())
        }
        const sourceKey = sceneKey(s)
        const speakerScan = speakerScans[sourceKey]
        const hintById = hintMaps.get(sourceKey)
        const results = s.cues.filter(matches)
        return <section key={s.name} className={css.card}>
          <div className={css.row}>
            <strong>{s.name}</strong>
            <small>{stamp(info.duration)} · {info.video ? '视频' : '音频'}{!info.audio && ' · 无音轨'}{!file && ' · 待关联'}</small>
            <button type="button" aria-label={'移除素材 ' + s.name} onClick={() => { update({
              sources: sources.filter(p => p !== s), order: order.filter(id => index.get(id)?.source !== s.name),
            }) }}>移除</button>
          </div>
          {file && (info.video
            ? <video controls preload="metadata" src={file.url} aria-label={s.name} ref={capture} />
            : <audio controls preload="metadata" src={file.url} aria-label={s.name} ref={capture} />)}
          <div className={css.row}>
            <button type="button" disabled={!file || !info.audio} aria-label={'本机转写 ' + s.name}
              onClick={() => { if (file) subtitle(s, () => transcribe(file.file)) }}>本机转写</button>
            {picker({ label: '导入 SRT · ' + s.name, accept: '.srt', pick: readSubtitle })}
          </div>
          {info.audio && <div className={css.row}>
            <label className={css.picker}>导入 RTTM · {s.name}
              <input type="file" accept=".rttm" aria-label={'导入 RTTM · ' + s.name}
                disabled={!file || speakerScan?.status === 'loading'} onChange={(e) => {
                  const files = Array.from(e.target.files ?? [])
                  e.target.value = ''
                  if (files.length) readRttm(s, files)
                }} />
            </label>
            <button type="button" disabled={!file || speakerScan?.status === 'loading'}
              aria-label={'辨别左右麦 ' + s.name} onClick={() => { detectMics(s) }}>辨别左右麦</button>
            {speakerScan?.status === 'loading' && <small role="status">
              {speakerScan.mode === 'rttm' ? '正在对齐说话人…' : '正在辨别左右麦…'}
            </small>}
            {speakerScan?.status === 'error' && <span role="alert">{speakerScan.message}</span>}
          </div>}
          {info.video && (() => {
            const key = sceneKey(s)
            const scan = scans[key]
            const loading = scan?.status === 'loading'
            return <div className={css.row}>
              <button type="button" disabled={!file || loading} aria-label={'找镜头 ' + s.name}
                onClick={() => { findShots(s) }}>找镜头</button>
              {loading && <small role="status">正在找镜头…</small>}
              {scan?.status === 'error' && <span role="alert">{scan.message}</span>}
              {scan?.status === 'ready' && (scan.times.length === 0
                ? <small>未找到明显切换。</small>
                : scan.times.map(t => <button type="button" key={t}
                  aria-label={'跳转镜头 ' + s.name + ' ' + sceneClock(t)}
                  onClick={() => { jumpTo(s.name, t) }}>▶ {sceneClock(t)}</button>))}
            </div>
          })()}
          {info.video && (() => {
            const key = sceneKey(s)
            const scan = visualScans[key]
            const loading = scan?.status === 'loading'
            const ranked = scan?.status === 'ready'
              ? [...scan.shots].sort((a, b) => shotScore(b) - shotScore(a) || a.start - b.start)
              : []
            return <>
              <div className={css.row}>
                <button type="button" disabled={!file || loading} aria-label={'分析画面 ' + s.name}
                  onClick={() => { analyseVisual(s) }}>分析画面</button>
                {loading && <small role="status">正在分析画面…</small>}
                {scan?.status === 'error' && <span role="alert">{scan.message}</span>}
              </div>
              {scan?.status === 'ready' && (scan.shots.length === 0
                ? <small>未识别到可用于配画的画面。</small>
                : <div className={css.shots}>{ranked.map((shot) => {
                  const start = sceneClock(shot.start)
                  const end = sceneClock(shot.end)
                  return <div className={css.shot} key={shot.start.toFixed(3) + '-' + shot.end.toFixed(3)}>
                    <button type="button" aria-label={'跳转画面 ' + s.name + ' ' + start}
                      onClick={() => { jumpTo(s.name, shot.start) }}>▶ {start}–{end}</button>
                    <small>{describeShot(shot)}</small>
                  </div>
                })}</div>)}
            </>
          })()}
          {info.silences.length > 0 && <details>
            <summary>{info.silences.length} 处静音 · 已保留</summary>
            {info.silences.map(t => stamp(t.start) + '–' + stamp(t.end)).join('、')}
          </details>}
          {s.cues.length > 0 && <small>重新转写或导入会替换本段字幕并取消本段选句，可撤销。</small>}
          <div className={css.row}>
            {suggested.chapters.map(({ cueId, title: chapter }) => {
              const cue = index.get(cueId)
              return cue?.source === s.name && <button type="button" key={cueId} disabled={!file}
                onClick={() => { jump(cue) }}>{stamp(cue.start)} · {chapter}</button>
            })}
          </div>
          {results.length > 0 && <div className={css.transcript}>{results.map((c) => {
            const selected = order.includes(c.id)
            const name = s.name + ' ' + stamp(c.start)
            const hint = speakerScan?.status === 'ready' ? hintById?.get(c.id) : undefined
            const matched = hint && hint.start === c.start && hint.end === c.end && hint.text === c.text
              ? hint : undefined
            const suggestion = matched && !c.speaker.trim() &&
              !touchedCues.current.has(sourceKey + '|' + c.id) ? matched : undefined
            return <div key={c.id} data-selected={selected} className={css.cue}>
              <div className={css.row}>
                <input type="checkbox" aria-label={'选入 ' + name} checked={selected}
                  onChange={() => { update({ order: selected ? order.filter(id => id !== c.id) : [...order, c.id] }) }} />
                <button type="button" aria-label={'跳播 ' + name} disabled={!file}
                  onClick={() => { jump(c) }}>▶ {stamp(c.start)}–{stamp(c.end)}</button>
                <input aria-label={'说话人 ' + name} placeholder="说话人" value={c.speaker}
                  onChange={(e) => { edit(s, c, { speaker: e.target.value }) }} />
                {suggestion && <>
                  <small>建议：{suggestion.label}</small>
                  <button type="button" aria-label={'采用建议 ' + name}
                    onClick={() => { adopt(s, c, suggestion.label) }}>采用</button>
                </>}
                {reasons.has(c.id) && <small>推荐 · {reasons.get(c.id)}</small>}
              </div>
              <textarea rows={2} aria-label={'原话 ' + name} value={c.text}
                onChange={(e) => { edit(s, c, { text: e.target.value }) }} />
            </div>
          })}</div>}
        </section>
      })}
      <section className={css.card}>
        <div className={css.row}>
          <strong>原声粗剪</strong>
          <small>{cuts.length} 段 · {stamp(cuts.reduce((sum, c) => sum + c.end - c.start, 0))}</small>
          {!!cuts.length && <button type="button" onClick={() => { update({ order: [] }) }}>清空选段</button>}
        </div>
        {!cuts.length && <small>导入字幕或本机转写后，勾选原话即可排片和生成稿件。</small>}
        {cuts.map((c, i) => <div key={c.id} className={css.cut}>
          <div className={css.row}>
            <button type="button" disabled={!links.has(c.source)} onClick={() => { jump(c) }}>
              {i + 1} · {c.source} · {stamp(c.start)}–{stamp(c.end)}</button>
            <button type="button" aria-label={'上移第 ' + String(i + 1) + ' 段'} disabled={!i} onClick={() => { move(i, i - 1) }}>上移</button>
            <button type="button" aria-label={'下移第 ' + String(i + 1) + ' 段'} disabled={i === cuts.length - 1} onClick={() => { move(i, i + 1) }}>下移</button>
            <button type="button" aria-label={'移除第 ' + String(i + 1) + ' 段'}
              onClick={() => { update({ order: order.filter(id => id !== c.id) }) }}>移除</button>
          </div>
          {(() => {
            const match = matchByCue.get(c.id)
            if (!match) return visualAnalyzed ? <small>未匹配可用镜头，保留原画。</small> : null
            return <div className={css.row}>
              <button type="button" disabled={!links.has(match.source)}
                aria-label={'跳播配画 ' + c.source + ' ' + stamp(c.start)}
                onClick={() => { jumpTo(match.source, match.clipStart) }}>
                配画 {match.source} {stamp(match.clipStart)}–{stamp(match.clipEnd)}</button>
              <small>{match.reason}</small>
            </div>
          })()}
          <p>{c.speaker && <strong>{c.speaker}　</strong>}{c.text}</p>
        </div>)}
        {copy && <>
          <div className={css.row}>
            {(['wav', 'mp3', 'mp4'] as const).map(format => <button type="button" key={format}
              disabled={!linkedCuts || cutSources.some(s => !s.media?.audio)}
              onClick={() => { exportFile(format) }}>导出 {format.toUpperCase()}</button>)}
            <button type="button" disabled={!visualRenderable} onClick={exportVisual}>生成配画 MP4</button>
            <button type="button" onClick={() => { saveText(title + '.srt', copy.srt) }}>下载 SRT</button>
          </div>
          {visualPending && <small role="status">画面分析尚未完成，完成后才能生成配画 MP4。</small>}
          {!visualPending && visualAnalyzed && visualMatches.length === 0 &&
            <small role="status">没有匹配到可用镜头，无法生成配画 MP4。</small>}
          <small>每段都需要音轨。纯音频在 MP4 中显示黑场。字幕单独下载，与粗剪配套使用。</small>
          <small>生成配画 MP4 只替换已匹配的真实镜头，未匹配的原话保留原画；采访原声与字幕时间不变，可重新生成。</small>
        </>}
        {output && <>
          {output.format === 'mp4' ? <video key={output.url} controls src={output.url}>
            <track kind="subtitles" srcLang="zh" label="中文" src={output.track} default />
          </video> : <audio controls src={output.url} />}
          <a href={output.url} download={output.name}>下载 {output.name}</a>
        </>}
      </section>
      {(copy || Object.keys(edits).length > 0) && <>
        <strong>广播与分端稿件</strong>
        <small>串词与文案是写作建议。手改后该稿独立保留，选段变化时可按新选段重写。</small>
        <div className={css.sheets}>{(Object.keys(labels) as Sheet[]).map((k) => {
          const body = edits[k] ?? copy?.[k]
          if (body === undefined) return null
          const label = labels[k]
          return <section key={k} className={css.card}>
            <strong>{label}{edits[k] !== undefined ? ' · 已手改' : ' · 初稿'}</strong>
            <textarea aria-label={label + '稿'} rows={k === 'cover' ? 3 : 8} value={body}
              onChange={(e) => { update({ edits: { ...edits, [k]: e.target.value } }) }} />
            <div className={css.row}>
              {k !== 'radio' && k !== 'cover' && <button type="button" disabled={!body.trim()}
                onClick={() => { handOff(k, body) }}>转入{label}{k === 'douyin' && output?.format === 'mp4' && '（含粗剪）'}</button>}
              <button type="button" disabled={!body.trim()} onClick={() => { saveText(title + '-' + label + '.txt', body) }}>下载文本</button>
              {copy && edits[k] !== undefined && <button type="button" onClick={() => {
                const next = { ...edits }
                Reflect.deleteProperty(next, k)
                update({ edits: next })
              }}>按选段重写</button>}
            </div>
          </section>
        })}</div>
      </>}
    </fieldset>
  </section>
}
