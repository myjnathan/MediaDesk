import { useLayoutEffect,useState,useRef } from 'react'
import { readCopy } from './studio-media.ts'
import { finish } from './finish-photo.ts'
import css from './Production.module.css'

type Props={ before:string; file:string; running:boolean; apply:(next:string)=>void }
export function PhotoCompare({ before,file,running,apply }:Props){
  const [urls,show]=useState<string[]>([])
  const [split,move]=useState(50)
  const [light,set]=useState(0)
  const [busy,wait]=useState(false)
  const [issue,warn]=useState('')
  const ref=useRef<AbortController|undefined>(undefined)
  useLayoutEffect(()=>{
    const task=new AbortController()
    const owned:string[]=[]
    show([]);warn('')
    void Promise.all([before,file].map(readCopy)).then(async (images)=>{
      task.signal.throwIfAborted()
      for(const image of images){
        const url=URL.createObjectURL(image)
        owned.push(url)
        const preview=new Image()
        preview.src=url
        await preview.decode()
        task.signal.throwIfAborted()
      }
      show(owned)
    }).catch(()=>{if(!task.signal.aborted)warn('对照图读取失败，请检查本机副本。')})
    return ()=>{task.abort();owned.forEach((url)=>{ URL.revokeObjectURL(url) })}
  },[before,file])
  useLayoutEffect(()=>{wait(false);return ()=>ref.current?.abort()},[running,file])
  async function save(){
    if(busy||running||!light)return
    const task=new AbortController()
    ref.current=task
    wait(true)
    try{
      const next=await finish(file,light,task.signal)
      if(!task.signal.aborted)apply(next)
    }catch{if(!task.signal.aborted)warn('未能调整亮度，保留现有照片。')}
    finally{if(!task.signal.aborted)wait(false)}
  }
  return <div className={css.stack} style={{ width:'100%' }}>
    {urls.length===2&&<>
      <small>左侧为上一步，右侧为当前效果</small>
      <div style={{ position:'relative',overflow:'hidden',borderRadius:12,justifySelf:'center',maxWidth:'100%' }}>
        <img src={urls[1]} alt="当前效果" style={{ width:'auto',maxWidth:'100%',maxHeight:'19vh',display:'block',filter:'brightness('+String(100+light)+'%)' }}/>
        <img src={urls[0]} alt="上一步" style={{ position:'absolute',inset:0,width:'100%',height:'100%',objectFit:'contain',
          background:'var(--desk-paper)',clipPath:'inset(0 '+String(100-split)+'% 0 0)' }}/>
        <span style={{ position:'absolute',left:String(split)+'%',insetBlock:0,borderLeft:'2px solid white' }}/>
      </div>
      <input type="range" aria-label="对照位置" min={0} max={100} value={split} onChange={(e)=>{ move(e.target.valueAsNumber) }}/>
      <label>亮度 {light}%<input type="range" aria-label="副本亮度" min={-35} max={35} value={light}
        disabled={busy||running} onChange={(e)=>{ set(e.target.valueAsNumber) }}/></label>
      <button type="button" disabled={running||busy||!light} onClick={()=>void save()}>{busy?'调整中…':'在当前副本上应用'}</button>
    </>}
    {issue&&<small role="status">{issue}</small>}
  </div>
}
