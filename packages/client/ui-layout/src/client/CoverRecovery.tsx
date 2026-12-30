import type { StudioResult } from './studio-contract.ts'
import { useImperativeHandle, type Ref, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { originalCover, rewriteCard } from './card-edit.ts'
import { useStudioEvent } from './useStudioEvent.ts'

import type { Note } from './draft-journal.ts'

// A request to bring back one missing cover is never a request to delete or recreate a work.
const recoveryWords = /(?:找回|恢复|补回)(?:原来的?|原)?(?:首图|封面)|(?:封面|首图)(?:找回|恢复|补回)/u
function recoveryCommand(value:unknown) {
  if(typeof value!=='string')return
  const match=new RegExp(
    String.raw`^(?:请)?(?:帮我)?(?:(?:找回|恢复|补回)(?:原来的?|原)?封面|把封面找回来)`+
    String.raw`(?:[，, ]?(?:并)?(?:把|将)[“「"]([^\r\n“”「」"]{1,24})[”」"](?:改成|改为|换成)[“「"]([^\r\n“”「」"]{1,24})[”」"])?[。！!]?$`,'u').exec(value)
  if(!match||match[1]&&(!match[1].trim()||!match[2]?.trim()||match[1]===match[2]))return
  return { from:match[1],to:match[2] }
}

const file=/^MediaDesk-[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}\.png$/
function canRecover(base:Props['original'],note:Note|undefined){
  const a=base?.media,b=note?.media
  return !!base?.id && Number.isInteger(base.version) && base.version>=1 && !!base.channel &&
  note?.id===base.id && note.base===base.id && note.kind==='current' &&
  note.version===base.version && note.channel===base.channel &&
  Array.isArray(a)&&a.length>=2&&a.length<=12&&new Set(a).size===a.length&&
  Array.from(a).every(name=>typeof name==='string'&&file.test(name))&&
  Array.isArray(b)&&a.length===b.length+1&&a.slice(1).every((name,i)=>name===b[i])
}

export type RestorePort = {
  dispatch:(args:Record<string,unknown>,result?:StudioResult)=>StudioResult|undefined
}
type Props = {
  port:Ref<RestorePort>
  toolRevision:string
  original:{ id:string;channel:string;version:number;media:string[]|undefined }
  note:Note|undefined
  files:string[]
  revision:string
  position:number
  disabled:boolean
  current:()=>boolean
  write:(files:string[],index:number)=>void
}
type Source = Awaited<ReturnType<typeof originalCover>>
type History = {
  prior:string[]
  next:string[]
  position:number
  active:boolean
  hash:string
  proof?:undefined|{ revision:string;original:string;file:string;from:string;to:string }
}
const same = (a:string[],b:string[]) => a.length===b.length && a.every((name,i)=>name===b[i])
const fail = '未能找回封面，当前暂存稿已保留。'
const retry = '输入或选择已变化，本次没有替换。'
export function CoverRecovery(p:Props) {
  const [source,setSource] = useState<Source>()
  const [title,setTitle] = useState('')
  const [error,feedback] = useState('')
  const [busy,pending] = useState(false)
  const [composing,compose] = useState(false)
  const [history,remember] = useState<History>()
  const alive = useRef(false), ticket = useRef(0), locked = useRef(false)
  const count = p.original.media?.length ?? 0
  const file = p.original.media?.[0]
  const missing = canRecover(p.original,p.note) && !!p.note?.media && same(p.files,p.note.media)
  const present = history && same(p.files,history.active ? history.next : history.prior)
  const latest = useStudioEvent(()=>p)
  useLayoutEffect(()=>{
    alive.current = true
    return ()=>{alive.current=false;ticket.current++}
  },[])
  useLayoutEffect(()=>{
    if (history && !present) remember(undefined)
  },[history,present])
  useEffect(()=>{
    if (!missing || !file || source) return
    let current = true
    originalCover(file,count).then((value)=>{
      if (!current) return
      setSource(value);setTitle(value.title);feedback('')
    }).catch(()=>{if(current)feedback('无法核实原封面。请从原版本核对图片。')})
    return ()=>{current=false}
  },[missing,file,count,source])

  const next = title.trim()
  const valid = next.length>0 && next.length<=24 && !/[\u0000-\u001f]/u.test(next)
  const disabled = busy || p.disabled || composing
  const apply = async (move?:History, toolTitle?:string)=>{
    if (!file) return
    const target = toolTitle ?? next
    if (!alive.current || locked.current || disabled || !source || (!move && !valid)) return
    locked.current = true
    const seq = ++ticket.current
    pending(true);feedback('')
    const check = ()=>{
      const live=latest()
      if (!alive.current || seq!==ticket.current || live.revision!==p.revision || live.disabled ||
          !same(live.files,p.files) || !live.current()) throw Error('stale')
      return live
    }
    try {
      check()
      const verified = await originalCover(file,count)
      if (verified.hash!==source.hash) throw Error()
      check()
      if (move) {
        const cover=move.next[0]
        if(!cover)throw Error('无法恢复缺失的封面')
        const restored = await originalCover(cover,count)
        if (restored.hash!==move.hash) throw Error()
        check().write(move.active ? move.prior : move.next,move.active ? move.position : 0)
        remember({ ...move,active:!move.active })
      } else {
        const name = target===verified.title ? file : await rewriteCard(verified.original,{
          from:verified.title,to:target,title:true,body:false,source:null,
        },0,count)
        check()
        if (p.files.includes(name)) throw Error()
        const result = await originalCover(name,count)
        if (result.title!==target) throw Error()
        const files = [name,...p.files]
        check().write(files,0)
        remember({ prior:[...p.files],next:files,position:p.position,active:true,hash:result.hash,
          proof:toolTitle ? { revision:p.toolRevision,original:file,file:name,from:source.title,to:target } : undefined })
      }
    } catch (e) {
      if (alive.current) feedback(e instanceof Error && e.message==='stale' ? retry : fail)
    } finally {
      locked.current=false
      if (alive.current) pending(false)
    }
  }
  useImperativeHandle(p.port,()=>({
    dispatch(args,result) {
      if (args.action==='get' && result?.ok) {
        const data=result.data as Record<string,unknown>
        if (busy || locked.current) return { ...result,data:{ ...data,status:'applying' } }
        if (data.status!=='ready') return result
        if (present && history?.active && history.proof && p.position===0) {
          return { ...result,data:{ ...data,restoration:history.proof } }
        }
        if (source && missing && !disabled && !error && title===source.title) {
          return { ...result,data:{ ...data,recovery:{ original:file,title:source.title,count } } }
        }
        return result
      }
      if (args.action!=='update') return
      if (busy || locked.current) return { ok:false,code:'busy',message:'正在找回封面，请先核对结果。' }
      if (typeof args.instruction!=='string'||!recoveryWords.test(args.instruction)) return
      const cmd=recoveryCommand(args.instruction)
      if (!cmd || !source || !missing || disabled || error || composing || !valid || !p.current() ||
          cmd.from && cmd.from!==source.title || title!==source.title || args.id!==p.original.id ||
          args.revision!==p.toolRevision || args.mediaId!==file || Object.keys(args).length!==6) {
        return { ok:false,code:'conflict',message:'无法核实封面或本页已更改，已保留当前稿。' }
      }
      void apply(undefined,cmd.to || source.title)
      return { ok:true,message:'正在核对原封面。',data:{ status:'applying',mediaId:file } }
    },
  }))
  if ((!missing && !present) || !file) return null
  return <section aria-label="找回封面" style={{ background:'#f0f5fd',borderRadius:12,padding:'12px 14px',margin:'8px 0',display:'grid',gap:8,fontSize:13,color:'#1b3859' }}>
    <strong>{present && history?.active ? '已找回第 1 张 · 仅暂存' : '原版 '+count+' 张 · 暂存缺少封面'}</strong>
    {missing && source && <>
      <label>原封面标题
        <input aria-label="原封面标题" value={title} style={{ boxSizing:'border-box',width:'100%',padding:'7px 8px',marginTop:4,borderRadius:6,background:'white',color:'#13274a',border:'1px solid #d1ddec' }}
          onChange={(e)=>{ticket.current++;setTitle(e.target.value);feedback('')}}
          onCompositionStart={()=>{ticket.current++;compose(true)}}
          onCompositionEnd={()=>compose(false)}
          onKeyDown={(e)=>{if(e.key==='Enter' && !e.nativeEvent.isComposing){e.preventDefault();void apply()}}}/>
      </label>
      {!valid && <span>请填写 1 至 24 个字。</span>}
      <button type="button" disabled={disabled || !valid} onClick={()=>void apply()}
        style={{ padding:8,background:'#155ecc',borderRadius:8,color:'white',opacity:(disabled||!valid) ? 0.5 : 1 }}>
        {next===source.title ? '找回封面' : '找回封面并改字'}
      </button>
    </>}
    {present && history && <button type="button" disabled={disabled} onClick={()=>void apply(history)}>{history.active?'撤销找回':'重做找回'}</button>}
    <span role="status">{busy ? '正在核对封面…' : error}</span>
  </section>
}
