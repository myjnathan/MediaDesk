import {execFile} from "node:child_process";
import {promisify} from "node:util";
import path from "node:path";
import fs from "node:fs/promises";
const run=promisify(execFile);
export async function jianyingInstalled(){
  if(process.platform!=="darwin")return false;
  try{
    const {stdout}=await run("/usr/bin/mdfind",['kMDItemCFBundleIdentifier == "com.lemon.lvpro"'],{timeout:4000});
    return stdout.split("\n").some(p=>p.endsWith(".app")&&p.startsWith("/Applications/"));
  }catch{return false}
}
export async function sendToEditor(dir:string){
  if(!await jianyingInstalled())return false;
  const movie=path.join(dir,"视频.mp4");
  if(!(await fs.lstat(movie)).isFile())throw Error("缺少视频");
  await run("/usr/bin/open",["-b","com.lemon.lvpro",movie],{timeout:15000});
  return true;
}
