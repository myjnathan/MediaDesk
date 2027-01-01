import { useLayoutEffect,useRef,useState } from 'react'
import type { AppFrameProps } from './AppFrame.tsx'
import type { Copy } from './studio-store.ts'
import { inspectMedia } from './media-audit.ts'
import { assess,outline,route } from './mission-plan.ts'
import ui from './Production.module.css'

type Props={ group:string; layout:AppFrameProps; scope:string; text:Copy; files:string[]; disabled:boolean; channel:string }
type Run={ base:string; brief:string; done:string[] }
function restore(key:string,base:string,count:number){
  const raw=localStorage.getItem(key)
  if(!raw)return
  try{
    const item=JSON.parse(raw) as Run|null
    if(!item||item.base!==base||typeof item.brief!=='string'||item.brief.length>600)return
    if(!Array.isArray(item.done)||item.done.some(v=>typeof v!=='string'||!v||v.length>512))return
    if(item.done.length>count)return
    return item
  }catch{return undefined}
}

export function Mission({ group,layout,scope,text,files,disabled,channel }:Props){
  const key='alca.run.1.'+scope
  const base=JSON.stringify([text.title,text.body,text.tags,files])
  const [run,set]=useState<Run|undefined>(()=>{
    try{return restore(key,base,files.length)}catch{return undefined}
  })
  const [brief,write]=useState(run?.brief??'')
  const [notice,report]=useState('')
  const [busy,wait]=useState(false)
  const title=useRef<HTMLElement>(null)
  const pending=useRef<AbortController|undefined>(undefined)
  function stop(){
    pending.current?.abort()
    pending.current=undefined
    wait(false)
  }
  useLayoutEffect(()=>{
    if(disabled)stop()
    const sync=(event:StorageEvent)=>{
      if(event.key!==key&&event.key!==null)return
      stop()
      try{
        const next=restore(key,base,files.length)
        set(next)
        if(next)write(next.brief)
        report('委托已在其他窗口变化，进度已刷新。')
      }catch{set(undefined);report('无法读取进度，请检查本机存储。')}
    }
    window.addEventListener('storage',sync)
    return ()=>{pending.current?.abort();window.removeEventListener('storage',sync)}
  },[base,disabled,files.length,key])
  const task=brief.trim()||text.title.trim()
  const ready=run&&run.done.length===files.length
  async function start(){
    if(!task||disabled||pending.current)return
    title.current?.focus({ preventScroll:true })
    const controller=new AbortController()
    pending.current=controller
    wait(true)
    report('')
    try{
      let raw=localStorage.getItem(key)
      const prior=restore(key,base,files.length)
      if(JSON.stringify(prior)!==JSON.stringify(run))throw Error()
      const save=(done:string[])=>{
        controller.signal.throwIfAborted()
        if(raw!==localStorage.getItem(key))throw Error()
        const next={ base,brief,done }
        raw=JSON.stringify(next)
        localStorage.setItem(key,raw)
        set(next)
      }
      let done=run?.done??[]
      save(done)
      for(let i=done.length;i<files.length;i++){
        const findings=await inspectMedia(files.slice(i,i+1),controller.signal)
        if(controller.signal.aborted)return
        if(findings.some(f=>f.message.includes('无法核验'))){
          report('第 '+String(i+1)+' 份素材无法核验，请修复文件后继续。')
          return
        }
        done=[...done,findings.map(f=>f.message).join('，')||'已抽检']
        save(done)
      }
    }catch{
      if(!controller.signal.aborted)report('断点不可用，请检查本地空间或其他窗口的修改。')
    }finally{if(pending.current===controller)stop()}
  }
  function clear(){
    title.current?.focus({ preventScroll:true })
    stop()
    try{
      if(JSON.stringify(restore(key,base,files.length))!==JSON.stringify(run))throw Error()
      localStorage.removeItem(key)
      set(undefined);report('已清除本次委托断点，原稿保留。')
    }catch{report('断点已变化，请重新打开。')}
  }
  const detail=run?[channel+' · '+route(task),task,assess(text,files).join('，')||'文案与素材齐备',
    ...run.done.map((v,i)=>'素材 '+String(i+1)+' · '+v),...outline(text,task,files.length)].join('\n'):''
  const [expanded,expand]=useState(false)
  return <details name={group} onToggle={e=>expand(e.currentTarget.open)} className={ui.panel}>
    <summary onClick={()=>expand(true)} ref={title}>执行委托{run&&(ready?' · 已整理':' · '+String(run.done.length)+' / '+String(files.length))}</summary>
    {expanded&&<div className={ui.stack}>
      <input aria-label="制作要求" placeholder="写下制作要求，留空沿用标题" maxLength={600} value={brief}
        disabled={disabled||!!run||busy} onChange={(e)=>{ write(e.target.value) }}/>
      {brief.length>=600&&<small role="status">制作要求已到 600 字符上限，请核对末尾。</small>}
      <small>本地检查文案和素材，编排制作步骤。断点保存在此设备，改稿后重新执行。</small>
      {run&&<div className={ui.box} style={{ whiteSpace:'pre-line' }}>{detail}</div>}
      {busy&&<progress aria-label="素材检查" max={files.length||1} value={run?.done.length??0}/>}
      <div className={ui.row}>
        {!ready&&!busy&&<button className={ui.primary} type="button" disabled={!task||disabled}
          onClick={()=>void start()}>{run?'继续检查':'开始整理'}</button>}
        {busy&&<button type="button" onClick={()=>{title.current?.focus({ preventScroll:true });stop();report('已暂停，保留已检查的素材。')}}>暂停</button>}
        {ready&&!disabled&&layout.renderSlot('shell.prompt',{ label:'交给小雀续做',prompt:detail+'\n仅处理当前稿，先核对版本，不发布。',
          completed:(ok)=>{ report(ok?'已加入对话草稿，发送后执行。':'加入失败，请重试。') } })}
        {run&&<button type="button" disabled={disabled} onClick={clear}>清除断点</button>}
      </div>
      {notice&&<small role="status">{notice}</small>}
    </div>}
  </details>
}
