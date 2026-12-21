import {spawn} from "node:child_process";
import {createHash} from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import {AUTHORIZED_VOICE, SPEECH_SPEEDS, isSpeechSpeed, type SpeechSpeed} from "../shared/voice.ts";

const RATE=22050;
const BYTES_PER_SECOND=RATE*2;
const SILENCE_THRESHOLD=200;
const DEFAULT_TIMEOUT_MS=20000;
const MAX_CACHE_BYTES=2*1024*1024;
const VIDEO_FPS=25;
const SAMPLES_PER_FRAME=RATE/VIDEO_FPS;
const TAIL_PAD_SAMPLES=Math.round(0.06*RATE);

export type NarrationFailureReason="offline"|"timeout"|"invalid"|"subtitle-bounds";

export class NarrationError extends Error{
  segment:number;
  reason:NarrationFailureReason;
  constructor(segment:number,reason:NarrationFailureReason,message:string){
    super(message);this.name="NarrationError";this.segment=segment;this.reason=reason;
  }
}

export type SegmentSynthesizer=(job:{text:string;rate:number;voice:string;output:string})=>Promise<Buffer>;

export interface NarrationOptions{
  speeds?:readonly SpeechSpeed[];
  voice?:string;
  cacheDir?:string;
  synth?:SegmentSynthesizer;
  timeoutMs?:number;
  force?:boolean|readonly number[];
}

export interface NarrationSegment{
  index:number;startSec:number;endSec:number;durationSec:number;clipSeconds:number;
  speed:SpeechSpeed;digest:string;reused:boolean;
}

export interface NarrationResult{
  seconds:number;totalSeconds:number;wave:Buffer;segments:NarrationSegment[];
  subtitles:string;reused:number[];synthesized:number[];voice:string;
}

export function parsePcmWave(wave:Buffer):Buffer{
  if(!Buffer.isBuffer(wave)||wave.length<12)throw Error("音频格式无效：文件过短。");
  if(wave.toString("ascii",0,4)!=="RIFF"||wave.toString("ascii",8,12)!=="WAVE")throw Error("音频格式无效：缺少 RIFF/WAVE 头。");
  let formatValid=false;
  for(let p=12;p+8<=wave.length;){
    const key=wave.toString("ascii",p,p+4);
    const size=wave.readUInt32LE(p+4);
    if(size>wave.length-p-8)throw Error("音频数据被截断。");
    if(key==="fmt "){
      if(size<16)throw Error("音频格式块无效。");
      const audioFormat=wave.readUInt16LE(p+8);
      const channels=wave.readUInt16LE(p+10);
      const sampleRate=wave.readUInt32LE(p+12);
      const bits=wave.readUInt16LE(p+22);
      if(audioFormat!==1)throw Error("音频必须为未压缩 PCM 格式。");
      if(channels!==1)throw Error("音频必须为单声道。");
      if(sampleRate!==RATE)throw Error("音频采样率必须为 22050Hz。");
      if(bits!==16)throw Error("音频必须为 16 位采样。");
      formatValid=true;
    }
    if(key==="data"){
      if(!formatValid)throw Error("音频格式无效：缺少格式块。");
      if(size%2!==0)throw Error("音频数据长度无效。");
      const durationSec=size/BYTES_PER_SECOND;
      if(durationSec<=0.5)throw Error("音频时长过短，必须超过 0.5 秒。");
      if(durationSec>=30)throw Error("音频时长超过 30 秒。");
      const audio=wave.subarray(p+8,p+8+size);
      let audible=false;
      for(let i=0;i+1<size;i+=2)if(Math.abs(audio.readInt16LE(i))>SILENCE_THRESHOLD){audible=true;break;}
      if(!audible)throw Error("音频为静音，未生成有效中文语音。");
      return Buffer.from(audio);
    }
    p+=8+size+(size%2);
  }
  throw Error("音频格式无效：缺少完整的数据块。");
}

export function buildNarrationTrack(clips:readonly Buffer[]){
  if(clips.length===0)throw Error("没有可用的配音片段。");
  let maxLength=0;
  for(const clip of clips)if(clip.length>maxLength)maxLength=clip.length;
  const seconds=Math.max(3,Math.ceil(maxLength/BYTES_PER_SECOND+0.25));
  const slotBytes=seconds*BYTES_PER_SECOND;
  const audio=Buffer.alloc(slotBytes*clips.length);
  clips.forEach((clip,index)=>clip.copy(audio,slotBytes*index));
  const header=Buffer.alloc(44);
  header.write("RIFF",0,"ascii");header.writeUInt32LE(audio.length+36,4);header.write("WAVEfmt ",8,"ascii");
  header.writeUInt32LE(16,16);header.writeUInt16LE(1,20);header.writeUInt16LE(1,22);
  header.writeUInt32LE(RATE,24);header.writeUInt32LE(BYTES_PER_SECOND,28);
  header.writeUInt16LE(2,32);header.writeUInt16LE(16,34);header.write("data",36,"ascii");header.writeUInt32LE(audio.length,40);
  const segments=clips.map((_,index)=>({index,startSec:seconds*index,endSec:seconds*(index+1),durationSec:seconds}));
  return {seconds,wave:Buffer.concat([header,audio]),segments};
}

function buildNarrationTimeline(clips:readonly Buffer[]){
  if(clips.length===0)throw Error("没有可用的配音片段。");
  const frameCounts=clips.map(clip=>{
    if(clip.length%2!==0)throw Error("音频数据长度无效。");
    return Math.max(1,Math.ceil((clip.length/2+TAIL_PAD_SAMPLES)/SAMPLES_PER_FRAME));
  });
  const totalFrames=frameCounts.reduce((sum,count)=>sum+count,0);
  const audio=Buffer.alloc(totalFrames*SAMPLES_PER_FRAME*2);
  let frame=0;
  const segments=frameCounts.map((count,index)=>{
    const startFrame=frame;
    frame+=count;
    clips[index]!.copy(audio,startFrame*SAMPLES_PER_FRAME*2);
    return {
      index,
      startSec:startFrame/VIDEO_FPS,
      endSec:frame/VIDEO_FPS,
      durationSec:count/VIDEO_FPS,
    };
  });
  const header=Buffer.alloc(44);
  header.write("RIFF",0,"ascii");header.writeUInt32LE(audio.length+36,4);header.write("WAVEfmt ",8,"ascii");
  header.writeUInt32LE(16,16);header.writeUInt16LE(1,20);header.writeUInt16LE(1,22);
  header.writeUInt32LE(RATE,24);header.writeUInt32LE(BYTES_PER_SECOND,28);
  header.writeUInt16LE(2,32);header.writeUInt16LE(16,34);header.write("data",36,"ascii");header.writeUInt32LE(audio.length,40);
  return {
    seconds:Math.max(...segments.map(segment=>segment.durationSec)),
    totalSeconds:totalFrames/VIDEO_FPS,
    wave:Buffer.concat([header,audio]),
    segments,
  };
}

function pcmWave(pcm:Buffer):Buffer{
  const header=Buffer.alloc(44);
  header.write("RIFF",0,"ascii");header.writeUInt32LE(pcm.length+36,4);header.write("WAVEfmt ",8,"ascii");
  header.writeUInt32LE(16,16);header.writeUInt16LE(1,20);header.writeUInt16LE(1,22);
  header.writeUInt32LE(RATE,24);header.writeUInt32LE(BYTES_PER_SECOND,28);
  header.writeUInt16LE(2,32);header.writeUInt16LE(16,34);header.write("data",36,"ascii");header.writeUInt32LE(pcm.length,40);
  return Buffer.concat([header,pcm]);
}

function validateLines(lines:readonly string[]):void{
  if(!Array.isArray(lines)||lines.length===0)throw Error("配音文稿不能为空。");
  if(lines.some(line=>typeof line!=="string"||!line.trim()))throw Error("配音文稿包含空白段落。");
}

function resolveVoice(voice:unknown):string{
  const selected=voice===undefined?AUTHORIZED_VOICE:voice;
  if(selected!==AUTHORIZED_VOICE)throw Error("音色未获授权，仅可使用系统内置中文声音。");
  return AUTHORIZED_VOICE;
}

function resolveTimeout(value:unknown):number{
  if(value===undefined)return DEFAULT_TIMEOUT_MS;
  if(typeof value!=="number"||!Number.isFinite(value)||value<=0)throw Error("配音超时设置无效。");
  return value;
}

export function resolveSpeechSpeeds(count:number,speeds:readonly SpeechSpeed[]|undefined):SpeechSpeed[]{
  if(speeds===undefined)return Array.from({length:count},()=>"standard" as const);
  if(!Array.isArray(speeds)||speeds.length!==count)throw Error("语速档位数量与段落不一致。");
  if(speeds.some(speed=>!isSpeechSpeed(speed)))throw Error("语速档位无效。");
  return [...speeds];
}

function sanitizeSpeech(text:string):string{
  return text.replace(/[[\]<>]/g,"");
}

function cacheKey(voice:string,speed:SpeechSpeed,text:string):string{
  return createHash("sha256").update(JSON.stringify([voice,SPEECH_SPEEDS[speed].rate,sanitizeSpeech(text)])).digest("hex");
}

function pcmDigest(pcm:Buffer):string{
  return createHash("sha256").update(pcm).digest("hex");
}

async function assertCacheDir(cacheDir:string):Promise<void>{
  try{
    if(!(await fs.lstat(cacheDir)).isDirectory())throw Error("缓存目录不可用");
  }catch(error){
    if((error as NodeJS.ErrnoException).code!=="ENOENT")throw error;
  }
}

async function readCachedClip(file:string):Promise<Buffer|undefined>{
  let stat;
  try{stat=await fs.lstat(file);}catch(error){
    if((error as NodeJS.ErrnoException).code==="ENOENT")return undefined;
    throw error;
  }
  if(!stat.isFile()||stat.nlink!==1||stat.size>MAX_CACHE_BYTES)return undefined;
  try{return parsePcmWave(await fs.readFile(file));}catch{return undefined;}
}

async function writeCachedClip(file:string,pcm:Buffer):Promise<void>{
  await fs.mkdir(path.dirname(file),{recursive:true,mode:0o700});
  const staging=file+"."+process.pid+"."+Date.now()+".tmp";
  try{
    await fs.writeFile(staging,pcmWave(pcm),{flag:"wx",mode:0o600});
    await fs.rename(staging,file);
  }catch(error){
    await fs.rm(staging,{force:true}).catch(()=>undefined);
    throw error;
  }
}

function saySynthesizer(timeoutMs:number):SegmentSynthesizer{
  return async ({text,rate,voice,output})=>{
    await new Promise<void>((resolve,reject)=>{
      let timedOut=false;
      const child=spawn("/usr/bin/say",["-v",voice,"-r",String(rate),"-o",output,"--data-format=LEI16@22050"],
        {env:{LANG:"zh_CN.UTF-8"},stdio:["pipe","ignore","ignore"]});
      const finish=(error?:NarrationError)=>{clearTimeout(timer);if(error)reject(error);else resolve();};
      const timer=setTimeout(()=>{timedOut=true;child.kill("SIGKILL");},timeoutMs);
      child.on("error",()=>finish(new NarrationError(-1,"offline","系统语音不可用。")));
      child.stdin.on("error",()=>finish(new NarrationError(-1,"offline","系统语音不可用。")));
      child.on("close",code=>{
        if(timedOut)finish(new NarrationError(-1,"timeout","配音超时。"));
        else if(code===0)finish();
        else finish(new NarrationError(-1,"offline","系统语音不可用。"));
      });
      child.stdin.end(sanitizeSpeech(text)+"\n");
    });
    return fs.readFile(output);
  };
}

function withTimeout<T>(promise:Promise<T>,timeoutMs:number):Promise<T>{
  return new Promise<T>((resolve,reject)=>{
    const timer=setTimeout(()=>reject(new NarrationError(-1,"timeout","配音超时。")),timeoutMs);
    promise.then(
      value=>{clearTimeout(timer);resolve(value);},
      error=>{clearTimeout(timer);reject(error);},
    );
  });
}

interface ClipContext{
  cacheDir:string;voice:string;synth:SegmentSynthesizer;timeoutMs:number;temp:string;force:ReadonlySet<number>;
}

async function obtainClip(context:ClipContext,text:string,index:number,speed:SpeechSpeed):Promise<{pcm:Buffer;reused:boolean;digest:string}>{
  const file=path.join(context.cacheDir,cacheKey(context.voice,speed,text)+".wav");
  try{await assertCacheDir(context.cacheDir);}catch{
    throw new NarrationError(index,"invalid",`第 ${index+1} 段配音缓存不可用，已保留已有音轨。`);
  }
  if(!context.force.has(index)){
    let cached:Buffer|undefined;
    try{cached=await readCachedClip(file);}catch{
      throw new NarrationError(index,"invalid",`第 ${index+1} 段配音缓存不可用，已保留已有音轨。`);
    }
    if(cached)return {pcm:cached,reused:true,digest:pcmDigest(cached)};
  }
  let raw:Buffer;
  try{
    raw=await withTimeout(context.synth({
      text,rate:SPEECH_SPEEDS[speed].rate,voice:context.voice,output:path.join(context.temp,index+".wav"),
    }),context.timeoutMs);
  }catch(error){
    if(error instanceof NarrationError&&error.reason==="timeout")
      throw new NarrationError(index,"timeout",`第 ${index+1} 段配音超时，已保留已有音轨。`);
    if(error instanceof NarrationError&&error.reason==="subtitle-bounds")
      throw new NarrationError(index,"subtitle-bounds",`第 ${index+1} 段字幕越界，已保留已有音轨。`);
    throw new NarrationError(index,"offline",`第 ${index+1} 段配音失败：系统语音不可用（离线），已保留已有音轨。`);
  }
  let pcm:Buffer;
  try{pcm=parsePcmWave(raw);}catch(error){
    const detail=error instanceof Error?error.message:"音频无效。";
    if(/30 秒|时长超过/.test(detail))
      throw new NarrationError(index,"subtitle-bounds",`第 ${index+1} 段字幕越界：单段配音不能达到 30 秒，已保留已有音轨。`);
    throw new NarrationError(index,"invalid",`第 ${index+1} 段音频无效：${detail}已保留已有音轨。`);
  }
  try{await writeCachedClip(file,pcm);}catch(error){
    const code=(error as NodeJS.ErrnoException).code;
    const detail=code==="ENOSPC"?"磁盘空间不足":["EACCES","EPERM","EROFS"].includes(String(code))?"缓存目录不可写":"缓存路径不可用";
    throw new NarrationError(index,"invalid",`第 ${index+1} 段配音缓存写入失败：${detail}，已保留已有音轨。`);
  }
  return {pcm,reused:false,digest:pcmDigest(pcm)};
}

function timecode(seconds:number):string{
  const totalMs=Math.round(seconds*1000);
  const pad=(value:number,width:number)=>String(value).padStart(width,"0");
  const hours=Math.floor(totalMs/3600000);
  const minutes=Math.floor(totalMs/60000)%60;
  const secs=Math.floor(totalMs/1000)%60;
  const ms=totalMs%1000;
  return `${pad(hours,2)}:${pad(minutes,2)}:${pad(secs,2)},${pad(ms,3)}`;
}

export function buildNarrationSubtitles(lines:readonly string[],segments:readonly {index?:number;startSec:number;endSec:number}[],totalSeconds?:number):string{
  validateLines(lines);
  if(segments.length!==lines.length)
    throw new NarrationError(segments.length,"subtitle-bounds","字幕段数与配音片段不一致，已保留已有音轨。");
  let previousEnd=0;
  return lines.map((line,index)=>{
    const segment=segments[index]!;
    const start=segment.startSec,end=segment.endSec;
    const bounds=!Number.isFinite(start)||!Number.isFinite(end)||start<0||end<=start||
      (totalSeconds!==undefined&&end>totalSeconds+1e-6)||start<previousEnd-1e-6;
    if(bounds)throw new NarrationError(segment.index??index,"subtitle-bounds",`第 ${index+1} 段字幕越界：时间点超出音轨或与相邻段重叠，已保留已有音轨。`);
    previousEnd=end;
    return [index+1,`${timecode(start)} --> ${timecode(end)}`,line,""].join("\n");
  }).join("\n");
}

function makeContext(folder:string,options:{voice?:unknown;cacheDir?:string;synth?:SegmentSynthesizer;timeoutMs?:unknown;force?:ReadonlySet<number>}):Omit<ClipContext,"temp">{
  const voice=resolveVoice(options.voice);
  const timeoutMs=resolveTimeout(options.timeoutMs);
  const cacheDir=options.cacheDir?path.resolve(options.cacheDir):path.resolve(folder,".voice-cache");
  const synth=options.synth??saySynthesizer(timeoutMs);
  return {cacheDir,voice,synth,timeoutMs,force:options.force??new Set<number>()};
}

export async function narrate(folder:string,lines:string[],options:NarrationOptions={}):Promise<NarrationResult>{
  validateLines(lines);
  const speeds=resolveSpeechSpeeds(lines.length,options.speeds);
  const context=makeContext(folder,{...options,force:options.force===true?new Set(lines.map((_,index)=>index)):new Set(Array.isArray(options.force)?options.force:[])});
  const temp=await fs.mkdtemp(path.resolve(folder,".speech-"));
  try{
    const clips:Buffer[]=[];
    const results:{pcm:Buffer;reused:boolean;digest:string}[]=[];
    for(let index=0;index<lines.length;index++){
      results.push(await obtainClip({...context,temp},lines[index]!,index,speeds[index]!));
      clips.push(results[index]!.pcm);
    }
    const track=buildNarrationTimeline(clips);
    const totalSeconds=track.totalSeconds;
    const segments:NarrationSegment[]=track.segments.map((segment,index)=>({
      ...segment,clipSeconds:clips[index]!.length/BYTES_PER_SECOND,speed:speeds[index]!,digest:results[index]!.digest,reused:results[index]!.reused,
    }));
    const subtitles=buildNarrationSubtitles(lines,segments,totalSeconds);
    const reused=segments.filter(segment=>segment.reused).map(segment=>segment.index);
    const synthesized=segments.filter(segment=>!segment.reused).map(segment=>segment.index);
    return {seconds:track.seconds,totalSeconds,wave:track.wave,segments,subtitles,reused,synthesized,voice:context.voice};
  }finally{await fs.rm(temp,{recursive:true,force:true});}
}

export async function segmentAudio(folder:string,text:string,index:number,options:{speed?:SpeechSpeed;voice?:string;cacheDir?:string;synth?:SegmentSynthesizer;timeoutMs?:number;force?:boolean}={}):Promise<{wave:Buffer;durationSec:number;digest:string;reused:boolean;speed:SpeechSpeed;voice:string}>{
  validateLines([text]);
  if(!Number.isInteger(index)||index<0)throw Error("配音段落序号无效。");
  const speed=options.speed??"standard";
  if(!isSpeechSpeed(speed))throw Error("语速档位无效。");
  const context=makeContext(folder,{...options,force:new Set(options.force?[index]:[])});
  const temp=await fs.mkdtemp(path.resolve(folder,".speech-"));
  try{
    const clip=await obtainClip({...context,temp},text,index,speed);
    return {wave:pcmWave(clip.pcm),durationSec:clip.pcm.length/BYTES_PER_SECOND,digest:clip.digest,reused:clip.reused,speed,voice:context.voice};
  }finally{await fs.rm(temp,{recursive:true,force:true});}
}
