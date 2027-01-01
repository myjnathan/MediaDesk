import { useLayoutEffect,useRef,useState } from 'react'
import { exportVideo } from './reel-mux.ts'
import { paintLesson,subtitles } from './lesson-film.ts'
import ui from './Production.module.css'

type Props={ group:string; title:string; disabled:boolean; create:(file:File)=>void }
type Result={ file:File; url:string; srt:string }
export function Lesson({ group,title,disabled,create }:Props){
  const [headline,rename]=useState(()=>Array.from(title.trim()||'给船头留一点空间').slice(0,24).join(''))
  const [a,first]=useState('船快要驶出画面，视线被边缘挡住了。')
  const [b,last]=useState('让船头朝向留白，给视线一段旅程。')
  const [reverse,flip]=useState(false)
  const [open,toggle]=useState(false)
  const [result,save]=useState<Result>()
  const [error,fail]=useState('')
  const [progress,set]=useState<number>()
  const pending=useRef<AbortController|undefined>(undefined)
  const heading=useRef<HTMLElement>(null)
  const canvas=useRef<HTMLCanvasElement>(null)
  const busy=progress!==undefined
  const valid=!!(headline.trim()&&a.trim()&&b.trim())
  useLayoutEffect(()=>{
    return ()=>{pending.current?.abort();if(result){URL.revokeObjectURL(result.url);URL.revokeObjectURL(result.srt)}}
  },[result])
  useLayoutEffect(()=>{
    if(open&&canvas.current)paintLesson(canvas.current,100,headline,[a,b],reverse)
  },[open,a,b,reverse,headline,result])
  function cancel(){
    heading.current?.focus({ preventScroll:true })
    pending.current?.abort()
    pending.current=undefined
    set(undefined)
    fail('已取消，仍可继续修改分镜。')
  }
  async function make(){
    if(!valid||disabled||pending.current)return
    heading.current?.focus({ preventScroll:true })
    const task=new AbortController()
    pending.current=task
    set(0);fail('')
    try{
      const lines:[string,string]=[a.trim(),b.trim()]
      const blob=await exportVideo(144,(cv,n)=>paintLesson(cv,n,headline.trim(),lines,reverse),task.signal,
        (n,d)=>{if(!task.signal.aborted)set(n/d)})
      if(task.signal.aborted)return
      const file=new File([blob],(headline.trim().replace(/[\\/:*?"<>|]/g,'_')||'留白')+'.mp4',{ type:'video/mp4' })
      const srt=URL.createObjectURL(new Blob([subtitles(lines)],{ type:'text/plain;charset=utf-8' }))
      save({ file,srt,url:URL.createObjectURL(file) })
    }catch{if(!task.signal.aborted)fail('本机未能编码 H.264。分镜已保留，可重试。')}
    finally{if(pending.current===task){pending.current=undefined;set(undefined)}}
  }
  return <details name={group} className={ui.panel} onToggle={(e)=>{ toggle(e.currentTarget.open) }}>
    <summary onClick={()=>toggle(true)} ref={heading}>摄影短片{result?' · 已生成':busy?' · 制作中':''}</summary>
    {open&&<div className={ui.stack}>
      <small>留白练习 · 6 秒竖屏 · 两镜对照 · 无声动画。切换稿件前请下载或另建视频稿。</small>
      {result?<video src={result.url} controls playsInline aria-label="留白练习预览"/>:
        <canvas ref={canvas} width={432} height={768} aria-label="第二镜构图预览"/>}
      {!result&&<>
        <input disabled={busy} aria-label="片头" maxLength={24} value={headline} onChange={(e)=>{ rename(e.target.value) }}/>
        {(headline.length>=24||headline!==title&&Array.from(title).length>24)&&
          <small role="status">片头限 24 字符，请核对截取内容。原稿标题不变。</small>}
        <input disabled={busy} aria-label="第一镜字幕" maxLength={36} value={a} onChange={(e)=>{ first(e.target.value) }}/>
        <input disabled={busy} aria-label="第二镜字幕" maxLength={36} value={b} onChange={(e)=>{ last(e.target.value) }}/>
        {(a.length>=36||b.length>=36)&&<small role="status">单镜字幕已到 36 字符上限，请核对末尾。</small>}
        <div className={ui.row}>
          <button type="button" disabled={busy} onClick={()=>{ flip(!reverse) }}>航向{reverse?'向左 ←':'向右 →'}</button>
          {busy?<button type="button" onClick={cancel}>取消制作</button>:
            <button type="button" className={ui.primary} disabled={!valid||disabled} onClick={()=>void make()}>生成短片</button>}
        </div>
      </>}
      {progress===0&&<small role="status">等待编码，可继续编辑其他作品。</small>}
      {busy&&<progress value={progress} aria-label="编码进度"/>}
      {result&&<div className={ui.row}>
        <button type="button" className={ui.primary} disabled={disabled} onClick={()=>{ create(result.file) }}>新建视频稿</button>
        <a href={result.url} download={result.file.name}>下载 MP4</a>
        <a href={result.srt} download="留白.srt">下载字幕</a>
        <button type="button" onClick={()=>{ heading.current?.focus({ preventScroll:true });save(undefined) }}>修改分镜</button>
      </div>}
      {error&&<small role="status">{error}</small>}
    </div>}
  </details>
}
