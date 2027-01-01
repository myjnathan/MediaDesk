import type { Ticket } from './event-reconnect.ts'
import type { VisualShot } from './event-visual.ts'
import type { CycleQueueResult } from './delegated-cycle.ts'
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
/** Output aspect ratio for professional timeline and code-video renders. */
export type ProAspect='16:9'|'9:16'
/** License policy status mirroring the desktop probe registry. */
export type ProLicenseStatus='allowed_adapter'|'blocked_commercial'|'opt_in_user_credentials_only'
/** One reviewed external ecosystem license entry. */
export type ProLicenseEntry={ id:string;name:string;license:string;status:ProLicenseStatus;note:string }
/** One local signed application probe row. */
export type ProAppProbe={ name:string;installed:boolean;path?:string }
/** One local CLI tool probe row. */
export type ProToolProbe={ name:string;installed:boolean;path?:string;version?:string }
/** Blender version, Metal device and EEVEE capability probe. */
export type ProBlenderProbe={
  installed:boolean
  path?:string
  version?:string
  metalDevices:string[]
  metalAvailable:boolean
  cyclesAvailable:boolean
  eeveeEngine:string|null
  eeveeAvailable:boolean
  error?:string
}
/** Complete read-only professional environment probe with honest T042 blocking status. */
export type ProEnvironment={
  platform:string
  apps:ProAppProbe[]
  tools:ProToolProbe[]
  blender:ProBlenderProbe
  licenses:ProLicenseEntry[]
  cjkFont:string|null
  handoff:{ jianyingInstalled:boolean;photoshopInstalled:boolean;t042Blocked:boolean;t042Message:string }
  blocked:boolean
  elapsedMs:number
}
/** One timeline clip passed to the desktop render operation. */
export type ProTimelineRenderClip={ file:File|Ticket;start:number;end:number;subtitle?:string }
/** Non-destructive timeline render request. */
export type ProTimelineRenderSpec={ title?:string;aspect:ProAspect;burnSubtitles:boolean;clips:ProTimelineRenderClip[] }
/** Measured output probe for timeline and code-video renders. */
export type ProVideoProbe={
  duration:number
  audio:boolean
  video:boolean
  channels?:number
  audioDuration?:number
  videoDuration?:number
  width:number
  height:number
  aspect:ProAspect
}
/** Rendered timeline bytes with matching SRT and FCPXML exchange text. */
export type ProTimelineRenderResult={ video:Uint8Array<ArrayBuffer>;srt:string;fcpxml:string;probe:ProVideoProbe;elapsedMs:number }
/** Projected 8-corner hero bounding box in normalized camera coordinates. */
export type ProFrustum={
  minX:number
  maxX:number
  minY:number
  maxY:number
  minZ:number
  maxZ:number
  clipped:boolean
  inFrustum:boolean
  safeMargin:number
}
/** Blender scene and renderer parameters. */
export type ProBlenderSpec={
  aspect:ProAspect
  transparentBg?:boolean
  engine?:'cycles_metal'|'eevee'
  cameraYawDeg?:number
  cameraDistance?:number
  subjectScale?:number
  accent?:string
  title?:string
  samples?:number
}
/** Single-frame hero result with `.blend` checkpoint and frustum verdict. */
export type ProBlenderHeroResult={
  heroPng:Uint8Array<ArrayBuffer>
  blendBytes:Uint8Array<ArrayBuffer>
  blenderVersion:string
  renderDevice:string
  frustum:ProFrustum
  elapsedMs:number
  textMode:string
}
/** Sequence render request requiring an explicit passed hero gate. */
export type ProBlenderSequenceSpec=ProBlenderSpec&{ heroApproved:boolean;frames?:number }
/** Short orbit/push-in sequence encoded to MP4. */
export type ProBlenderSequenceResult={
  video:Uint8Array<ArrayBuffer>
  frames:number
  fps:number
  renderDevice:string
  blenderVersion:string
  elapsedMs:number
  frustum:ProFrustum
}
/** Declarative layer used by the deterministic code-video precheck. */
export type ProCodeLayer={
  id:string
  tag?:string
  role?:string
  animations?:{ property:string }[]
  blur?:{ fullScreen?:boolean;dynamic?:boolean;prerendered?:boolean }
}
/** Headline drawtext layer specification. */
export type ProCodeHeadline={ text:string;position?:'center'|'bottom'|'top';startSec?:number;endSec?:number;fontSizePx?:number;color?:string }
/** Blender hero PNG supplied as verified bytes or an authorized file reference. */
export type ProCodeHeroImage={ bytes:Uint8Array }|{ file:File|Ticket }
/** Three-layer code-video request. */
export type ProCodeVideoSpec={
  aspect:ProAspect
  layers:ProCodeLayer[]
  plate:{ file:File|Ticket }
  headline?:ProCodeHeadline
  heroPng?:ProCodeHeroImage
  hero?:{ widthPct?:number;xPct?:number;yPct?:number }
  foreground?:{ file:File|Ticket;keyColor?:string;similarity?:number;blend?:number }
}
/** Deterministic code-video precheck result. */
export type ProCodeLint={ ok:boolean;layers:number;allowedAnimations:['transform','opacity'];errors:{ code:string;message:string }[];checks:{ id:string;ok:boolean;message:string }[] }
/** Rendered code-video bytes with precheck and probe. */
export type ProCodeVideoResult={ video:Uint8Array<ArrayBuffer>;lint:ProCodeLint;probe:ProVideoProbe }
/** Supported multi-platform delivery channels. */
export type MultiPlatform='小红书'|'抖音'|'公众号'|'视频号'|'哔哩哔哩'|'X 英文'|'广播'
/** One parameterized variant row sent to the desktop batch renderer. */
export type MultiVariantRowInput={
  rowId:string
  platform:MultiPlatform
  accountId:string
  aspect:ProAspect
  variables:{ title:string;badge:string;hook:string;cta:string }
  burnOverlay?:boolean
}
/** Parameterized batch render request sharing one source clip and master hash. */
export type MultiRenderSpec={ masterHash:string;sourceClip:{ file:File|Ticket;start:number;end:number };rows:MultiVariantRowInput[] }
/** Measured probe for one rendered variant MP4. */
export type MultiVariantProbe={ width:number;height:number;videoDuration:number;audioDuration:number|null;hasAudio:boolean }
/** Path-free composition variables returned with one rendered variant. */
export type MultiCompositionVariables={
  masterHash:string
  rowId:string
  platform:MultiPlatform
  accountId:string
  aspect:ProAspect
  variables:{ title:string;badge:string;hook:string;cta:string }
  burnOverlay:boolean
}
/** One rendered variant MP4 with real hash, probe and composition variables. */
export type MultiVariantResult={
  rowId:string
  platform:MultiPlatform
  accountId:string
  aspect:ProAspect
  video:Uint8Array<ArrayBuffer>
  sha256:string
  probe:MultiVariantProbe
  compositionVariables:MultiCompositionVariables
}
/** Batch render result with path-free manifest JSON. */
export type MultiRenderResult={ variants:MultiVariantResult[];manifestJson:string;elapsedMs:number }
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
  proProbe?(requestId?:string):Promise<ProEnvironment>
  proRenderEdit?(spec:ProTimelineRenderSpec,requestId?:string):Promise<ProTimelineRenderResult>
  proBlenderHero?(spec:ProBlenderSpec,requestId?:string):Promise<ProBlenderHeroResult>
  proBlenderSeq?(spec:ProBlenderSequenceSpec,requestId?:string):Promise<ProBlenderSequenceResult>
  proCodeVideo?(spec:ProCodeVideoSpec,requestId?:string):Promise<ProCodeVideoResult>
  multiRenderBatch?(spec:MultiRenderSpec,requestId?:string):Promise<MultiRenderResult>
  cycleQueue?(scope:string,payload:unknown,requestId?:string):Promise<CycleQueueResult>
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
/**
 * Probes local signed apps, CLI tools, Blender capabilities and the license registry.
 * @param requestId - Optional cancellation id.
 * @returns Probe environment with honest T042 blocking status.
 */
export async function proProbe(requestId?:string):Promise<ProEnvironment>{
  const api=service()
  if(typeof api.proProbe!=='function')throw Error('当前桌面端不支持专业环境探测，请更新桌面端。')
  return requestId?api.proProbe(requestId):api.proProbe()
}
/**
 * Renders an authorized non-destructive timeline to MP4 with SRT and FCPXML.
 * @param spec - Ordered clips, aspect and subtitle flag.
 * @param requestId - Optional cancellation id.
 * @returns MP4 bytes, exchange text and probe.
 */
export async function proRenderEdit(spec:ProTimelineRenderSpec,requestId?:string):Promise<ProTimelineRenderResult>{
  const api=service()
  if(typeof api.proRenderEdit!=='function')throw Error('当前桌面端不支持专业续剪导出，请更新桌面端。')
  return requestId?api.proRenderEdit(spec,requestId):api.proRenderEdit(spec)
}
/**
 * Renders one Blender hero still with checkpoint and frustum verdict.
 * @param spec - Scene and renderer parameters.
 * @param requestId - Optional cancellation id.
 * @returns PNG, `.blend`, device and frustum result.
 */
export async function proBlenderHero(spec:ProBlenderSpec,requestId?:string):Promise<ProBlenderHeroResult>{
  const api=service()
  if(typeof api.proBlenderHero!=='function')throw Error('当前桌面端不支持 Blender 定妆，请更新桌面端。')
  return requestId?api.proBlenderHero(spec,requestId):api.proBlenderHero(spec)
}
/**
 * Renders a short Blender sequence after the hero gate has been approved.
 * @param spec - Scene parameters with `heroApproved` and optional frame count.
 * @param requestId - Optional cancellation id.
 * @returns Encoded MP4 bytes and render metadata.
 */
export async function proBlenderSeq(spec:ProBlenderSequenceSpec,requestId?:string):Promise<ProBlenderSequenceResult>{
  const api=service()
  if(typeof api.proBlenderSeq!=='function')throw Error('当前桌面端不支持 Blender 序列渲染，请更新桌面端。')
  return requestId?api.proBlenderSeq(spec,requestId):api.proBlenderSeq(spec)
}
/**
 * Renders the three-layer code video with deterministic precheck.
 * @param spec - Plate, layers, headline, hero PNG and foreground.
 * @param requestId - Optional cancellation id.
 * @returns MP4 bytes, precheck verdict and probe.
 */
export async function proCodeVideo(spec:ProCodeVideoSpec,requestId?:string):Promise<ProCodeVideoResult>{
  const api=service()
  if(typeof api.proCodeVideo!=='function')throw Error('当前桌面端不支持代码剪辑，请更新桌面端。')
  return requestId?api.proCodeVideo(spec,requestId):api.proCodeVideo(spec)
}
/**
 * Renders parameterized platform variants as independent MP4 files through the desktop batch operation.
 * @param spec - Master hash, authorized source clip range and 1–8 variant rows.
 * @param requestId - Optional cancellation id.
 * @returns Per-row MP4 bytes, hashes, probes and the path-free manifest.
 */
export async function multiRenderBatch(spec:MultiRenderSpec,requestId?:string):Promise<MultiRenderResult>{
  const api=service()
  if(typeof api.multiRenderBatch!=='function')throw Error('当前桌面端不支持多端批量变体渲染，请更新桌面端。')
  return requestId?api.multiRenderBatch(spec,requestId):api.multiRenderBatch(spec)
}
/**
 * Reports whether the desktop bridge exposes the persisted delegation queue operation.
 * @returns Whether `window.alcaEvent.cycleQueue` is callable.
 */
export function cycleQueueAvailable():boolean{
  const api=(window as Window & { alcaEvent?:Bridge }).alcaEvent
  return typeof api?.cycleQueue==='function'
}
/**
 * Routes one delegation queue operation to the host-owned persisted queue.
 * @param scope - Project scope hashed into the host state filename.
 * @param payload - Queue operation payload validated by the host engine.
 * @param requestId - Optional cancellation id.
 * @returns Structured result with the complete persisted snapshot.
 */
export async function cycleQueue(scope:string,payload:unknown,requestId?:string):Promise<CycleQueueResult>{
  const api=service()
  if(typeof api.cycleQueue!=='function')throw Error('当前桌面端不支持持久化委托队列，请更新桌面端。')
  return requestId?api.cycleQueue(scope,payload,requestId):api.cycleQueue(scope,payload)
}
