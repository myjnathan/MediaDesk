import type { Ticket } from './event-reconnect.ts'
import type { VisualShot } from './event-visual.ts'
type Clip={ file:File|Ticket;start:number;end:number;picture?:{ file:File|Ticket;start:number;duration:number } }
type Format='mp4'|'wav'|'mp3'
type Range={ id:string;start:number;end:number }
export type SpeakerHint={ cueId:string;speaker:string }
export type ChannelHint={ cueId:string;side:'left'|'right' }
/** Fresh File or restored desktop Ticket accepted by radio operations. */
export type RadioAudioFile=File|Ticket
/** One authorized source segment in source time. */
export type RadioSegmentInput={ file:RadioAudioFile;start:number;end:number }
/** Track volume, fade and mute fields accepted by radio operations. */
export type RadioTrackFields={ gainDb?:number;fadeInSec?:number;fadeOutSec?:number;muted?:boolean;locked?:boolean }
/** One track segment with mixer controls. */
export type RadioTrackInput=RadioSegmentInput&RadioTrackFields
/** Music is an authorized segment or a programmatic original direction. */
export type RadioMusicInput=RadioTrackInput|({ direction:'A'|'B'|'C' }&RadioTrackFields)
/** Preset style direction identifier. */
export type RadioStyleDirection='A'|'B'|'C'
/** One measured QC check row. */
export type RadioQcCheck={ id:string;label:string;ok:boolean;actual:string;expected:string;message:string }
/** Measured technical metrics from the real mixed file. */
export type RadioQcMetrics={
  codec:string
  format?:string
  sampleRate:number
  channels:number
  bitsPerSample:number
  bitRate:number
  duration:number
  integratedLufs:number|null
  truePeakDbtp:number|null
  lra:number|null
  vocalClarityDb:number|null
  silent:boolean
  pumpingDetected:boolean
  pumpingEvents:number
}
/** Measured QC report with real spectrum PNG bytes. */
export type RadioQcResult={
  metrics:RadioQcMetrics
  checks:RadioQcCheck[]
  spectrumPng:Uint8Array<ArrayBuffer>
  passed:boolean
  warnings:string[]
  disclaimer:string
}
/** De-identified reference style features without audio samples. */
export type RadioStyleProfile={
  lowRatio:number
  midRatio:number
  highRatio:number
  silenceRatio:number
  lra:number|null
  dynamicRange:number|null
  truePeakDbtp:number|null
  duration:number
  suggestedLabel:string
  suggestions:string[]
  bands:{ low:{ db:number;ratio:number };mid:{ db:number;ratio:number };high:{ db:number;ratio:number } }
  disclaimer:string
}
/** Preview synthesis request. */
export type RadioPreviewSpec={
  direction:RadioStyleDirection
  durationSec:number
  cutPointsSec?:number[]
  withVoice?:boolean
  voiceClip?:RadioSegmentInput
}
/** Numeric style profile accepted by the mixer. */
export type RadioStyleProfileNumbers={ lowRatio:number;midRatio:number;highRatio:number;silenceRatio:number;lra:number|null }
/** Full radio program mix request. */
export type RadioMixSpec={ clips:RadioSegmentInput[];host?:RadioTrackInput;ambience?:RadioTrackInput;music?:RadioMusicInput;interviewTrack?:RadioTrackFields;processing:'raw'|'broadcast_ref';format:'wav'|'mp3';styleProfile?:RadioStyleProfileNumbers|null }
/** Mixed program bytes, measured QC and honest host status. */
export type RadioMixResult={ audio:Uint8Array<ArrayBuffer>;qc:RadioQcResult;hostStatus:'present'|'missing_host_recording';disclaimer:string;format?:'wav'|'mp3' }
type Bridge={
  inspect(file:File,requestId?:string):Promise<{ duration:number;video:boolean;audio:boolean;silences:{ start:number;end:number }[] }>
  transcribe(file:File|Ticket,requestId?:string):Promise<string>
  scenes(file:File|Ticket,requestId?:string):Promise<number[]>
  visual(file:File|Ticket,requestId?:string):Promise<VisualShot[]>
  frame?(file:File|Ticket,time:number):Promise<Uint8Array<ArrayBuffer>>
  align(file:File|Ticket,rttm:string,cues:Range[],requestId?:string):Promise<SpeakerHint[]>
  channels(file:File|Ticket,cues:Range[],requestId?:string):Promise<ChannelHint[]>
  render(clips:Clip[],format:Format,requestId?:string):Promise<Uint8Array<ArrayBuffer>>
  radioQc?(file:RadioAudioFile,expectFormat?:'any'|'wav'|'mp3',requestId?:string):Promise<RadioQcResult>
  radioStyle?(file:RadioAudioFile,requestId?:string):Promise<RadioStyleProfile>
  radioPreview?(spec:RadioPreviewSpec,requestId?:string):Promise<Uint8Array<ArrayBuffer>>
  radioMix?(spec:RadioMixSpec,requestId?:string):Promise<RadioMixResult>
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

/**
 * Measures one authorized audio file through the desktop radio QC operation.
 * @param file - Fresh File or restored Ticket.
 * @param expectFormat - Export format expectation.
 * @param requestId - Optional cancellation id.
 * @returns Measured QC report with real spectrum PNG.
 */
export async function radioQc(file:RadioAudioFile,expectFormat:'any'|'wav'|'mp3'='any',requestId?:string):Promise<RadioQcResult>{
  const api=service()
  if(typeof api.radioQc!=='function')throw Error('当前桌面端不支持广播质检，请更新桌面端。')
  return requestId?api.radioQc(file,expectFormat,requestId):api.radioQc(file,expectFormat)
}
/**
 * Extracts de-identified reference style features through the desktop bridge.
 * @param file - Fresh File or restored Ticket.
 * @param requestId - Optional cancellation id.
 * @returns Numeric band, silence and dynamic features without audio samples.
 */
export async function radioStyle(file:RadioAudioFile,requestId?:string):Promise<RadioStyleProfile>{
  const api=service()
  if(typeof api.radioStyle!=='function')throw Error('当前桌面端不支持参考风格分析，请更新桌面端。')
  return requestId?api.radioStyle(file,requestId):api.radioStyle(file)
}
/**
 * Synthesizes one original blind preview WAV through the desktop bridge.
 * @param spec - Direction, duration, cut points and optional voice comparison.
 * @param requestId - Optional cancellation id.
 * @returns 48 kHz WAV bytes.
 */
export async function radioPreview(spec:RadioPreviewSpec,requestId?:string):Promise<Uint8Array<ArrayBuffer>>{
  const api=service()
  if(typeof api.radioPreview!=='function')throw Error('当前桌面端不支持盲听试听，请更新桌面端。')
  return requestId?api.radioPreview(spec,requestId):api.radioPreview(spec)
}
/**
 * Mixes and measures a full radio program through the desktop bridge.
 * @param spec - Clips, tracks, processing mode and export format.
 * @param requestId - Optional cancellation id.
 * @returns Output bytes, measured QC, host status and disclaimer.
 */
export async function radioMix(spec:RadioMixSpec,requestId?:string):Promise<RadioMixResult>{
  const api=service()
  if(typeof api.radioMix!=='function')throw Error('当前桌面端不支持广播节目混音，请更新桌面端。')
  return requestId?api.radioMix(spec,requestId):api.radioMix(spec)
}
