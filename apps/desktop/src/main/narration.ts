import {spawn} from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";

const rate=22050;
function pcm(wave:Buffer){
  let valid=false;
  for(let p=12;p+8<=wave.length;){
    const size=wave.readUInt32LE(p+4),key=wave.toString("ascii",p,p+4);
    if(size>wave.length-p-8)break;
    if(key==="fmt "&&size>=16)valid=wave.readUInt16LE(p+8)===1&&wave.readUInt16LE(p+10)===1&&wave.readUInt32LE(p+12)===rate&&wave.readUInt16LE(p+22)===16;
    if(key==="data"&&valid&&size>rate/2&&size<rate*30){
      const audio=wave.subarray(p+8,p+8+size);
      for(let i=0;i+1<size;i+=2)if(Math.abs(audio.readInt16LE(i))>200)return audio;
    }
    p+=8+size+(size%2);
  }
  throw Error("未生成有效中文语音。");
}
export async function narrate(folder:string,lines:string[]){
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
      clips.push(pcm(await fs.readFile(output)));
    }
    const seconds=Math.max(3,Math.ceil(Math.max(...clips.map(b=>b.length))/(rate*2)+0.25));
    const audio=Buffer.alloc(seconds*rate*2*lines.length);
    clips.forEach((clip,i)=>clip.copy(audio,seconds*rate*2*i));
    const header=Buffer.alloc(44);
    header.write("RIFF");header.writeUInt32LE(audio.length+36,4);header.write("WAVEfmt ",8);
    header.writeUInt32LE(16,16);header.writeUInt16LE(1,20);header.writeUInt16LE(1,22);
    header.writeUInt32LE(rate,24);header.writeUInt32LE(rate*2,28);
    header.writeUInt16LE(2,32);header.writeUInt16LE(16,34);header.write("data",36);header.writeUInt32LE(audio.length,40);
    return {seconds,wave:Buffer.concat([header,audio])};
  }finally{await fs.rm(temp,{recursive:true,force:true})}
}
