import { useState,useEffect,useRef } from 'react'
import type { ReactNode } from 'react'
import { editorLabels } from './EditorHandoff.ts'
import { readEditorMovie } from './motion-delivery.ts'
import { readCopy } from './studio-media.ts'
import ui from './MotionPreview.module.css'

interface PreviewProps {
  editor?:boolean
  saved:boolean
  file:string
  title:string
  weak:string
  bright:string
  dark:string
  sample:number|undefined
  next:ReactNode
  excerpt:(first:number,last:number)=>ReactNode
  adjust:ReactNode
  close:()=>void
  useClip:(file:string)=>boolean
}

export function MotionPreview({ editor,saved,file,title,weak,bright,dark,sample,next,adjust,excerpt,close,useClip }:PreviewProps){
  const [src,source]=useState<string>()
  const [loaded,ready]=useState(false)
  const [error,fail]=useState('')
  const [epoch,retry]=useState(0)
  const player=useRef<HTMLVideoElement>(null)
  const [selection,select]=useState(false)
  const [total,setTotal]=useState(0)
  const [first,start]=useState(0)
  const [last,end]=useState(0)
  const [playing,play]=useState(false)
  const valid=last-first>=12&&last-first<=576&&last<=total
  const stop=()=>{player.current?.pause();play(false)}
  const time=(frame:number)=>(frame/24).toFixed(2)+' 秒'
  const mark=()=>{
    stop()
    return Math.max(0,Math.min(total,Math.floor((player.current?.currentTime??0)*24+.0001)))
  }
  const leave=()=>{stop();select(false)}
  const preview=()=>{
    const el=player.current
    if(!el||!valid)return
    if(playing){stop();return}
    el.currentTime=first/24
    play(true)
    void el.play().catch(()=>play(false))
  }
  useEffect(()=>{
    if(!playing)return
    const el=player.current
    if(!el)return
    let frame=0
    const step=()=>{
      if(el.currentTime>=last/24){
        el.pause()
        el.currentTime=last/24
        play(false)
      }else frame=requestAnimationFrame(step)
    }
    frame=requestAnimationFrame(step)
    return ()=>cancelAnimationFrame(frame)
  },[playing,last])
  useEffect(()=>{
    const controller = new AbortController()
    let url = ''
    const read = editor ? readEditorMovie(file,readCopy,controller.signal) : readCopy(file)
    void read.then(clip=>{
      if (controller.signal.aborted) return
      if (!clip) { fail(editorLabels.readFailed); return }
      url=URL.createObjectURL(clip)
      source(url)
    }).catch(()=>{if(!controller.signal.aborted)fail('无法读取项目视频，请重试。')})
    return ()=>{controller.abort();if(url)URL.revokeObjectURL(url)}
  },[file,epoch,editor])
  useEffect(()=>{
    if (!editor || !src || loaded || error) return
    const timer = window.setTimeout(()=>fail(editorLabels.decodeFailed),10000)
    return ()=>window.clearTimeout(timer)
  },[editor,src,loaded,error])
  const which=(positions:string)=>'第 '+(sample||positions.replaceAll(',','、'))+' 镜'
  const warning=[dark&&which(dark)+'暗部较多',bright&&which(bright)+'高亮区域较大',weak&&which(weak)+'动作偏弱'].filter(Boolean).join('，')
  const videoAction = saved ? '编辑视频稿' : '新建视频稿'
  const progress = loaded ? editorLabels.loaded : editorLabels.loading
  const notice = saved ? '可从「暂存作品」再次打开。' : '新建视频稿会保留原稿。'
  return <section aria-label={editor?editorLabels.movie:'生成的视频'} className={ui.frame}
    onKeyDown={(event)=>{if(event.key==='Escape'&&!document.fullscreenElement&&!event.defaultPrevented){event.stopPropagation();event.preventDefault();if(selection)leave();else close()}}}>
    <div className={ui.head}>
      <div className={ui.title}>
        {sample?<span className={ui.number}>试拍 · 第 {sample} 镜</span>:null}
        <strong title={title}>{title}</strong>
      </div>
      <button type="button" onClick={close}>返回原稿</button>
    </div>
    <div className={ui.screen}>
      {error?<div role="alert" className={ui.error}>{error}
        <button type="button" onClick={()=>{ready(false);source(undefined);fail('');retry(n=>n+1)}}>重新加载</button></div>
        :src?<video ref={player} onPause={()=>play(false)} src={src} aria-label={title} playsInline controls preload="auto"
          onLoadedData={(e)=>{const video=e.currentTarget;if(video.videoWidth&&Number.isFinite(video.duration)&&(!editor || (video.videoHeight>0 && video.duration>0))){setTotal(Math.round(video.duration*24));ready(true)}else fail('视频信息不完整。')}}
          onError={()=>{leave();fail('视频暂不可播放。')}}/>:<p role="status" className={ui.error}>{editor ? editorLabels.readPending : '正在加载视频…'}</p>}
    </div>
    {selection&&!error?<div className={ui.trim} role="group" aria-label="截取视频">
      <div className={ui.trimHeader}>
        <strong>{time(first)} – {time(last)}</strong>
        <span role="status" className={valid?ui.note:ui.warn}>{valid?time(last-first)+' · '+(last-first)+' 帧':last<=first?'终点须晚于起点':'请选择 0.5 至 24 秒'}</span>
      </div>
      <div className={ui.track} aria-hidden="true">
        <div style={{ left:first/total*100+'%',width:Math.max(0,last-first)/total*100+'%' }}/>
      </div>
      <div className={ui.tools}>
        <button type="button" onClick={()=>start(mark())}>设为起点</button>
        <button type="button" onClick={()=>end(mark())}>设为终点</button>
        <button type="button" disabled={!valid} onClick={preview}>{playing?'暂停选段':'预览选段'}</button>
      </div>
      <div className={ui.foot}>
        <div className={ui.note}>拖动播放进度选择起止，发送后另存片段，原片保留。</div>
        <div className={ui.controls}>
          <button type="button" onClick={leave}>取消截取</button>
          {valid?excerpt(first,last):null}
        </div>
      </div>
    </div>:<div className={ui.foot}>
      <div className={ui.note}>
        {warning?<div className={ui.warn}>{warning}，建议检查画面。</div>:null}
        {editor && <span role="status">{error ? editorLabels.recovery : progress}</span>}
        {!editor && (sample ? '低清动作参考，正式版画面可能不同。' : notice)}
      </div>
      <div className={ui.controls}>
        {!editor&&!sample&&loaded&&!error&&total>=12?<button type="button" onClick={()=>{
          stop();start(0);end(total);select(true)
        }}>截取</button>:null}
        {loaded&&!error?adjust:null}
        {sample?(loaded&&!error?next:null):<button type="button"
          disabled={!loaded||!!error} onClick={()=>{if(!useClip(file))fail('未能打开视频稿，请先核对当前项目。')}}>{editor ? editorLabels.edit : videoAction}</button>}
      </div>
    </div>}
  </section>
}
