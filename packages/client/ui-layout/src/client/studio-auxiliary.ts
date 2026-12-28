/** Project-local notes and reminders. All mutations are deferred until explicit confirmation. */
import { randomUUID } from '@deepseek-ai/dsh-util-crypto'
import { agendaSnapshot, type Plan } from './creator-plans.ts'
import { latest, readShelf, type Shelf } from './studio-store.ts'
import type { StudioChange, StudioInput, StudioResult } from './studio-contract.ts'

/** The author can remove and restore a note without touching the source file. */
export type ProjectNote = { id:string; title:string; body:string; revision:string; removed:boolean }
const notesKey = 'mediadesk.project-notes.v1'
const notesChanged = 'mediadesk-notes-changed'
const actions = { create:'新建',update:'修改',delete:'移除',restore:'恢复' }
const changed = '记录已经变化，请重新读取后再操作。'
const title = (value:unknown) => {
  if (typeof value !== 'string' || !value.trim() || /[\r\n]/.test(value) || value.trim().length > 120) throw Error('请填写不超过 120 字的单行标题。')
  return value.trim()
}
function text(value:unknown, limit:number) {
  if (typeof value !== 'string' || !value.trim() || value.length > limit) throw Error('请填写非空正文，最多 ' + limit + ' 字。')
  return value
}

function success(message:string,data:unknown):StudioResult { return { ok:true,message,data } }
function failure(message:string):StudioResult { return { ok:false,message,code:message===changed ? 'conflict' : 'invalid' } }

/** @param observer - A note collection observer. @returns Subscription cleanup. */
export function subscribeNotes(observer:()=>void) {
  window.addEventListener('storage',observer)
  window.addEventListener(notesChanged,observer)
  return ()=>{ window.removeEventListener('storage',observer); window.removeEventListener(notesChanged,observer) }
}

/** @returns Identity of this project's stored notes. */
export function notesStamp() {
  try { return localStorage.getItem(notesKey) } catch { return 'unavailable' }
}

/** @param raw - Exact value read for the view. @returns Public note fields only. */
export function readNotes(raw=notesStamp()):ProjectNote[] {
  if (raw === null) return []
  try {
    const stored=JSON.parse(raw) as ProjectNote[]
    if (!Array.isArray(stored) || new Set(stored.map(n=>n.id)).size!==stored.length) throw Error()
    return stored.map((note)=>{
      const { id,removed,revision }=note
      if (typeof id!=='string' || !id || typeof removed!=='boolean' || typeof revision!=='string' || !revision) throw Error()
      return { id,removed,revision,title:title(note.title),body:text(note.body,32000) }
    })
  } catch { throw Error('项目笔记无法读取，已保留原始数据。') }
}

function check(input:StudioInput,previous?:{ revision:string;removed:boolean }) {
  if (input.action==='create') {
    if (input.id!==undefined || input.revision!==undefined) throw Error('新建时请勿指定已有记录。')
    return
  }
  if (!previous) throw Error('当前项目中没有这条记录。')
  if (input.revision!==previous.revision) throw Error(changed)
  if (previous.removed !== (input.action==='restore')) throw Error(previous.removed?'记录已移除，请先恢复。':'记录尚未移除。')
}

function notes(input:StudioInput):StudioResult|StudioChange {
  const stamp=notesStamp()
  const notes=readNotes(stamp)
  const { action }=input
  if (action==='list') return success('本项目的文字笔记。',notes.map(({ id,title,revision,removed })=>({ id,title,revision,removed })))
  const previous=notes.find(n=>n.id===input.id)
  if (action==='get') return previous ? success('项目笔记。',previous) : failure('当前项目中没有这份笔记。')
  check(input,previous)
  const writing=action==='create' || action==='update'
  const row:ProjectNote={
    id:previous?.id ?? randomUUID(),revision:randomUUID(),removed:action==='delete',
    title:title(writing && input.title!==undefined ? input.title : previous?.title),
    body:text(writing && input.body!==undefined ? input.body : previous?.body,32000),
  }
  if (action==='update' && previous?.title===row.title && previous.body===row.body) throw Error('笔记没有改动。')
  const verb=actions[action]
  return {
    title:verb+'项目笔记《'+row.title+'》',
    detail:(previous?'原笔记《'+previous.title+'》\n'+previous.body+'\n\n':'')
      +(writing?'将保存\n'+row.body:row.removed?'只移到已移除，可恢复。':'恢复到本项目资料。'),
    commit:()=>{
      if (notesStamp()!==stamp) throw Error(changed)
      const raw=JSON.stringify([row,...notes.filter(n=>n.id!==row.id)])
      try { localStorage.setItem(notesKey,raw) } catch { throw Error('未能保存笔记，请检查本机存储空间。') }
      window.dispatchEvent(new Event(notesChanged))
      return success('已'+verb+'项目笔记。',row)
    },
  }
}

function instant(value:string) {
  if (typeof value!=='string' || !/^\d{4}-\d{2}-\d{2}(?:T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})?)?$/.test(value)) throw Error('计划时间请使用 ISO 日期或日期时间。')
  const day=value.slice(0,10)
  const at=Date.parse(value.length===10 ? day+'T09:00' : value)
  if (!Number.isFinite(at) || new Date(day).toISOString().slice(0,10)!==day) throw Error('计划时间无效。')
  return at
}

function describe(plan:Plan,removed:boolean,revision:string) {
  return { id:plan.id,title:plan.title,workId:plan.work,version:plan.version,
    revision,removed,done:plan.done,at:new Date(plan.at).toISOString() }
}

function tasks(input:StudioInput,shelf:Shelf):StudioResult|StudioChange {
  const agenda=agendaSnapshot()
  const { state:{ plans },removed,revision }=agenda
  const { action }=input
  if (action==='list') return success('本项目的任务。',[
    ...plans.map(row=>describe(row,false,revision)),...removed.map(row=>describe(row,true,revision)),
  ])
  const archived=removed.find(p=>p.id===input.id)
  const previous=archived ?? plans.find(p=>p.id===input.id)
  const current=previous && describe(previous,!!archived,revision)
  if (action==='get') return current ? success('任务详情。',{ ...current,body:previous?.body ?? '' }) : failure('当前项目中没有这条任务。')
  check(input,current)
  const writing=action==='create' || action==='update'
  const work=writing && input.workId!==undefined ? input.workId : previous?.work ?? shelf.current
  const target=shelf.works.find(item=>item.id===work)
  if (!target && action!=='delete') throw Error('关联作品不在当前项目，请重新指定作品。')
  if (input.done!==undefined && typeof input.done!=='boolean') throw Error('请明确任务是否完成。')
  const version=previous && (!writing || input.workId===undefined) ? previous.version : target && latest(target).version
  if (!version) throw Error('作品版本无效。')
  if (previous?.edition && (previous.work!==work || previous.version!==version)) throw Error('已有平台副本，请在运营日历中另行安排新版。')
  const row:Plan={
    ...(previous?.edition && { edition: previous.edition }),
    ...(previous?.recap !== undefined && { recap: previous.recap }),
    id:previous?.id ?? randomUUID(),work,version,
    title:title(writing && input.title!==undefined ? input.title : previous?.title),
    at:writing && input.at!==undefined ? instant(input.at) : previous?.at ?? Math.floor((Date.now()+3600000)/60000)*60000,
    done:writing && input.done!==undefined ? input.done : previous?.done ?? false,
  }
  const body=writing && input.body!==undefined ? input.body : previous?.body
  if (body!==undefined && body!=='') row.body=text(body,4000)
  if (writing && row.done && target && latest(target).version!==version) throw Error('作品已有新版本，请核对后重新关联。')
  if (action==='update' && previous && row.title===previous.title && row.at===previous.at && row.done===previous.done && row.work===previous.work && row.version===previous.version && row.body===previous.body) throw Error('任务没有改动。')
  const deleting=action==='delete'
  const verb=actions[action]
  const stamp=shelf.stamp
  const summary=(entry:Plan)=>[entry.title,entry.body,new Date(entry.at).toLocaleString('zh-CN'),entry.done?'已完成':'待办'].filter(Boolean).join(' · ')
  const detail=(action==='update' && previous?'原任务　'+summary(previous)+'\n修改为　':'')+summary(row)
    +'\n关联作品　'+(row.edition?.title ?? target?.revisions.find(item=>item.version===version)?.title ?? '原作品不可用')+' · 版本 '+version+(deleting?'\n可恢复移除，保留作品。':'')
  return { title:verb+'任务《'+row.title+'》',detail,commit:()=>{
    if (readShelf().stamp!==stamp) throw Error('作品已变化，请重新核对。')
    const rest=plans.filter(p=>p.id!==row.id)
    const entry=action==='restore' && archived ? archived : row
    const next=agenda.save({ plans: deleting ? rest : [entry, ...rest] })
    return success('已'+verb+'任务。',{ ...describe(row,deleting,next),body:row.body??'' })
  } }
}

/**
 * @param input - Host-approved scope and declarative action.
 * @param shelf - Work library of this profile at the start of review.
 * @returns A read result or an inert change requiring separate author approval.
 */
export function planAuxiliary(input:StudioInput,shelf:Shelf):StudioResult|StudioChange {
  try {
    if (!['list','get','create','update','delete','restore'].includes(input.action)) return failure('不支持此操作。')
    if (input.area==='materials') return notes(input)
    if (input.area==='tasks') return tasks(input,shelf)
    return failure('此操作只适用于资料和任务。')
  } catch (error) {return failure(error instanceof Error ? error.message : '未能读取，请核对当前项目。')}
}
