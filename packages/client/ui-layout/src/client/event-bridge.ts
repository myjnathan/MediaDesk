import type { Ticket } from './event-reconnect.ts'
import type { VisualShot } from './event-visual.ts'
type Clip={ file:File|Ticket;start:number;end:number;picture?:{ file:File|Ticket;start:number;duration:number } }
type Format='mp4'|'wav'|'mp3'
type Range={ id:string;start:number;end:number }
export type SpeakerHint={ cueId:string;speaker:string }
export type ChannelHint={ cueId:string;side:'left'|'right' }
type Bridge={
  inspect(file:File):Promise<{ duration:number;video:boolean;audio:boolean;silences:{ start:number;end:number }[] }>
  transcribe(file:File|Ticket):Promise<string>
  scenes(file:File|Ticket):Promise<number[]>
  visual(file:File|Ticket):Promise<VisualShot[]>
  frame?(file:File|Ticket,time:number):Promise<Uint8Array<ArrayBuffer>>
  align(file:File|Ticket,rttm:string,cues:Range[]):Promise<SpeakerHint[]>
  channels(file:File|Ticket,cues:Range[]):Promise<ChannelHint[]>
  render(clips:Clip[],format:Format):Promise<Uint8Array<ArrayBuffer>>
}
function service(){
  const service=(window as Window & { alcaEvent?:Bridge }).alcaEvent
  if(!service)throw Error('请在新版 Alca 桌面端打开活动制作台。')
  return service
}
export async function inspect(file:File){return service().inspect(file)}
export async function transcribe(file:File|Ticket){return service().transcribe(file)}
export async function scenes(file:File|Ticket){return service().scenes(file)}
export async function visual(file:File|Ticket){return service().visual(file)}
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
  const send=api.frame
  if(typeof send!=='function')throw Error('当前桌面端不支持原片取帧，请重新关联原片或更新桌面端。')
  return await send(file,time)
}
export async function align(file:File|Ticket,rttm:string,cues:Range[]){return service().align(file,rttm,cues)}
export async function channels(file:File|Ticket,cues:Range[]){return service().channels(file,cues)}
export async function render(clips:Clip[],format:Format){
  const data=await service().render(clips,format)
  const type={ mp4:'video/mp4',mp3:'audio/mpeg',wav:'audio/wav' }[format]
  return { name:'活动选段.'+format,url:URL.createObjectURL(new Blob([data],{ type })) }
}
