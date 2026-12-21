import type {Writable} from "node:stream";
import {spawn, type StdioOptions} from "node:child_process";
import {realpath,access} from "node:fs/promises";

// No shell, user paths, URLs, inherited keys or filesystem output.
const profile=`
(version 1)
(deny default)
(allow process-exec (literal (param "TOOL")))
(allow file-read* (subpath "/usr/lib") (subpath "/System") (subpath "/opt/homebrew/Cellar") (subpath "/opt/homebrew/opt") (subpath "/Library/Apple") (literal "/dev/null") (literal "/dev/urandom"))
(allow sysctl-read mach-lookup)
(allow file-map-executable file-read-metadata)(allow file-read-data (literal "/"))
`;
async function executable(name:"ffmpeg"|"ffprobe"){
  if(process.platform!=="darwin")throw Error("当前隔离编码仅支持 macOS。");
  await access("/usr/bin/sandbox-exec");
  const tool=await realpath("/opt/homebrew/bin/"+name);
  if(!tool.startsWith("/opt/homebrew/Cellar/ffmpeg/")||!tool.endsWith("/bin/"+name))throw Error("编码程序位置不受支持。");
  return tool;
}
export async function videoAvailable(){
  try{await Promise.all([executable("ffmpeg"),executable("ffprobe")]);return true}
  catch{return false}
}
async function pipe(name:"ffmpeg"|"ffprobe",args:string[],data:Buffer,extras:readonly Buffer[]=[]){
  const tool=await executable(name);
  return new Promise<Buffer>((resolve,reject)=>{
    const stdio=["pipe","pipe","ignore",...extras.map(()=>"pipe")] as StdioOptions;
    const child=spawn("/usr/bin/sandbox-exec",["-D","TOOL="+tool,"-p",profile,tool,"-v","error",...args],
      {cwd:"/",env:{LANG:"C"},timeout:60000,killSignal:"SIGKILL",stdio});
    const chunks:Buffer[]=[];
    let size=0;
    child.stdout!.on("data",(block:Buffer)=>{
      size+=block.length;
      if(size>128*1024*1024)child.kill("SIGKILL");
      else chunks.push(block);
    });
    child.on("error",reject);
    child.stdin!.on("error",(error:NodeJS.ErrnoException)=>{if(error.code!=="EPIPE")reject(error);});
    child.on("close",(code:number|null)=>code===0&&size?resolve(Buffer.concat(chunks)):reject(Error("视频工具未能完成任务。")));
    child.stdin!.end(data);
    extras.forEach((extra,index)=>{
      const stream=child.stdio[3+index] as Writable|undefined;
      stream?.on("error",reject);
      stream?.end(extra);
    });
  });
}
export type VideoProbe={width:number;height:number;fps:number;frames:number;codec:string};
export async function inspectVideo(movie:Buffer):Promise<VideoProbe>{
  const check=await pipe("ffprobe",["-protocol_whitelist","pipe","-f","mov","-count_frames","-show_entries",
    "stream=codec_name,width,height,nb_read_frames,r_frame_rate","-of","json","pipe:0"],movie);
  const parsed=JSON.parse(check.toString()) as {streams?:Array<Record<string,unknown>>};
  const v=parsed.streams?.[0];
  if(!v||typeof v.width!=="number"||typeof v.height!=="number"||typeof v.codec_name!=="string"||typeof v.r_frame_rate!=="string")throw Error("视频帧校验失败。");
  const parts=v.r_frame_rate.split("/").map(Number);
  const fps=parts.length===2&&parts[1]?parts[0]!/parts[1]:Number(v.r_frame_rate);
  const frames=Number(v.nb_read_frames);
  if(!Number.isFinite(fps)||!Number.isInteger(frames))throw Error("视频帧校验失败。");
  return {width:v.width,height:v.height,fps,codec:v.codec_name,frames};
}
export async function decodeFirstFrame(movie:Buffer):Promise<Buffer>{
  const frame=await pipe("ffmpeg",["-nostdin","-protocol_whitelist","pipe","-f","mov","-i","pipe:0","-frames:v","1","-f","image2pipe","-vcodec","png","pipe:1"],movie);
  if(frame.length<50||frame.subarray(0,8).toString("hex")!=="89504e470d0a1a0a")throw Error("视频解码校验失败。");
  return frame;
}
export async function encodeVideo(pages:Buffer[],seconds:number|readonly number[]=3,audio?:Buffer){
  if(!pages.length)throw Error("没有可编码的画面。");
  const durations=typeof seconds==="number"?pages.map(()=>seconds):[...seconds];
  if(durations.length!==pages.length||durations.some(value=>!Number.isFinite(value)||value<=0))throw Error("视频帧时长无效。");
  const frameCounts=durations.map(value=>Math.max(1,Math.round(value*25)));
  const totalFrames=frameCounts.reduce((sum,count)=>sum+count,0);
  const totalSeconds=totalFrames/25;
  const points=[0];
  for(const count of frameCounts)points.push(points.at(-1)!+count);
  let expr=String(points.at(-1));
  for(let index=points.length-2;index>=0;index--)expr=`if(eq(N,${index}),${points[index]},${expr})`;
  const args=["-nostdin","-protocol_whitelist","pipe","-f","image2pipe","-framerate","25","-c:v","png","-i","pipe:0"];
  if(audio)args.push("-f","wav","-i","pipe:3");
  args.push("-filter_complex",`[0:v]setpts='${expr}',fps=25,format=yuv420p[v]`,
    "-map","[v]",...(audio?["-map","1:a:0","-c:a","aac","-b:a","96k"]:[]),
    "-threads","3","-c:v","libx264","-preset","veryfast","-movflags","frag_keyframe+empty_moov","-f","mp4","pipe:1");
  const movie=await pipe("ffmpeg",args,Buffer.concat([...pages,pages.at(-1)!]),audio?[audio]:[]);
  const check=await pipe("ffprobe",["-protocol_whitelist","pipe","-f","mov","-count_frames","-show_entries",
    "stream=codec_name,width,height,nb_read_frames,r_frame_rate","-of","json","pipe:0"],movie);
  const {streams}=JSON.parse(check.toString());
  const v=streams[0];
  if(streams.length!==(audio?2:1)||(audio&&(streams[1]?.codec_name!=="aac"||Number(streams[1].nb_read_frames)<totalSeconds*20))||v.codec_name!=="h264"||v.width!==1080||v.height!==1440||v.r_frame_rate!=="25/1"||Number(v.nb_read_frames)!==totalFrames)
    throw Error("视频帧校验失败。");
  return movie;
}
