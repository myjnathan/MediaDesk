import type { Ticket } from './event-reconnect.ts'
type Clip={ file:File|Ticket;start:number;end:number }
type Format='mp4'|'wav'|'mp3'
type Bridge={
  inspect(file:File):Promise<{ duration:number;video:boolean;audio:boolean;silences:{ start:number;end:number }[] }>
  transcribe(file:File|Ticket):Promise<string>
  scenes(file:File|Ticket):Promise<number[]>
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
export async function render(clips:Clip[],format:Format){
  const data=await service().render(clips,format)
  const type={ mp4:'video/mp4',mp3:'audio/mpeg',wav:'audio/wav' }[format]
  return { name:'活动选段.'+format,url:URL.createObjectURL(new Blob([data],{ type })) }
}
