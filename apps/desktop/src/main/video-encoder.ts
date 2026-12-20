import type {Writable} from "node:stream";
import {spawn} from "node:child_process";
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
async function pipe(name:"ffmpeg"|"ffprobe",args:string[],data:Buffer,audio?:Buffer){
  const tool=await executable(name);
  return new Promise<Buffer>((resolve,reject)=>{
    const child=spawn("/usr/bin/sandbox-exec",["-D","TOOL="+tool,"-p",profile,tool,"-v","error",...args],
      {cwd:"/",env:{LANG:"C"},timeout:60000,killSignal:"SIGKILL",stdio:["pipe","pipe","ignore","pipe"]});
    const chunks:Buffer[]=[];
    let size=0;
    child.stdout!.on("data",(block:Buffer)=>{
      size+=block.length;
      if(size>128*1024*1024)child.kill("SIGKILL");
      else chunks.push(block);
    });
    child.on("error",reject);
    child.stdin!.on("error",reject);
    child.on("close",code=>code===0&&size?resolve(Buffer.concat(chunks)):reject(Error("视频工具未能完成任务。")));
    const extra=child.stdio[3] as Writable;
    extra.on("error",reject);extra.end(audio);
    child.stdin!.end(data);
  });
}
export async function encodeVideo(pages:Buffer[],seconds=3,audio?:Buffer){
  const movie=await pipe("ffmpeg",["-nostdin","-protocol_whitelist","pipe","-f","image2pipe","-framerate","1/"+seconds,
    "-c:v","png","-i","pipe:0",...(audio?["-protocol_whitelist","pipe","-f","wav","-i","pipe:3","-c:a","aac","-b:a","96k"]:[]),"-vf","fps=25,format=yuv420p","-threads","3","-c:v","libx264","-preset","veryfast",
    "-movflags","frag_keyframe+empty_moov","-f","mp4","pipe:1"],Buffer.concat(pages),audio);
  const check=await pipe("ffprobe",["-protocol_whitelist","pipe","-f","mov","-count_frames","-show_entries",
    "stream=codec_name,width,height,nb_read_frames,r_frame_rate","-of","json","pipe:0"],movie);
  const {streams}=JSON.parse(check.toString());
  const v=streams[0];
  if(streams.length!==(audio?2:1)||(audio&&(streams[1]?.codec_name!=="aac"||Number(streams[1].nb_read_frames)<seconds*4*20))||v.codec_name!=="h264"||v.width!==1080||v.height!==1440||v.r_frame_rate!=="25/1"||Number(v.nb_read_frames)!==seconds*100)
    throw Error("视频帧校验失败。");
  return movie;
}
