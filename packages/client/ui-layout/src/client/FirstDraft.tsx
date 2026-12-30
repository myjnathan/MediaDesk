import { useLayoutEffect,useRef,useState } from 'react'
import { useStudioEvent } from './useStudioEvent.ts'
import { projectDraft } from './studio-actions.ts'
import type { StudioResult } from './studio-contract.ts'
import { renderCard } from './render-card.ts'
import { media } from './studio-media.ts'
import { cardDigest,rememberCard,verifyCards } from './card-edit.ts'

type Copy=NonNullable<ReturnType<typeof projectDraft>>
type Options={
  id:string
  ticket:string
  channel:string
  enabled:boolean
  token:string|null
  current:()=>boolean
  duplicate:(copy:Copy)=>boolean
  accept:(copy:Copy,files:string[])=>{ id:string;token:string|null }|undefined
  discard:()=>void
}
type Ticket={ editor:string;key:string }
export type StageDraft=(args:unknown,ticket:Ticket,active:()=>boolean)=>Promise<StudioResult>
const stopped='已停止排版，原稿未变。'
const changed='当前稿件或项目已变化，未覆盖你的编辑。'
const failed='无法完整核对配图，请检查本机空间。未提交部分稿件。'
const failure=(message:string)=>({ ok:false,code:'conflict',message })
export function useFirstDraft(p:Options) {
  const latest=useStudioEvent(()=>p)
  const [progress,show]=useState('')
  const [receipt,record]=useState<{ id:string;token:string|null }>()
  const lock=useRef<{ cancel:boolean }|null>(null)
  useLayoutEffect(()=>{
    const invalidate=()=>{if(lock.current)lock.current.cancel=true}
    window.addEventListener('mediadesk:projects-changed',invalidate)
    return ()=>{invalidate();window.removeEventListener('mediadesk:projects-changed',invalidate)}
  },[p.ticket,p.enabled])
  const stage:StageDraft=useStudioEvent(async (args:unknown,ticket:Ticket,active:()=>boolean)=>{
    const copy=projectDraft(args)
    if(!copy?.cards||!args||typeof args!=='object'||!('area' in args)||args.area!=='creation'||
       !('action' in args)||args.action!=='create'||'projectName' in args||lock.current||
       !p.enabled||copy.channel!==p.channel||ticket.editor!==p.id||ticket.key!==p.ticket)return failure(changed)
    if(p.duplicate(copy))return failure('暂存作品中已有同平台同标题的稿件，请打开原稿继续编辑。')
    const job={ cancel:false }
    lock.current=job
    const guard=()=>{
      const live=latest()
      if(job.cancel||!active()||lock.current!==job)throw Error(stopped)
      if(!live.enabled||live.ticket!==ticket.key||!live.current()||live.id!==ticket.editor)throw Error(changed)
    }
    const checkProject=async()=>{
      guard()
      const project=(window as Window & { mediaDeskProjects?:(message:object)=>Promise<{ ok:boolean }> }).mediaDeskProjects
      if(!project||(await project({ op:'active' })).ok!==true)throw Error(changed)
      guard()
    }
    try{
      show('正在准备首稿')
      await checkProject()
      const count=copy.cards.length
      const rows:{ name:string;hash:string }[]=[]
      for(const [index,text] of copy.cards.entries()){
        guard()
        show('正在排版 '+(index+1)+' / '+count)
        const image=await renderCard(text,index,count)
        const bytes=new Uint8Array(await image.arrayBuffer())
        const hash=await cardDigest(bytes.buffer)
        guard()
        const { file:name }=await media({ op:'image',bytes })
        if(!name||!/^MediaDesk-[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}\.png$/u.test(name)||rows.some(v=>v.name===name)){
          throw Error(failed)
        }
        guard()
        await rememberCard(image)
        rows.push({ name,hash })
      }
      show('正在核对 '+count+' 张配图')
      await verifyCards(rows,guard)
      await checkProject()
      const files=rows.map(v=>v.name)
      const note=latest().accept(copy,files)
      if(!note)return failure('未能暂存首稿，请核对本机存储。')
      record(note)
      return { ok:true,message:'已暂存首稿，可撤销。',data:{ id:note.id,status:'staged',media:files } }
    }catch(error){
      return failure(error instanceof Error&&[changed,stopped].includes(error.message)?error.message:failed)
    }finally{
      lock.current=null
      show('')
    }
  })
  const undo=receipt&&p.enabled&&receipt.id===p.id&&receipt.token===p.token
  const controls=progress?<div className="alca-first" role="status">{progress}
    <button type="button" onClick={()=>{if(lock.current)lock.current.cancel=true}}>取消排版</button>
  </div>:undo?<div className="alca-first" role="status">首稿已暂存
    <button type="button" onClick={()=>{if(p.current()&&!lock.current)p.discard()}}>撤销首稿</button>
  </div>:null
  return { stage,controls }
}
