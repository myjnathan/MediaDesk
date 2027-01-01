/** Source-time selection and an ordered, non-destructive cut list. */
import { useStudioEvent } from './useStudioEvent.ts'
import { RoughCut } from './RoughCut.tsx'
import { useEffect, useRef, useState, type RefObject } from 'react'
import { capture, check, frames, length, rates, reorder, seconds, type Caption, type Cut, type Plan, type Sequence } from './studio-cuts.ts'
import { media } from './studio-media.ts'
import css from './MediaEditor.module.css'
import ui from './MovieEditor.module.css'

function Strip({ url, duration }: { url: string; duration: number }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const context = ref.current?.getContext('2d')
    if (!context) return
    const source = document.createElement('video')
    let n = 0
    const next = () => { source.currentTime = duration * (n + .5) / 12 }
    const release = () => {
      source.onloadedmetadata = source.onseeked = source.onerror = null
      source.removeAttribute('src')
      source.load()
    }
    source.muted = true
    source.preload = 'metadata'
    source.onloadedmetadata = next
    source.onseeked = () => {
      if (!source.videoHeight || !source.videoWidth) { release(); return }
      const w = Math.min(source.videoWidth, source.videoHeight * 1.5)
      const h = Math.min(source.videoHeight, source.videoWidth / 1.5)
      context.drawImage(source, (source.videoWidth - w) / 2, (source.videoHeight - h) / 2, w, h, n * 96, 0, 96, 64)
      if (++n < 12) next()
      else release()
    }
    source.onerror = release
    source.src = url
    return release
  }, [url, duration])
  return <canvas width="1152" height="64" aria-hidden="true" ref={ref} />
}

type Props = {
  player: RefObject<HTMLVideoElement | null>
  url: string
  duration: number
  copy: string
  sequence: Sequence
  change: (step: Plan | 'undo' | 'redo') => void
  subtitles: string
  exportSubtitles: () => void
  saveFrame: (canvas: HTMLCanvasElement) => void
  fail: (message: string) => void
}

/** @param props - One source movie and its unsaved edit history. @returns Local playback and export controls. */
export function MovieEditor({ copy, subtitles, exportSubtitles, player, url, duration, sequence, change, saveFrame, fail }: Props) {
  const plan = sequence.current
  const { frame, cuts, mute } = plan
  const [selected, select] = useState(0)
  const [previewing, mark] = useState(false)
  const [time, tick] = useState(0)
  const [screen, measure] = useState({ width: 0, height: 0 })
  useEffect(() => {
    const video = player.current
    if (!video) return
    const resize = () => {
      const { width, height } = video.getBoundingClientRect()
      const ratio = frame === '原比例' ? video.videoWidth / video.videoHeight : width / height
      if (ratio > 0 && Number.isFinite(ratio)) measure({ width: Math.min(width, height * ratio), height: Math.min(height, width / ratio) })
    }
    const observer = new ResizeObserver(resize)
    observer.observe(video)
    video.addEventListener('loadedmetadata', resize)
    return () => { observer.disconnect(); video.removeEventListener('loadedmetadata', resize) }
  }, [frame, player])
  const drag = useRef<number | null>(null)
  const playback = useRef<{ index: number; all: boolean } | undefined>(undefined)
  const animation = useRef<number | undefined>(undefined)
  const index = Math.min(selected, cuts.length - 1)
  const cut = cuts[index]
  if (!cut) throw Error('剪辑时间线中没有可用片段。')
  const { total, reason, rushed } = check(plan, duration)
  const { start, end, speed } = cut
  const stop = () => {
    if (animation.current !== undefined) cancelAnimationFrame(animation.current)
    playback.current = undefined
    mark(false)
    player.current?.pause()
  }
  useEffect(() => () => {
    if (animation.current !== undefined) cancelAnimationFrame(animation.current)
  }, [])
  const seek = (value: number) => {
    if (player.current && Number.isFinite(value)) {
      player.current.currentTime = Math.max(0, Math.min(value, duration))
      tick(player.current.currentTime)
    }
  }
  const play = (position: number, all: boolean) => {
    const video = player.current
    if (!video || reason) return
    if (!playback.current) video.parentElement?.scrollIntoView({ block: 'nearest' })
    const item = cuts[position]
    if (!item) { stop(); return }
    const session = { index: position, all }
    playback.current = session
    mark(true); select(position); seek(Number(item.start)); video.playbackRate = item.speed
    const monitor = () => {
      if (playback.current !== session) return
      if (video.ended || !video.seeking && video.currentTime >= Number(item.end)) {
        if (all && position + 1 < cuts.length) play(position + 1, all)
        else { stop(); seek(Number(item.end)) }
        return
      }
      if (video.paused && !video.seeking) { stop(); return }
      animation.current = requestAnimationFrame(monitor)
    }
    void video.play().then(() => {
      if (playback.current === session) animation.current = requestAnimationFrame(monitor)
    }).catch(() => {
      if (playback.current === session) { stop(); fail('无法播放该片段，请确认编码。') }
    })
  }
  const apply = (next: Plan | 'undo' | 'redo') => {
    stop(); change(next)
  }
  const accept = useStudioEvent((selected: Cut[]) => {
    const first = selected[0]
    if (!first) return
    apply({ ...plan, cuts: selected }); select(0); seek(Number(first.start))
  })
  const update = (patch: Partial<Cut>) => {
    apply({ ...plan, cuts: cuts.map((item, n) => n === index ? { ...item, ...patch } : item) })
    if (patch.start !== undefined || patch.end !== undefined) seek(Number(patch.start ?? patch.end))
  }
  const add = (split: boolean) => {
    if (reason || cuts.length >= 8) return
    const after = [...cuts]
    const point = seconds(time)
    if (split) after.splice(index, 1, { ...cut, end: point }, { ...cut, start: point })
    else after.splice(index + 1, 0, { ...cut })
    apply({ ...plan, cuts: after }); select(index + 1)
    const added = after[index + 1]
    if (added) seek(Number(added.start))
  }
  const move = (from: number, to: number) => {
    const next = reorder(plan, from, to)
    const target = next.cuts[to]
    if (next !== plan && target) { apply(next); select(to); seek(Number(target.start)) }
  }
  const cue = cut.caption ?? { text: '', position: '底部', tone: '白色' }
  const caption = (patch: Partial<Caption>) => {
    const next = { ...cue, ...patch }
    const replacement = { ...cut }
    if (next.text) replacement.caption = next
    else delete replacement.caption
    apply({ ...plan, cuts: cuts.map((item, n) => n === index ? replacement : item) })
  }
  const startPct = Math.max(0, Math.min(100, 100 * Number(start) / duration))
  const endPct = Math.max(0, Math.min(100, 100 * Number(end) / duration))
  return <>
    <div className={[css.view, ui.screen].join(' ')}>
      <video ref={player} controls playsInline src={url} muted={mute} aria-label="视频预览"
        style={frame === '原比例' ? {} : { aspectRatio: frame.replace(':', ' / '), width: 'auto', maxWidth: '100%', objectFit: 'cover' }}
        onTimeUpdate={(e) => { tick(e.currentTarget.currentTime) }} onSeeked={(e) => { tick(e.currentTarget.currentTime) }}
        onPause={(e) => { if (!e.currentTarget.ended) stop() }} />
      {cue.text && screen.width > 0 && time >= Number(start) && time <= Number(end) && <div aria-label="字幕预览"
        className={ui.caption} style={{
          width: screen.width, fontSize: Math.min(screen.width / 18, screen.height / 10),
          color: cue.tone === '暖黄' ? '#ffe49c' : '#fff',
          top: 'calc(50% + ' + String((cue.position === '顶部' ? -.30 : .29) * screen.height) + 'px)',
        }}><b>{cue.text}</b></div>}
    </div>
    <div className={ui.row}>
      {previewing && <button type="button" onClick={stop}>停止预览</button>}
      <label>画幅<select value={frame} onChange={(e) => {
        const shape = frames.find(item => item === e.target.value)
        if (shape) apply({ ...plan, frame: shape })
      }}>{frames.map(item => <option key={item}>{item}</option>)}</select></label>
      <label>片段倍速<select value={speed} onChange={(e) => { update({ speed: Number(e.target.value) }) }}>
        {rates.map(n => <option key={n} value={n}>{n}×</option>)}
      </select></label>
      <label><input type="checkbox" checked={mute} onChange={(e) => { apply({ ...plan, mute: e.target.checked }) }} />移除声音</label>
      <button type="button" onClick={() => {
        stop()
        if (player.current) {
          try { saveFrame(capture(player.current, frame)) }
          catch (e) { fail(e instanceof Error ? e.message : '请先播放视频再截帧。') }
        }
      }}>截取封面</button>
      <span>{time.toFixed(2)} / {duration.toFixed(2)} 秒</span>
    </div>
    <div className={ui.cue}>
      <label>片段 {index + 1} 字幕<textarea rows={2} maxLength={66} aria-label="片段字幕" placeholder="每行最多 16 字，可写两行"
        value={cue.text} onChange={(e) => { caption({ text: e.target.value }) }} /></label>
      <div>
        <div className={ui.row}>
          <select aria-label="字幕位置" disabled={!cue.text} value={cue.position} onChange={(e) => { caption({ position: e.target.value === '顶部' ? '顶部' : '底部' }) }}>
            <option>底部</option><option>顶部</option>
          </select>
          <select aria-label="字幕颜色" disabled={!cue.text} value={cue.tone} onChange={(e) => { caption({ tone: e.target.value === '白色' ? '白色' : '暖黄' }) }}>
            <option>白色</option><option>暖黄</option>
          </select>
          <button type="button" disabled={!!reason || !cuts.some(item => item.caption)} onClick={exportSubtitles}>导出 SRT</button>
        </div>
        {subtitles ? <button type="button" onClick={() => {
          void media({ op: 'reveal', file: subtitles }).catch(() => { fail('未找到导出的字幕。') })
        }}>在访达查看字幕</button> : <small>随片段移动，导出后嵌入 MP4</small>}
      </div>
    </div>
    <div className={ui.strip}>
      <Strip url={url} duration={duration} />
      <div style={{ left: String(startPct) + '%', width: String(Math.max(0, endPct - startPct)) + '%' }} />
      <i style={{ left: String(Math.min(99.7, time / duration * 100)) + '%' }} />
      <input type="range" min="0" max={duration} step=".001" value={time} aria-label="浏览原片"
        onChange={(e) => { stop(); seek(Number(e.target.value)) }} />
    </div>
    {([true, false] as const).map(first => <div className={css.timeline} key={String(first)}>
      <label>{first ? '入点' : '出点'}<input type="number" min="0" max={duration} value={first ? start : end}
        step="0.01" onChange={(e) => { update(first ? { start: e.target.value } : { end: e.target.value }) }} />秒</label>
      <input type="range" aria-label={first ? '调整入点' : '调整出点'} min="0" max={duration} step=".01"
        value={first ? start : end} onChange={(e) => { update(first ? { start: e.target.value } : { end: e.target.value }) }} />
      <button type="button" onClick={() => { update(first ? { start: seconds(time) } : { end: seconds(time) }) }}>取当前帧</button>
    </div>)}
    <div className={ui.row}>
      <button type="button" disabled={!!reason || previewing} onClick={() => { play(index, false) }}>预览选段</button>
      <button type="button" disabled={!!reason || cuts.length === 8 || time - Number(start) < .1 || Number(end) - time < .1}
        onClick={() => { add(true) }}>在此切开</button>
      <button type="button" disabled={!!reason || cuts.length === 8} onClick={() => { add(false) }}>复制片段</button>
      <button type="button" disabled={!sequence.undo.length} onClick={() => { apply('undo') }}>撤销剪辑</button>
      <button type="button" disabled={!sequence.redo.length} onClick={() => { apply('redo') }}>重做</button>
    </div>
    <div className={ui.tracks} role="group" aria-label="成片顺序">
      {cuts.map((item, n) => <button type="button" draggable key={n} aria-pressed={index === n}
        aria-label={'选择片段 ' + String(n + 1)} onClick={() => { stop(); select(n); seek(Number(item.start)) }}
        onDragStart={(e) => { drag.current = n; e.dataTransfer.effectAllowed = 'move' }}
        onDragOver={(e) => { e.preventDefault() }} onDragEnd={() => { drag.current = null }}
        onDrop={(e) => { e.preventDefault(); if (drag.current !== null) move(drag.current, n); drag.current = null }}>
        <b>{n + 1}　{item.speed}×{item.caption ? ' · 字' : ''}</b>{Number(item.start).toFixed(2)} – {Number(item.end).toFixed(2)} s</button>)}
    </div>
    <div className={ui.row}>
      <button type="button" disabled={!index} onClick={() => { move(index, index - 1) }}>往前移</button>
      <button type="button" disabled={index + 1 === cuts.length} onClick={() => { move(index, index + 1) }}>往后移</button>
      <button type="button" disabled={cuts.length === 1} onClick={() => {
        apply({ ...plan, cuts: cuts.filter((_, n) => n !== index) }); select(Math.max(0, index - 1))
      }}>移除片段</button>
      <button type="button" disabled={!!reason || previewing} onClick={() => { play(0, true) }}>连播成片</button>
      {!reason && <span>{cuts.length} 段 · 选中 {length(cut).toFixed(2)} 秒 · 共 {total.toFixed(2)} 秒</span>}
    </div>
    {rushed?.map(n=><button key={n} type="button" onClick={()=>{
      const item=cuts[n-1]
      if(item){stop(); select(n-1); seek(Number(item.start))}
    }}>片段 {n} 字幕每秒超过 8 字，建议精简或放慢 · 定位</button>)}
    {reason && <p role="alert">{reason}</p>}
    {copy.endsWith('.mp4') && <RoughCut file={copy} duration={duration} plan={plan} accept={accept} />}
  </>
}
