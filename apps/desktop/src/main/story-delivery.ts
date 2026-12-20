import {narrate} from "./narration.ts";
import fs from "node:fs/promises";
import path from "node:path";
import {constants} from "node:fs";
import {createHash} from "node:crypto";
import {checkedStoryFiles} from "./story-tools.ts";
import {encodeVideo} from "./video-encoder.ts";

const hash=(bytes:Buffer|string)=>createHash("sha256").update(bytes).digest("hex");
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
function subtitles(lines:string[],seconds:number){
  const time=(i:number)=>"00:"+String(Math.floor(i*seconds/60)).padStart(2,"0")+":"+String(i*seconds%60).padStart(2,"0")+",000";
  return lines.map((line,i)=>[i+1,time(i)+" --> "+time(i+1),line,""].join("\n")).join("\n");
}
const names=["01-封面.png","02-图文.png","03-图文.png","04-图文.png"];
async function snapshot(folder:string){
  const info=JSON.parse((await read(folder,"作品.json")).toString());
  const title=info.title;
  const text=(await read(folder,"正文.md")).toString();
  const pages=await Promise.all(names.map(n=>read(folder,n,12*1024*1024)));
  checkedStoryFiles(pages,text);
  const lines=text.split("\n");
  if(typeof title!=="string"||!title.trim()||/[\r\n]/.test(title)||lines.length!==4||lines.some(s=>!s.trim()))throw Error("文案不完整");
  const version=edition(title,text,pages);
  if(info.edition!==undefined&&info.edition!==version)throw Error("版本已变更");
  return {title,text,pages,lines,version};
}
// One atomic local receipt per target, format and source edition. No remote action.
export async function prepare(folder:string,format:"images"|"video"|"voice",readOnly=false){
  const {title,text,pages,lines,version}=await snapshot(folder);
  const destination=path.join(folder,format==="voice"?"中文配音":format==="video"?"小红书视频":"小红书图文");
  const copy=Buffer.from(title+"\n\n"+text);
  const entries=new Map<string,Buffer>([["发布文案.txt",copy]]);
  if(format==="images")names.forEach((name,i)=>entries.set(name,pages[i]));
  else {
    entries.set(names[0],pages[0]);

  }
  const existed=await fs.lstat(destination).catch(e=>{if(e.code!=="ENOENT")throw e;return null});
  if(readOnly&&!existed)throw Error("交接文件尚未生成");
  if(existed&&!existed.isDirectory())throw Error("交付目录不可用");
  let seconds=3;
  let audio:Buffer|undefined;
  if(format==="voice"){
    audio=existed?await read(destination,"旁白.wav",4*1024*1024):(await narrate(folder,lines)).wave;
    seconds=(audio.length-44)/(44100*4);
    if(!Number.isInteger(seconds)||seconds<3||seconds>16)throw Error("配音时长无效");
    names.slice(1).forEach((name,i)=>entries.set(name,pages[i+1]));
  }
  if(format!=="images"){
    entries.set("字幕.srt",Buffer.from(subtitles(lines,seconds)));
    if(audio)entries.set("旁白.wav",audio);
    entries.set("视频.mp4",existed?await read(destination,"视频.mp4",128*1024*1024):await encodeVideo(pages,seconds,audio));
  }
  const receipt=Buffer.from(JSON.stringify({version,platform:"xiaohongshu",format,status:"local-only",
    files:[...entries].map(([name,bytes])=>({name,sha256:hash(bytes)}))},null,2));
  entries.set("交接清单.json",receipt);
  const staging=existed?destination:await fs.mkdtemp(path.join(folder,".prepare-"));
  try{
    for(const [name,bytes] of entries){
      if(!existed)await fs.writeFile(path.join(staging,name),bytes,{flag:"wx",mode:0o600});
      if(!(await read(staging,name,128*1024*1024)).equals(bytes))throw Error("交接内容变化");
    }
    if((await fs.readdir(staging)).length!==entries.size||(await snapshot(folder)).version!==version)throw Error("请重新核对版本");
    if(!existed)await fs.rename(staging,destination);
    return {title,text,seconds,media:format==="images"?pages:[entries.get("视频.mp4")!],destination,reused:!!existed,version,video:readOnly?entries.get("视频.mp4"):undefined};
  }catch(error){
    if(!existed)await fs.rm(staging,{recursive:true,force:true});
    throw error;
  }
}
