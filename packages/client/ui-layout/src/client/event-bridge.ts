import type { Ticket } from './event-reconnect.ts'
import type { VisualShot } from './event-visual.ts'
type Clip={ file:File|Ticket;start:number;end:number;picture?:{ file:File|Ticket;start:number;duration:number } }
type Format='mp4'|'wav'|'mp3'
type Range={ id:string;start:number;end:number }
export type SpeakerHint={ cueId:string;speaker:string }
export type ChannelHint={ cueId:string;side:'left'|'right' }
type Bridge={
  inspect(file:File,requestId?:string):Promise<{ duration:number;video:boolean;audio:boolean;silences:{ start:number;end:number }[] }>
  transcribe(file:File|Ticket,requestId?:string):Promise<string>
  scenes(file:File|Ticket,requestId?:string):Promise<number[]>
  visual(file:File|Ticket,requestId?:string):Promise<VisualShot[]>
  frame?(file:File|Ticket,time:number):Promise<Uint8Array<ArrayBuffer>>
  align(file:File|Ticket,rttm:string,cues:Range[],requestId?:string):Promise<SpeakerHint[]>
  channels(file:File|Ticket,cues:Range[],requestId?:string):Promise<ChannelHint[]>
  render(clips:Clip[],format:Format,requestId?:string):Promise<Uint8Array<ArrayBuffer>>
  cancel?(requestId:string):Promise<boolean>
}
function service(){
  const service=(window as Window & { alcaEvent?:Bridge }).alcaEvent
  if(!service)throw Error('请在新版 Alca 桌面端打开活动制作台。')
  return service
}
export async function inspect(file:File,requestId?:string){
  const api=service()
  return requestId?api.inspect(file,requestId):api.inspect(file)
}
export async function transcribe(file:File|Ticket,requestId?:string){
  const api=service()
  return requestId?api.transcribe(file,requestId):api.transcribe(file)
}
export async function scenes(file:File|Ticket,requestId?:string){
  const api=service()
  return requestId?api.scenes(file,requestId):api.scenes(file)
}
export async function visual(file:File|Ticket,requestId?:string){
  const api=service()
  return requestId?api.visual(file,requestId):api.visual(file)
}
/** Reports whether the desktop bridge exposes the local frame extraction operation. */
export function frameAvailable(){
  const api=(window as Window & { alcaEvent?:Bridge }).alcaEvent
  return typeof api?.frame==='function'
}
/**
 * Extracts one bounded JPEG frame through the desktop frame operation.
 * @param file - Fresh File or restored desktop Ticket.
 * @param time - Source time in seconds.
 * @returns JPEG bytes extracted by the local desktop operation.
 */
export async function frame(file:File|Ticket,time:number):Promise<Uint8Array<ArrayBuffer>>{
  const api=service()
  if(typeof api.frame!=='function')throw Error('当前桌面端不支持原片取帧，请重新关联原片或更新桌面端。')
  return await api.frame(file,time)
}
export async function align(file:File|Ticket,rttm:string,cues:Range[],requestId?:string){
  const api=service()
  return requestId?api.align(file,rttm,cues,requestId):api.align(file,rttm,cues)
}
export async function channels(file:File|Ticket,cues:Range[],requestId?:string){
  const api=service()
  return requestId?api.channels(file,cues,requestId):api.channels(file,cues)
}
export async function render(clips:Clip[],format:Format,requestId?:string){
  const api=service()
  const data=requestId?await api.render(clips,format,requestId):await api.render(clips,format)
  const type={ mp4:'video/mp4',mp3:'audio/mpeg',wav:'audio/wav' }[format]
  return { name:'活动选段.'+format,url:URL.createObjectURL(new Blob([data],{ type })) }
}
/**
 * Asks the desktop host to abort one in-flight event request.
 * @param requestId - Identifier supplied with the original bridge operation.
 * @returns Whether the host found and aborted a matching request.
 */
export async function cancel(requestId:string):Promise<boolean>{
  const api=(window as Window & { alcaEvent?:Bridge }).alcaEvent
  if(typeof api?.cancel!=='function')return false
  try{
    return await api.cancel(requestId)
  }catch{
    return false
  }
}
