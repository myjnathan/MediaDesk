import { randomUUID } from '@deepseek-ai/dsh-util-crypto'
import { useImperativeHandle,useMemo,type Ref } from 'react'
import { useEffect,useLayoutEffect,useRef,useState } from 'react'
import { readCopy } from './studio-media.ts'
import { useStudioEvent } from './useStudioEvent.ts'
import { plan,seek } from './reel-plan.ts'
import { images,hash,release,draw } from './reel-render.ts'
import { exportVideo } from './reel-mux.ts'

const err=(e:unknown)=> e instanceof Error ? e.message : '未能生成短片。'
const time=(f:number)=>String(Math.floor(f/24/60)).padStart(2,'0')+':'+String(Math.floor(f/24)%60).padStart(2,'0')
export type ReelInfo = { status:string;token:string;origin:string;durations:number[];seconds:number }
export function Reel({ files,close,current,initial,port,origin }:{
  files:string[]
  close:()=>void
  current:()=>boolean
  initial:number[]
  port:Ref<ReelInfo>
  origin:string
}){
  const [sequence]=useState(()=>files.slice())
  const live=useStudioEvent(current)
  const [hold,change]=useState(String(initial[0]??3))
  const [lengths,resize]=useState(()=>initial.map(String))
  const [incoming,receive]=useState(initial)
  const [anchor,remember]=useState<{ index:number;offset:number }>()
  const [imgs,store]=useState<Awaited<ReturnType<typeof images>>>()
  const [note,say]=useState('正在读取当前图片…')
  const [progress,update]=useState<number>()
  const [frame,show]=useState(0)
  const [playing,play]=useState(false)
  const target=useRef<HTMLCanvasElement>(null)
  const job=useRef<AbortController | undefined>(undefined)
  const mounted=useRef(false)
  let cut:ReturnType<typeof plan>|undefined,issue=''
  try{cut=plan(sequence,lengths.map(Number))}catch(e){issue=err(e)}
  const valid=!!cut&&!!imgs
  const at=cut?Math.min(frame,cut.frames-1):0
  const clip=cut&&seek(cut,at)
  const busy=progress!==undefined
  const token=useMemo(()=>randomUUID(),[lengths,hold,busy])
  useImperativeHandle(port,()=>({ status:busy?'exporting':issue?'error':valid?'preview':note==='正在读取当前图片…'?'loading':'error',
    token,origin,durations:lengths.map(Number),seconds:cut?.seconds??0 }))
  useLayoutEffect(()=>{
    mounted.current=true
    const abort=new AbortController()
    let loaded:Awaited<ReturnType<typeof images>>|undefined
    images(sequence,readCopy,abort.signal).then((list)=>{
      if(abort.signal.aborted){release(list);return}
      loaded=list;store(list);say('')
    }).catch((e)=>{if(!abort.signal.aborted)say(err(e))})
    return ()=>{mounted.current=false;abort.abort();job.current?.abort();if(loaded)release(loaded)}
  },[sequence])
  useLayoutEffect(()=>{
    if(cut && imgs && target.current)draw(target.current,cut,imgs,at)
  },[at,imgs,lengths])
  useEffect(()=>{
    if(!playing||!cut||!imgs)return
    const end=cut.frames-1
    const start=performance.now()-at*1000/24
    let key=0
    const tick=(t:number)=>{
      const f=Math.max(0,Math.floor((t-start)*24/1000))
      show(Math.min(f,end))
      if(f<end)key=requestAnimationFrame(tick)
      else play(false)
    }
    key=requestAnimationFrame(tick)
    return ()=>cancelAnimationFrame(key)
  },[playing,imgs,lengths])
  function changeAll(next:string[]){
  // Preserve the selected page across changes to earlier clips. During a temporarily
  // invalid numeric edit, retain the last valid position until the value is complete.
    const position=clip?{ index:clip.index,offset:at-clip.start }:anchor
    if(position){
      try{
        const page=plan(sequence,next.map(Number)).clips[position.index]
        if(!page)throw Error('所选画面已变化')
        show(Math.min(page.start+position.offset,page.end-1))
        remember(undefined)
      }catch{remember(position)}
    }
    play(false);resize(next);say('')
  }
  if(incoming!==initial){
    receive(initial)
    changeAll(initial.map(String))
    if(initial.every(n=>n===initial[0]))change(String(initial[0]))
  }
  async function save(){
    if(job.current){job.current.abort();return}
    if(!cut||!imgs||!live())return
    const snapshot=cut,source=imgs
    const owner=new AbortController()
    job.current=owner;play(false);update(0);say('')
    const check=()=>{
      owner.signal.throwIfAborted()
      if(!mounted.current||!live())throw Error('稿件已变化，已停止导出。')
    }
    try{
      const blob=await exportVideo(snapshot.frames,(canvas,k)=>draw(canvas,snapshot,source,k),owner.signal,
        (n,d)=>update(Math.floor(n*100/d)))
      check()
      for(const item of imgs){
        const file=await readCopy(item.id)
        if(await hash(await file.arrayBuffer())!==item.sha)throw Error('图片已变化，已停止导出。')
        check()
      }
      check()
      const a=document.createElement('a')
      a.download='图文短片-'+cut.seconds+'秒.mp4'
      a.href=URL.createObjectURL(blob);a.click()
      setTimeout(()=>URL.revokeObjectURL(a.href),30000)
      say('已请求下载，图文保持不变。')
    }catch(e){if(mounted.current)say(owner.signal.aborted?'已停止导出。':err(e))}
    finally{job.current=undefined;if(mounted.current)update(undefined)}
  }
  return <section aria-label="短片预览" className="alca-reel">
    <div className="reelRow">
      <button type="button" onClick={close}>返回图文</button><b>{cut?sequence.length+' 张 · '+cut.seconds+' 秒':'调整时长'}</b><small>静音 MP4</small>
    </div>
    <div className="reelFrame"><canvas width={1080} height={1920} ref={target} aria-label="竖屏短片" hidden={!valid}/></div>
    <div className="reelRow">
      <button type="button" disabled={!valid||busy} onClick={()=>{if(cut&&at===cut.frames-1)show(0);play(!playing)}}>{playing?'暂停短片':'播放短片'}</button>
      <input aria-label="短片时间轴" type="range" min={0} step={1} max={(cut?.frames||1)-1} value={at} disabled={!valid}
        onChange={(e)=>{play(false);show(Number(e.target.value))}}/>
      <small>{time(at)} / {time(cut?.frames||0)}</small>
    </div>
    <div className="reelClips">{sequence.map((file,i)=><label key={file} data-on={clip?.index===i}>
      <button type="button" disabled={!cut} aria-label={'定位第 '+(i+1)+' 张'} onClick={()=>{play(false);const clip=cut?.clips[i];if(clip)show(clip.start)}}>{String(i+1).padStart(2,'0')}</button>
      <input type="number" disabled={busy} min="1" max="15" step="1" aria-label={'第 '+(i+1)+' 张时长'} value={lengths[i]}
        onChange={e=>changeAll(lengths.map((v,k)=>i===k?e.target.value:v))}/>
    </label>)}</div>
    <div className="reelRow"><label>每张 <input disabled={busy} type="number" aria-label="每张停留秒数" min="1" max="15" step="1" value={hold} onChange={e=>change(e.target.value)}/> 秒</label>
      <button type="button" disabled={busy} onClick={()=>changeAll(sequence.map(()=>hold))}>应用到全部</button>
      <button type="button" className="reelSave" disabled={!valid} onClick={save}>{busy?'停止导出':'导出短片'}</button>
    </div>
    <div role="status">{issue||(busy?'正在导出 '+progress+'%':note||'仅另存视频，原图与暂存稿保留。')}</div>
  </section>
}
