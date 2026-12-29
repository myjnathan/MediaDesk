/** Browser playback follows the same retained source ranges as the desktop encoder. */
import { useEffect, useRef, useState } from 'react'
import { bounds, clock, outputTime, type MovieEdit, type Range } from './media-adjustment.ts'
import type { MediaAdjustmentState } from './useMediaAdjustment.ts'
import { useStudioEvent } from './useStudioEvent.ts'
import css from './MediaAdjustment.module.css'

function Filmstrip({ url,duration }:{ url:string; duration:number }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const context = canvas.current?.getContext('2d')
    if (!context) return
    const video = document.createElement('video')
    video.muted = true
    let frame = 0
    const step = () => { video.currentTime = (frame + .5) * duration / 16 }
    video.onloadedmetadata = step
    video.onseeked = () => {
      if (!video.videoWidth || !video.videoHeight) return
      const size = Math.min(video.videoWidth, video.videoHeight)
      context.drawImage(video,(video.videoWidth-size)/2,(video.videoHeight-size)/2,size,size,frame*80,0,80,80)
      if (++frame < 16) step()
      else video.removeAttribute('src')
    }
    video.src = url
    return () => {
      video.onloadedmetadata = video.onseeked = null
      video.removeAttribute('src')
    }
  },[url,duration])
  return <canvas aria-hidden="true" ref={canvas} width="1280" height="80" />
}

function Numeric({ label,value,onValue }:{ label:string; value:number; onValue:(value:number) => void }) {
  const [typed,write] = useState<string>()
  const apply = () => {
    if (typed !== undefined) onValue(typed.trim() ? Number(typed) : NaN)
    write(undefined)
  }
  return <input type="number" aria-label={label} min="0" step="0.1" value={typed ?? value}
    onChange={(e) => { write(e.target.value) }}
    onBlur={apply} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }} />
}

/** @param props - Immutable source and selected edits. @returns Source clock, A/B preview, transport and trim handles. */
export function MediaTimeline({ state, movie, url, selected }:{
  state:MediaAdjustmentState
  movie:MovieEdit
  url:string
  selected:Range
}) {
  const player = useRef<HTMLVideoElement>(null)
  const [now,update] = useState(selected.start)
  const [playing,mark] = useState(false)
  const [loop,repeat] = useState(false)
  const [aspect,setAspect] = useState(16/9)
  const outer = bounds(movie)
  const duration = movie.duration
  const current = movie.cuts.find(c => c.start <= now && now < c.end)
  const grade = current?.grade
  const selection = movie.cuts.filter(c => c.start < selected.end && c.end > selected.start)
  const muted = !!selection.length && selection.every(c => c.muted)
  const pct = (time:number) => String(time/duration*100) + '%'
  const moveTo = (at:number) => {
    if (player.current) player.current.currentTime = at
    update(at)
  }
  const sync = useStudioEvent(() => {
    const node = player.current
    if (!node || node.seeking) return
    const begin = loop ? selected.start : outer.start
    const end = loop ? selected.end : outer.end
    let time = node.currentTime
    if (time < begin || time >= end) {
      if (!loop && time >= end) node.pause()
      time = begin
    }
    let section = movie.cuts.find(c => c.end > time && c.start < end)
    if (!section) {
      section = movie.cuts[0]
      time = outer.start
      node.pause()
    }
    if (!section) return
    time = Math.max(section.start,time)
    if (node.currentTime !== time) node.currentTime = time
    if (node.muted !== !!section.muted) node.muted = !!section.muted
    if (node.playbackRate !== section.speed) node.playbackRate = section.speed
    update(time)
  })
  useEffect(() => {
    const node = player.current
    if (!node) return
    if (!state.enabled || state.busy) node.pause()
    sync()
  },[sync,state.enabled,state.busy,movie,loop])
  useEffect(() => { moveTo(selected.start) },[selected.start,selected.end])
  useEffect(() => {
    const node = player.current
    if (!playing || !node?.requestVideoFrameCallback) return
    const tick = () => { sync(); frame = node.requestVideoFrameCallback(tick) }
    let frame = node.requestVideoFrameCallback(tick)
    return () => { node.cancelVideoFrameCallback(frame) }
  },[sync,playing])
  const togglePlay = () => {
    const node = player.current
    if (!node) return
    if (!node.paused) { node.pause(); return }
    sync()
    void node.play().catch(() => { state.fail('无法播放，请重新载入视频') })
  }
  const setStart = useStudioEvent((start:number) => { state.select({ ...selected,start }) })
  const setEnd = useStudioEvent((end:number) => { state.select({ ...selected,end }) })
  const disabled = state.busy || state.compare || state.requested || !state.enabled
  const percent = grade ? grade.zoom / 100 : 1
  const whole = selected.start === outer.start && selected.end === outer.end
  const excluded:Range[] = []
  let start = 0
  for (const cut of movie.cuts) {
    if (start < cut.start) excluded.push({ start, end:cut.start })
    start = cut.end
  }
  if (start < duration) excluded.push({ start, end:duration })
  return <>
    <div className={css.film} style={{ aspectRatio:aspect, maxWidth:'min(100%, ' + String(aspect*39) + 'vh)' }}>
      <video ref={player} playsInline src={url} muted={!!current?.muted} preload="auto" aria-label="作品视频"
        style={{ transform:'scale(' + String(percent) + ')', filter:grade ?
          'brightness(' + String(grade.light+100) + '%) saturate(' + String(grade.saturation+100) + '%)' : 'none' }}
        onClick={togglePlay} onTimeUpdate={sync} onSeeked={sync}
        onPlay={() => { mark(true) }} onPause={() => { mark(false) }}
        onEnded={() => { if (loop && state.enabled) togglePlay() }}
        onLoadedMetadata={(e) => {
          const node = e.currentTarget
          setAspect(node.videoWidth / node.videoHeight)
          if (node.currentTime < outer.start) node.currentTime = outer.start
          sync()
        }} onError={() => { state.fail('这份视频无法播放，请重新导入') }} />
      {grade && grade.warm !== 0 && <div className={css.tint} style={{ opacity:Math.abs(grade.warm)/200, backgroundColor:grade.warm > 0 ? 'rgb(255,160,48)' : 'rgb(48,156,255)' }} />}
      {!playing && <button type="button" aria-label="播放短片" className={css.disc} onClick={togglePlay}>▶</button>}
      {current?.caption && <span className={css.subtitle}>{current.caption.text}</span>}
      <span className={css.badge}>{outputTime(movie)} 秒 · {state.compare ? '原稿' : '本地短片'}</span>
    </div>
    <div className={css.timeline}>
      <div className={css.row}>
        <button type="button" aria-label="播放或暂停" onClick={togglePlay}>{playing ? '暂停' : '播放'}</button>
        <button type="button" aria-label="循环试听选段" aria-pressed={loop} onClick={() => { repeat(!loop) }}>循环</button>
        <span>{clock(now)} / {clock(duration)} 原片</span>
        <div className={css.grow}/>
        <button type="button" disabled={disabled} onClick={() => { state.select(outer) }}>全片</button>
        <button type="button" disabled={disabled || whole} onClick={() => { state.prompt('保留选段') }}>保留选段</button>
        <button type="button" disabled={disabled || whole} onClick={() => { state.prompt('删掉选段') }}>删掉选段</button>
      </div>
      <div className={css.ruler}>{Array.from({ length:7 },(_,n) => <small key={n}>{Math.round(n*duration/6*10)/10}s</small>)}</div>
      <div className={css.track}>
        <Filmstrip url={url} duration={duration} />
        {excluded.map(gap => <i key={gap.start} className={css.cut} style={{ left:pct(gap.start), width:pct(gap.end-gap.start) }} />)}
        <div className={css.selection} style={{ left:pct(selected.start), right:pct(duration-selected.end) }} />
        <div className={css.playhead} style={{ left:pct(now) }} />
        <input type="range" className={css.position} aria-label="播放位置" min="0" max={duration} step=".01" value={now}
          onChange={(e) => { moveTo(e.target.valueAsNumber) }} />
        {(['start','end'] as const).map(side => <input type="range" className={css.handle}
          key={side} aria-label={side === 'start' ? '选段开始' : '选段结束'} disabled={disabled}
          min="0" max={duration} step=".1" value={selected[side]}
          onChange={(e) => { state.select({ ...selected, [side]:e.target.valueAsNumber }) }} />)}
      </div>
      <fieldset className={css.row} disabled={disabled}>
        从 <Numeric label="入点" value={selected.start} onValue={setStart} />
        到 <Numeric label="出点" value={selected.end} onValue={setEnd} /> 秒
        <div className={css.grow}/>
        {[.5,1,1.5,2].map(rate => <button type="button" key={rate} aria-pressed={current?.speed === rate}
          onClick={() => { state.prompt(String(rate)+'倍') }}>{rate}×</button>)}
        <button type="button" aria-pressed={muted} onClick={() => { state.prompt(muted ? '恢复原声' : '静音') }}>
          {muted ? '恢复原声' : '静音'}</button>
      </fieldset>
    </div>
  </>
}
