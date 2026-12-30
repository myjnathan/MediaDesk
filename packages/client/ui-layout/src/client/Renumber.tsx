import { useLayoutEffect,useState,useRef } from 'react'
import { CardFailure,MissingCardSet,cardSet,reprint,verifyCards } from './card-edit.ts'
import { useStudioEvent } from './useStudioEvent.ts'
import type { StudioResult } from './studio-contract.ts'
function renumberPage(value:unknown) {
  if(typeof value!=='string'||value.length>100)return
  const m=/^(?:请)?(?:帮我)?(?:直接)?(?:删除|移除|去掉|删掉)第([一二两三四五六七八九十0-9]{1,2})[张页](?:图片|图|配图|知识卡|卡片)?[，,、]?(?:然后|并且|并)?(?:(?:剩下|其他|其余|后面|其它)(?:的)?(?:图片|卡片|页)?)?(?:(?:重新|顺延|重排|更新)(?:编号|页码)|(?:编号|页码)(?:也|都)?(?:重新编排|重新排|改|修改|顺延|更新|重排)(?:一下)?)(?:啊|吧)?[。！!]?$/u.exec(value.replace(/[ \u3000]/g,''))
  if(!m)return
  const token=m[1]??''
  const n=/^\d+$/.test(token)?Number(token):['零','一','二','三','四','五','六','七','八','九','十','十一','十二'].indexOf(token.replace('两','二'))
  if(n>=1&&n<=12)return n
}

type Props = {
  files:string[]
  position:number
  id:string
  scope:string
  revision:string
  enabled:boolean
  current:()=>boolean
  write:(files:string[],index:number)=>void
}
type Batch = Awaited<ReturnType<typeof reprint>> & {
  scope:string
  revision:string
  page:number
  position:number
  active:boolean
}
const names=(rows:Batch['prior'])=>rows.map(v=>v.name)
const shown=(p:Props,b:Batch)=>p.scope===b.scope&&JSON.stringify(p.files)===JSON.stringify(names(b.active?b.next:b.prior))
const failed='未完成重排，原稿已保留。请检查这组知识卡的来源和本机空间。'
const interrupted='重排已停止，保留当前编辑。'
export function useRenumber(p:Props) {
  const [history,save]=useState<Batch>()
  const [message,report]=useState('')
  const [busy,setBusy]=useState(false)
  const latest=useStudioEvent(()=>p)
  const lock=useRef<object|undefined>(undefined)
  const error=useRef('')
  const applied=history&&shown(p,history)?history:undefined
  useLayoutEffect(()=>{
    save(undefined)
    report('')
    setBusy(false)
    error.current=''
    return ()=>{lock.current=undefined}
  },[p.scope])
  useLayoutEffect(()=>{
    if(history&&!applied)save(undefined)
    if(!lock.current){error.current='';report('')}
  },[p.revision,history,applied])
  const cancel=()=>{
    lock.current=undefined
    error.current=interrupted
    setBusy(false)
    report(interrupted)
  }
  async function run(page:number,existing?:Batch,set?:ReturnType<typeof cardSet>){
    if(lock.current||!p.enabled||!p.current())return
    const token={}
    const started=Date.now()
    lock.current=token
    setBusy(true)
    error.current=''
    report(existing?'正在核对图片…':'正在核对原始知识卡…')
    const guard=()=>{
      const now=latest()
      if(lock.current!==token||now.scope!==p.scope||!now.enabled||now.revision!==p.revision||
         !p.current()||!now.current()||Date.now()-started>15000)throw Error(interrupted)
    }
    try{
      let b:Batch
      if(existing){
        await verifyCards([...existing.prior,...existing.next],guard)
        b={ ...existing,active:!existing.active }
      }else{
        const total=set?.count??p.files.length-1
        const images=await reprint(p.files,page,guard,i=>report('重排知识卡 '+i+' / '+total),set)
        b={ ...images,page,scope:p.scope,position:p.position,revision:p.revision,active:true }
      }
      guard()
      const index=page>0&&b.position>=page?b.position-1:b.position
      latest().write(names(b.active?b.next:b.prior),b.active?Math.min(index,b.next.length-1):b.position)
      save(b)
      report('')
    }catch(e){
      if(lock.current===token){
        error.current=e instanceof Error&&e.message===interrupted?interrupted:failed
        if(e instanceof MissingCardSet)error.current=e.message
        report(error.current)
      }
    }finally{
      if(lock.current===token){lock.current=undefined;setBusy(false)}
    }
  }
  function dispatch(a:Record<string,unknown>):StudioResult|undefined{
    if(a.action==='get')return
    if(lock.current)return { ok:false,code:'busy',message:'正在重排知识卡，请勿重复操作。' }
    if(a.action!=='update')return
    let set:ReturnType<typeof cardSet>
    try { set=cardSet(a.instruction) } catch (error) {
      return { ok:false,code:'invalid',message:error instanceof CardFailure?error.message:failed }
    }
    const page=set?0:renumberPage(a.instruction)
    if(page===undefined)return
    const target=page||1
    if(Object.keys(a).length!==6||a.id!==p.id||a.revision!==p.revision||!p.enabled||!p.current()||
       (!set&&p.files.length<2)||target>p.files.length||a.mediaId!==p.files[target-1])return { ok:false,code:'conflict',message:interrupted }
    void run(page,undefined,set)
    return { ok:true,message:'正在重排知识卡。',data:{ status:'applying',mediaId:a.mediaId,selected:target } }
  }
  function read(){
    if(lock.current)return { status:'applying',message:'正在重排，保留原稿直至完成。' }
    if(error.current)return { status:'error',message:error.current,renumberFailed:p.enabled }
    if(applied?.active)return { renumbered:{ revision:applied.revision,page:applied.page,
      before:names(applied.prior),after:names(applied.next) } }
    return {}
  }
  let summary=''
  if(applied){
    summary='已恢复原来的 '+applied.prior.length+' 张'
    if(applied.active&&applied.page===0)summary='已整组替换 '+applied.next.length+' 张知识卡'
    if(applied.active&&applied.page>0)summary='已移除第 '+applied.page+' 张，已更新 '+applied.next.length+' 张页码'
  }
  const controls=busy?<div role="status" className="alca-pages">{message} <button type="button" onClick={cancel}>取消重排</button></div>:
    <>{message&&<div data-alert="true" role="status" className="alca-pages">{message} <button type="button" onClick={()=>{error.current='';report('')}}>关闭</button></div>}
      {applied&&<div role="status" className="alca-pages">{summary}
        {' '}<button type="button" disabled={!p.enabled} onClick={()=>void run(applied.page,applied)}>{applied.active?'撤销重排':'重做重排'}</button></div>}</>
  return { dispatch,read,controls,busy }
}
