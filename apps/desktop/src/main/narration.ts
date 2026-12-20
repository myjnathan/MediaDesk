import {spawn} from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";

const RATE=22050;
const BYTES_PER_SECOND=RATE*2;
const SILENCE_THRESHOLD=200;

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

export async function narrate(folder:string,lines:string[]){
  if(!Array.isArray(lines)||lines.length===0)throw Error("配音文稿不能为空。");
  if(lines.some(line=>typeof line!=="string"||!line.trim()))throw Error("配音文稿包含空白段落。");
  const temp=await fs.mkdtemp(path.resolve(folder,".speech-"));
  try{
    const clips:Buffer[]=[];
    for(const line of lines){
      const output=path.join(temp,clips.length+".wav");
      await new Promise<void>((ok,no)=>{
        const child=spawn("/usr/bin/say",["-v","Tingting","-r","205","-o",output,"--data-format=LEI16@22050"],
          {cwd:temp,env:{LANG:"zh_CN.UTF-8"},stdio:["pipe","ignore","ignore"],timeout:20000});
        child.on("error",no);child.stdin.on("error",no);
        child.on("close",code=>code===0?ok():no(Error("系统语音不可用。")));
        child.stdin.end(line.replace(/[[\]<>]/g,"")+"\n");
      });
      clips.push(parsePcmWave(await fs.readFile(output)));
    }
    const {seconds,wave}=buildNarrationTrack(clips);
    return {seconds,wave};
  }finally{await fs.rm(temp,{recursive:true,force:true})}
}
