import {buildNarrationSubtitles, narrate, resolveSpeechSpeeds, type SegmentSynthesizer} from "./narration.ts";
import {AUTHORIZED_VOICE, isSpeechSpeed, type SpeechSpeed} from "../shared/voice.ts";
import fs from "node:fs/promises";
import path from "node:path";
import {constants} from "node:fs";
import {createHash} from "node:crypto";
import {checkedStoryFiles} from "./story-tools.ts";
import {encodeVideo} from "./video-encoder.ts";

const hash=(bytes:Buffer|string)=>createHash("sha256").update(bytes).digest("hex");
const BYTES_PER_SECOND=22050*2;
const FPS=25;
export function edition(title:string,text:string,pages:Buffer[]){
  return hash(JSON.stringify([title,text,...pages.map(hash)]));
}
async function read(dir:string,name:string,max=65536){
  const file=path.join(dir,name);
  const st=await fs.lstat(file);
  if(!st.isFile()||st.nlink!==1||st.size>max)throw Error("文件不可用");
  const handle=await fs.open(file,constants.O_RDONLY|(constants.O_NOFOLLOW??0));
  try{
    const actual=await handle.stat();
    if(actual.ino!==st.ino||actual.dev!==st.dev||actual.size!==st.size)throw Error("文件变化");
    return await handle.readFile();
  }finally{await handle.close()}
}
const names=["01-封面.png","02-图文.png","03-图文.png","04-图文.png"];
async function snapshot(folder:string,voice=false){
  const info=JSON.parse((await read(folder,"作品.json")).toString());
  const title=info.title;
  const text=(await read(folder,"正文.md")).toString();
  const pages=await Promise.all(names.map(n=>read(folder,n,12*1024*1024)));
  checkedStoryFiles(pages,text);
  const lines=text.split("\n");
  const validLines=lines.every(s=>s.trim())&&(voice?lines.length>=1&&lines.length<=4:lines.length===4);
  if(typeof title!=="string"||!title.trim()||/[\r\n]/.test(title)||!validLines)throw Error("文案不完整");
  const version=edition(title,text,pages);
  if(info.edition!==undefined&&info.edition!==version)throw Error("版本已变更");
  return {title,text,pages,lines,version};
}

export async function scriptLines(folder:string){
  const lines=(await read(folder,"正文.md")).toString().split("\n");
  if(lines.length<1||lines.length>4||lines.some(line=>!line.trim()))throw Error("文案不完整");
  return lines;
}

interface VoiceSegment{
  index:number;startSec:number;endSec:number;durationSec:number;clipSeconds:number;speed:SpeechSpeed;digest:string;
}
interface VoiceManifest{
  voice:string;speeds:SpeechSpeed[];seconds:number;totalSeconds:number;audioSha256:string;segments:VoiceSegment[];
}

export async function readVoiceState(folder:string){
  const destination=path.join(folder,"中文配音");
  try{
    const info=JSON.parse((await read(destination,"旁白.json",65536)).toString()) as Partial<VoiceManifest>;
    if(!info||info.voice!==AUTHORIZED_VOICE||typeof info.seconds!=="number"||typeof info.audioSha256!=="string"||
      !Array.isArray(info.speeds)||info.speeds.length===0||info.speeds.some(speed=>!isSpeechSpeed(speed))||
      !Array.isArray(info.segments))return null;
    const totalSeconds=typeof info.totalSeconds==="number"
      ?info.totalSeconds
      :info.segments.reduce((sum,segment)=>sum+(typeof segment?.durationSec==="number"?segment.durationSec:0),0);
    return {voice:info.voice,speeds:info.speeds,seconds:info.seconds,totalSeconds,audioSha256:info.audioSha256,segments:info.segments};
  }catch{return null;}
}

function checkedSegments(input:unknown,lineCount:number,audioSeconds:number):VoiceSegment[]{
  if(!Array.isArray(input)||input.length!==lineCount)throw Error("配音时长无效");
  let previousEnd=0;
  const segments=input.map((raw,index)=>{
    const item=raw as Partial<VoiceSegment>|null;
    if(!item||item.index!==index||typeof item.startSec!=="number"||typeof item.endSec!=="number"||
      typeof item.durationSec!=="number"||typeof item.clipSeconds!=="number"||!isSpeechSpeed(item.speed)||
      typeof item.digest!=="string"||!item.digest||!Number.isFinite(item.startSec)||
      !Number.isFinite(item.endSec)||!Number.isFinite(item.durationSec)||item.startSec<0||
      item.endSec<=item.startSec||Math.abs(item.startSec-previousEnd)>1e-6||
      Math.abs(item.durationSec-(item.endSec-item.startSec))>1e-6||
      item.clipSeconds<=0||item.clipSeconds>item.durationSec+1e-6)throw Error("配音时长无效");
    previousEnd=item.endSec;
    return {
      index,
      startSec:item.startSec,
      endSec:item.endSec,
      durationSec:item.durationSec,
      clipSeconds:item.clipSeconds,
      speed:item.speed,
      digest:item.digest,
    };
  });
  if(Math.abs(previousEnd-audioSeconds)>1e-6)throw Error("配音时长无效");
  return segments;
}

function pageDurationsFor(pageCount:number,segments:readonly VoiceSegment[]):number[]{
  if(segments.length===pageCount)return segments.map(segment=>segment.durationSec);
  const totalFrames=Math.round(segments.reduce((sum,segment)=>sum+segment.durationSec,0)*FPS);
  const base=Math.floor(totalFrames/pageCount);
  const extra=totalFrames%pageCount;
  return Array.from({length:pageCount},(_,index)=>(base+(index<extra?1:0))/FPS);
}

export interface PrepareOptions{
  speeds?:readonly SpeechSpeed[];
  cacheDir?:string;
  synth?:SegmentSynthesizer;
  timeoutMs?:number;
}

// One atomic local receipt per target, format and source edition. No remote action.
export async function prepare(folder:string,format:"images"|"video"|"voice",readOnly=false,options:PrepareOptions={}){
  const {title,text,pages,lines,version}=await snapshot(folder,format==="voice");
  const destination=path.join(folder,format==="voice"?"中文配音":format==="video"?"小红书视频":"小红书图文");
  const copy=Buffer.from(title+"\n\n"+text);
  const entries=new Map<string,Buffer>([["发布文案.txt",copy]]);
  if(format==="images")names.forEach((name,i)=>entries.set(name,pages[i]!));
  else entries.set(names[0]!,pages[0]!);
  const existed=await fs.lstat(destination).catch(e=>{if(e.code!=="ENOENT")throw e;return null});
  if(readOnly&&!existed)throw Error("交接文件尚未生成");
  if(existed&&!existed.isDirectory())throw Error("交付目录不可用");
  let seconds=3;
  let totalSeconds=0;
  let segments:VoiceSegment[]|undefined;
  let pageDurations:number[]|undefined;
  let audio:Buffer|undefined;
  let regenerated=false;
  if(format==="voice"){
    const state=existed?await readVoiceState(folder):null;
    const speeds=resolveSpeechSpeeds(lines.length,options.speeds??state?.speeds);
    const same=Boolean(existed&&state&&state.speeds.length===speeds.length&&state.speeds.every((speed,i)=>speed===speeds[i]));
    names.slice(1).forEach((name,i)=>entries.set(name,pages[i+1]!));
    if(same&&state){
      audio=await read(destination,"旁白.wav",4*1024*1024);
      if(hash(audio)!==state.audioSha256)throw Error("交接文件已变更，请重新核对。");
      const audioSeconds=(audio.length-44)/BYTES_PER_SECOND;
      segments=checkedSegments(state.segments,lines.length,audioSeconds);
      totalSeconds=audioSeconds;
      entries.set("字幕.srt",await read(destination,"字幕.srt",65536));
      entries.set("旁白.json",await read(destination,"旁白.json",65536));
    }else if(readOnly&&existed){
      audio=await read(destination,"旁白.wav",4*1024*1024);
      const audioSeconds=(audio.length-44)/BYTES_PER_SECOND;
      if(!state)throw Error("配音时长无效");
      segments=checkedSegments(state.segments,lines.length,audioSeconds);
      totalSeconds=audioSeconds;
      entries.set("字幕.srt",await read(destination,"字幕.srt",65536));
    }else{
      const result=await narrate(folder,lines,{speeds,cacheDir:options.cacheDir,synth:options.synth,timeoutMs:options.timeoutMs});
      const tooLong=result.segments.find(segment=>segment.durationSec>16);
      if(tooLong)throw Error(`第 ${tooLong.index+1} 段字幕越界：单段配音超过 16 秒，已保留已有音轨。`);
      audio=result.wave;
      regenerated=true;
      seconds=result.seconds;
      totalSeconds=result.totalSeconds;
      segments=result.segments.map(({index,startSec,endSec,durationSec,clipSeconds,speed,digest})=>({
        index,startSec,endSec,durationSec,clipSeconds,speed,digest,
      }));
      entries.set("字幕.srt",Buffer.from(result.subtitles));
      const manifest:VoiceManifest={voice:result.voice,speeds:[...speeds],seconds,totalSeconds,audioSha256:hash(audio),segments};
      entries.set("旁白.json",Buffer.from(JSON.stringify(manifest,null,2)));
    }
    seconds=Math.max(...segments!.map(segment=>segment.durationSec));
    pageDurations=pageDurationsFor(pages.length,segments!);
  }
  if(format!=="images"){
    if(format==="voice"){
      if(audio)entries.set("旁白.wav",audio);
    }else{
      const slots=lines.map((_,index)=>({index,startSec:index*seconds,endSec:(index+1)*seconds}));
      entries.set("字幕.srt",Buffer.from(buildNarrationSubtitles(lines,slots,lines.length*seconds)));
      totalSeconds=lines.length*seconds;
    }
    entries.set("视频.mp4",existed&&!regenerated?await read(destination,"视频.mp4",128*1024*1024):await encodeVideo(pages,format==="voice"?pageDurations!:seconds,audio));
  }
  const receipt=Buffer.from(JSON.stringify({version,platform:"xiaohongshu",format,status:"local-only",
    files:[...entries].map(([name,bytes])=>({name,sha256:hash(bytes)}))},null,2));
  entries.set("交接清单.json",receipt);
  const replace=Boolean(existed&&regenerated);
  const staging=existed&&!replace?destination:await fs.mkdtemp(path.join(folder,".prepare-"));
  try{
    for(const [name,bytes] of entries){
      if(staging!==destination)await fs.writeFile(path.join(staging,name),bytes,{flag:"wx",mode:0o600});
      if(!(await read(staging,name,128*1024*1024)).equals(bytes))throw Error("交接内容变化");
    }
    if((await fs.readdir(staging)).length!==entries.size||(await snapshot(folder,format==="voice")).version!==version)throw Error("请重新核对版本");
    if(staging!==destination){
      if(existed){
        const backup=await fs.mkdtemp(path.join(folder,".prepare-old-"));
        await fs.rm(backup,{recursive:true,force:true});
        await fs.rename(destination,backup);
        try{await fs.rename(staging,destination);}catch(error){await fs.rename(backup,destination);throw error;}
        await fs.rm(backup,{recursive:true,force:true});
      }else await fs.rename(staging,destination);
    }
    return {title,text,seconds,totalSeconds,segments,pageDurations,media:format==="images"?pages:[entries.get("视频.mp4")!],destination,reused:Boolean(existed&&!regenerated),version,video:readOnly?entries.get("视频.mp4"):undefined};
  }catch(error){
    if(staging!==destination)await fs.rm(staging,{recursive:true,force:true});
    throw error;
  }
}
