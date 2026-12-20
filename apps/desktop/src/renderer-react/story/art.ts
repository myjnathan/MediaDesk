import { renderLesson, type Scene } from "../../../../../scripts/factory/render-lesson.mjs";
import { call } from "../ipc.ts";
import first from "../../../../../tests/fixtures/factory/thirds/response.txt?raw";
import second from "../../../../../tests/fixtures/factory/holdout/response.txt?raw";

export const examples = ["制作一篇给摄影新手看的三分构图教程，包含封面和三张示意图，正文不超过180字。","给摄影初学者设计留白构图教程，封面加三张独立示意图，正文不超过180字。","雨天手机摄影，封面加三张示例照片，每张一个机位和一个避坑动作，正文不超过180字。"];
export type Story = { goal:string; mode:string; pages:Scene[]; photos:string[]; notice:string; saved?:string };
export const work = <T,>(op:string, args:Record<string, unknown>={}) => call<T>("studio:works",{op,...args});
export function sample(n:number): Story {
  const pages:Scene[] = JSON.parse(n===1?second:first);
  if(n===2){
    const items = [
      ["雨天手机摄影","从倒影、雨滴和灯光，练习三个雨天机位。"],
      ["贴近水面拍倒影","蹲在积水边，镜头贴近水面，别挡住行人。"],
      ["隔窗对焦雨滴","靠窗点按一颗雨滴对焦，别让背景抢焦。"],
      ["路灯下拍雨丝","站在檐下对着路灯压低曝光，别让灯光过曝。"],
    ];
    pages.forEach((p,i)=>{[p.title,p.caption]=items[i]});
  }
  return {goal:examples[n],mode:n===2?"本地照片":"离线示例",pages,photos:[],notice:""};
}
export const count=(text:string)=>[...text.replace(/\s/g,"")].length;
export const body=(s:Story)=>s.pages.map(p=>p.caption).join("\n");
export const missing=(s:Story)=>s.mode==="本地照片"?3-new Set(s.photos.filter(Boolean)).size:0;
export function validate(s:Story) {
  if(missing(s)) throw Error("还缺 "+missing(s)+" 张不同的示例照片。");
  if(count(body(s))>180) throw Error("正文超过 180 字。");
  renderLesson(s.pages);
}
async function load(src:string) {
  const image=new Image();
  image.src=src;
  await image.decode();
  return image;
}
export async function photo(file:File){
  if(!/^image\/(jpeg|png|webp)$/.test(file.type)||file.size>20*1024*1024) throw Error("请选择 20 MB 以内的 JPG、PNG 或 WebP。");
  const url=URL.createObjectURL(file);
  try{
    const img=await load(url);
    const c=document.createElement("canvas"); c.width=c.height=960;
    const side=Math.min(img.width,img.height);
    c.getContext("2d")!.drawImage(img,(img.width-side)/2,(img.height-side)/2,side,side,0,0,960,960);
    return c.toDataURL("image/jpeg",0.93);
  }finally{URL.revokeObjectURL(url)}
}
export async function draw(s:Story) {
  const svg=renderLesson(s.pages);
  return Promise.all(svg.map(async (source,i)=>{
    const canvas=document.createElement("canvas"); canvas.width=1080;canvas.height=1440;
    const ctx=canvas.getContext("2d")!;
    ctx.drawImage(await load("data:image/svg+xml;charset=utf-8,"+encodeURIComponent(source)),0,0);
    if(s.mode==="本地照片"){
      const src=s.photos[Math.max(0,i-1)];
      ctx.fillStyle=getComputedStyle(document.documentElement).getPropertyValue("--story-photo-paper").trim();ctx.fillRect(60,220,960,960);
      if(src)ctx.drawImage(await load(src),60,220,960,960);
      else {ctx.fillStyle=getComputedStyle(document.documentElement).getPropertyValue("--story-photo-label").trim();ctx.font="42px sans-serif";ctx.fillText(i?"待补充示例照片 "+i:"封面将使用第一张照片",145,715)}
    }
    return canvas.toDataURL("image/png");
  }));
}
export async function saveStory(s:Story, images:string[], reel?:Uint8Array) {
  validate(s);
  const pages=images.map(src=>Uint8Array.from(atob(src.split(",")[1]),c=>c.charCodeAt(0)));
  const id=await work<string>("story-save",{pages,title:s.pages[0].title,text:body(s),notice:s.notice,reel});
  return verifyStory(id,s,images,reel);
}
export async function verifyStory(id:string,s:Story,images:string[],reel?:Uint8Array){
  for(let i=0;i<images.length;i++){
    const saved=await work<{image:string}>("read",{id,page:i});
    if(saved.image!==images[i]) throw Error("作品回读不一致，请在作品库检查。");
  }
  const copy=await work<{text:string;notice:string}>("read",{id,part:"copy"});
  if(copy.text!==body(s)||copy.notice!==s.notice)throw Error("正文或资料回读不一致，请检查作品。");
  if(reel){
    const check=await work<{video:Uint8Array}>("read",{id,part:"video"});
    if(check.video.length!==reel.length||!check.video.every((v,i)=>v===reel[i]))throw Error("短片回读失败。");
  }
  return id;
}

function database():Promise<IDBDatabase>{
  return new Promise((resolve,reject)=>{
    const req=indexedDB.open("MediaDeskStudio",1);
    req.onupgradeneeded=()=>req.result.createObjectStore("drafts");
    req.onsuccess=()=>resolve(req.result);
    req.onerror=()=>reject(req.error);
  })
}
export async function current(value?:Story|null):Promise<Story|undefined>{
  const db=await database();
  try{return await new Promise<Story|undefined>((resolve,reject)=>{
    const tx=db.transaction("drafts",value===undefined?"readonly":"readwrite");
    const store=tx.objectStore("drafts");
    const request=value===null?store.delete("active"):value?store.put(value,"active"):store.get("active");
    tx.oncomplete=()=>resolve(value??request.result);
    tx.onabort=()=>reject(tx.error);
  })}finally{db.close()}
}
