import fs from "node:fs/promises";
import path from "node:path";
import {createHash,randomBytes} from "node:crypto";
import {XHS_PROFILE_URL,XHS_PUBLISH_URL} from "../adapters/xiaohongshu-driver.ts";
import type {SessionWindow} from "./session-types.ts";
import type {prepare} from "./story-delivery.ts";

type Work=Awaited<ReturnType<typeof prepare>>;
const origin="https://creator.xiaohongshu.com";
const digest=(value:string|Buffer)=>createHash("sha256").update(value).digest("hex");
const clean=(s:string)=>s.replace(/\s+/g,"");
const PENDING_MESSAGE="未能核实草稿完整内容，保持待核实状态，未重发。";

export interface DraftMedia{
  index?: number;
  sha256?: string;
  size?: number;
  name?: string;
}
export interface DraftReadback{
  accountId?: string | null;
  version?: string | null;
  title?: string | null;
  body?: string | null;
  media?: DraftMedia[] | null;
}
interface ExpectedDraft{
  accountId: string;
  version: string;
  title: string;
  body: string;
  media: Array<{index: number; sha256: string; size: number}>;
}
type DraftCheck=
  | {state:"verified"}
  | {state:"pending";reason:string}
  | {state:"rejected";reason:string};
type RecordState=(state:string,exclusive?:boolean)=>Promise<void>;

function expectedDraft(accountId:string,work:Work):ExpectedDraft{
  return {
    accountId,
    version:work.version,
    title:work.title,
    body:work.text,
    media:work.media.map((bytes,index)=>{
      const buffer=Buffer.from(bytes);
      return {index,sha256:digest(buffer),size:buffer.length};
    }),
  };
}

function verifyReadback(expected:ExpectedDraft,readback:DraftReadback|null):DraftCheck{
  if(!readback||typeof readback!=="object")return {state:"pending",reason:PENDING_MESSAGE};
  const {accountId,version,title,body,media}=readback;
  if(
    typeof accountId!=="string"||!accountId.trim()||
    typeof version!=="string"||!version.trim()||
    typeof title!=="string"||!title.trim()||
    typeof body!=="string"||!body.trim()||
    !Array.isArray(media)||
    media.some(item=>!item||typeof item!=="object"||typeof item.sha256!=="string"||!item.sha256.trim())
  )return {state:"pending",reason:PENDING_MESSAGE};
  if(accountId!==expected.accountId)return {state:"rejected",reason:"账号与本次交付不符，已拒绝确认草稿，未公开发布。"};
  if(version!==expected.version)return {state:"rejected",reason:"版本与本次交付不符，已拒绝确认草稿，未公开发布。"};
  if(clean(title)!==clean(expected.title))return {state:"rejected",reason:"未通过标题核对，已拒绝确认草稿，未公开发布。"};
  if(clean(body)!==clean(expected.body))return {state:"rejected",reason:"未通过正文核对，已拒绝确认草稿，未公开发布。"};
  if(media.length!==expected.media.length)return {state:"rejected",reason:"未通过素材数量核对，已拒绝确认草稿，未公开发布。"};
  for(const [index,item] of media.entries()){
    const want=expected.media[index]!;
    if(item.sha256!==want.sha256||(typeof item.size==="number"&&item.size!==want.size))
      return {state:"rejected",reason:"未通过素材顺序核对，已拒绝确认草稿，未公开发布。"};
  }
  return {state:"verified"};
}

async function evaluate<T>(win:SessionWindow,code:string):Promise<T>{
  if(win.isDestroyed()||new URL(win.currentUrl()).origin!==origin)throw Error("请在小红书登录，完成验证后重试。");
  let timer:ReturnType<typeof setTimeout>|undefined;
  try{
    return await Promise.race([win.evaluate(`(async()=>{
      if(location.origin!==${JSON.stringify(origin)})throw Error("origin");
      const clean=s=>s.replace(/\\s+/g,"");
      const visible=e=>e&&e.getClientRects().length&&getComputedStyle(e).visibility!=="hidden";
      const one=(selectors,test)=>Array.from(document.querySelectorAll(selectors)).find(e=>visible(e)&&test(e));
      const wait=async fn=>{for(let i=0;i<80;i++){const value=fn();if(value)return value;await new Promise(r=>setTimeout(r,250))}return null};
      ${code}
    })()`),new Promise<never>((_,fail)=>{timer=setTimeout(()=>fail(Error("页面响应超时")),26000)})]) as T;
  }finally{clearTimeout(timer)}
}

async function identity(win:SessionWindow){
  const value=await evaluate<string>(win,`
    const account=await fetch(${JSON.stringify(XHS_PROFILE_URL)},{credentials:"include"})
      .then(r=>r.json()).then(r=>r.data).catch(()=>null);
    const id=account?.user_id||account?.userId||account?.id||account?.red_id;
    if(id)return "id:"+String(id);
    return await wait(()=>{
      const avatar=one('img',el=>{
        const r=el.getBoundingClientRect();
        return r.top>=0&&r.top<100&&r.left>innerWidth/2&&r.height>=20&&r.height<=80&&el.src.startsWith("https:");
      });
      if(!avatar)return null;
      let root=avatar.parentElement;
      for(let depth=0;root&&depth<5;depth++,root=root.parentElement){
        const name=root.innerText.trim();
        if(name&&name.length<=80&&!name.includes("\\n")&&!name.includes("登录")&&!name.includes("创作服务平台"))
          return "profile:"+name+"|"+new URL(avatar.src).pathname;
      }
      return null;
    });
  `);
  if(!value||typeof value!=="string")throw Error("无法核实小红书账号，请先登录。");
  return digest(value);
}

async function findDraft(win:SessionWindow,title:string,movie:boolean):Promise<DraftReadback|null>{
  return evaluate<DraftReadback|null>(win,`
    const trigger=await wait(()=>Array.from(document.querySelectorAll("span,button,div,a"))
      .filter(e=>visible(e)&&/^草稿箱[（(]\\d+[)）]$/.test(clean(e.innerText))).pop());
    if(!trigger)throw Error("未找到草稿箱入口");
    trigger.click();
    const drawer=await wait(()=>one("h6,h5,h4,div,p,span",e=>clean(e.innerText)==="草稿箱"||e.innerText.startsWith("草稿存储于")));
    if(!drawer)throw Error("未展开草稿箱，请在小红书确认");
    const group=${JSON.stringify(movie?"视频笔记":"图文笔记")};
    const tab=Array.from(document.querySelectorAll("span,button,div,a,li"))
      .filter(e=>visible(e)&&clean(e.innerText).startsWith(group)&&/^[（(]\\d+[)）]$/.test(clean(e.innerText).slice(group.length))).pop();
    if(tab){
      if(parseInt(clean(tab.innerText).slice(group.length+1),10)>=100)throw Error("草稿箱已满，未上传。");
      tab.click();
      if(!await wait(()=>document.body.innerText.includes(group+"最多支持")||document.body.innerText.includes("暂无草稿")||document.body.innerText.includes("保存于")))throw Error("未能核对草稿分组");
    }
    await new Promise(r=>setTimeout(r,1200));
    const wanted=clean(${JSON.stringify(title)});
    const parse=raw=>{try{return JSON.parse(raw)}catch{return null}};
    const structured=one("[data-xhs-draft-readback]",()=>true);
    if(structured){
      const raw=structured.getAttribute("data-xhs-draft-readback")||structured.textContent||"";
      const data=parse(raw);
      const items=Array.isArray(data)?data:data&&typeof data==="object"?[data]:[];
      const item=items.find(entry=>entry&&typeof entry==="object"&&clean(String(entry.title??""))===wanted);
      if(!item)return null;
      return {
        accountId:item.accountId??null,
        version:item.version??null,
        title:item.title??null,
        body:item.body??null,
        media:Array.isArray(item.media)?item.media.map(m=>({
          index:m&&typeof m.index==="number"?m.index:undefined,
          sha256:m&&typeof m.sha256==="string"?m.sha256:undefined,
          size:m&&typeof m.size==="number"?m.size:undefined,
          name:m&&typeof m.name==="string"?m.name:undefined,
        })):null,
      };
    }
    const matched=one("div,span,p,h3,a",e=>clean(e.innerText)===wanted);
    if(!matched)return null;
    return {title:matched.innerText.trim()};
  `);
}

async function upload(win:SessionWindow,work:Work,movie:boolean){
  const uploaded=await evaluate<boolean>(win,`
    const input=await wait(()=>Array.from(document.querySelectorAll('input[type=file]')).find(el=>
      ${movie?'/video|mp4/i':'/image|png|jpg/i'}.test(el.accept)));
    if(!input||input.files.length||document.querySelector('.tiptap.ProseMirror'))return false;
    const transfer=new DataTransfer();
    for(const [i,data] of ${JSON.stringify(work.media.map(v=>v.toString("base64")))}.entries()){
      const bytes=Uint8Array.from(atob(data),c=>c.charCodeAt(0));
      transfer.items.add(new File([bytes],String(i+1)+${movie?'".mp4"':'".png"'},{type:${movie?'"video/mp4"':'"image/png"'}}));
    }
    input.files=transfer.files;
    input.dispatchEvent(new Event("change",{bubbles:true}));
    return true;
  `);
  if(!uploaded)throw Error("未识别空白上传页，已停止。");
  return evaluate<boolean>(win,`
    const title=await wait(()=>one('input[placeholder*="标题"],input[maxlength="20"]',()=>true));
    const body=await wait(()=>one('.tiptap.ProseMirror,[contenteditable=true].ProseMirror',()=>true));
    if(!title||!body||title.value||body.innerText.trim())return false;
    const name=${JSON.stringify(work.title)},text=${JSON.stringify(work.text)};
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(title,name);
    title.dispatchEvent(new Event("input",{bubbles:true}));
    title.dispatchEvent(new Event("change",{bubbles:true}));
    body.focus();
    document.execCommand("insertText",false,text);
    await new Promise(r=>setTimeout(r,1300));
    return !!await wait(()=>{
      if(title.value!==name||clean(body.innerText)!==clean(text)||/上传中|上传失败|重新上传|审核失败|转码中/.test(document.body.innerText))return false;
      return ${movie?'!!document.querySelector("video, [class*=video-preview], [class*=video-info]")':'Array.from(document.querySelectorAll("img")).filter(i=>visible(i)&&i.naturalWidth>0&&i.naturalHeight>i.naturalWidth).length>=4 || /4\\s*\\/\\s*(?:18|9)/.test(document.body.innerText)'};
    });
  `);
}

async function verifyExisting(win:SessionWindow,expected:ExpectedDraft,movie:boolean,record:RecordState){
  const readback=await findDraft(win,expected.title,movie);
  const verdict=verifyReadback(expected,readback);
  if(verdict.state==="verified"){
    await record("verified");
    return "已在草稿箱核实完整草稿，未重复上传。";
  }
  await record(verdict.state);
  throw Error(verdict.reason);
}

export async function saveXhsDraft(open:(url:string)=>Promise<SessionWindow>,folder:string,work:Work,format:"images"|"video"|"voice"){
  const movie=format!=="images";
  const url=movie?XHS_PUBLISH_URL.replace("target=image","target=video"):XHS_PUBLISH_URL;
  const win=await open(url);
  const user=await identity(win);
  const key=digest([user,work.version,format].join("|"));
  const journal=path.join(folder,".xhs-"+key+".json");
  const record=async(state:string,exclusive=false)=>{
    const body=JSON.stringify({state,version:work.version,format,at:new Date().toISOString()});
    if(exclusive){
      await fs.writeFile(journal,body,{flag:"wx",mode:0o600});
      return;
    }
    const target=journal+`.${process.pid}.${randomBytes(4).toString("hex")}.tmp`;
    try{
      await fs.writeFile(target,body,{flag:"wx",mode:0o600});
      await fs.rename(target,journal);
    }catch(error){
      await fs.rm(target,{force:true}).catch(()=>undefined);
      throw error;
    }
  };
  const expected=expectedDraft(user,work);
  const prior=await fs.lstat(journal).catch(e=>{if(e.code!=="ENOENT")throw e;return null});
  if(prior)return verifyExisting(win,expected,movie,record);
  const ready=await evaluate<string>(win,`
    const box=await wait(()=>one("span,button,div",e=>/^草稿箱[（(]\\d+[)）]$/.test(clean(e.textContent))));
    return box?clean(box.textContent):"";
  `);
  if(!ready)throw Error("请先完成小红书登录或验证，未上传。");
  if(Number(ready.match(/\d+/)?.[0])>=100)throw Error("草稿箱已满，未上传。");
  if(!/[（(]0[)）]/.test(ready)){
    if(await findDraft(win,work.title,movie))throw Error("已有同名草稿，请核对后改名，未上传。");
    await win.loadURL(url);
  }
  if(await identity(win)!==user)throw Error("账号变化，已暂停。");
  await record("uploading",true);
  if(!await upload(win,work,movie))throw Error("素材或文案尚未核实，请检查编辑窗口，未点击保存。");
  if(await identity(win)!==user)throw Error("账号变化，已暂停保存。");
  await record("saving");
  let clicked=await evaluate<string>(win,`
    const guide=one("button,[role=button]",e=>e.getAttribute("aria-label")==="关闭新功能引导");
    if(guide)guide.click();
    const label=e=>(e.innerText||e.textContent||e.getAttribute("aria-label")||"").replace(/[\\s\\u200b-\\u200f\\ufeff]/g,"");
    const allowed=e=>/^(暂存离开|存草稿|保存草稿|存为草稿)$/.test(label(e));
    const locate=root=>{
      const nodes=Array.from(root.querySelectorAll("button,[role=button],.d-button,span,div,a"));
      for(const el of nodes.reverse()){
        if(!visible(el)||!allowed(el))continue;
        const btn=el.closest("button,[role=button],.d-button")||el;
        if(!allowed(btn)||btn.disabled||btn.getAttribute("aria-disabled")==="true"||btn.closest("[disabled]"))continue;
        return btn;
      }
      for(const el of root.querySelectorAll("*")){
        if(el.shadowRoot){const btn=locate(el.shadowRoot);if(btn)return btn}
      }
      return null;
    };
    await new Promise(r=>setTimeout(r,1500));
    const target=locate(document);
    const title=one('input[placeholder*="标题"],input[maxlength="20"]',()=>true);
    const body=one('.tiptap.ProseMirror,[contenteditable=true].ProseMirror',()=>true);
    if(title?.value!==${JSON.stringify(work.title)}||!body||clean(body.innerText)!==clean(${JSON.stringify(work.text)}))return "changed";
    if(/上传中|上传失败|转码中/.test(document.body.innerText))return "pending";
    if(!target||!target.isConnected||!allowed(target))return "missing";
    target.click();return "requested";
  `);
  if(clicked==="missing"&&win.clickDraftOnly&&await identity(win)===user&&await win.clickDraftOnly())clicked="requested";
  if(clicked!=="requested")throw Error(clicked==="changed"?"请核对已变化的标题或正文。":clicked==="pending"?"素材还在上传，请在原窗口核对。":"未识别可用的暂存按钮，请在编辑窗口核对。");
  const savedHere=await evaluate<boolean>(win,`
    return !!await wait(()=>document.body.innerText.includes("草稿存储于")&&
      one("div,span,p,h3,a",e=>clean(e.innerText)===clean(${JSON.stringify(work.title)})));
  `).catch(()=>false);
  let readback:DraftReadback|null;
  if(savedHere){
    if(await identity(win)!==user)throw Error("账号变化，请核对草稿箱。");
    readback=await findDraft(win,work.title,movie);
  }else{
    const check=await open(url);
    if(await identity(check)!==user)throw Error("账号变化，请核对草稿箱。");
    readback=await findDraft(check,work.title,movie);
  }
  const verdict=verifyReadback(expected,readback);
  if(verdict.state!=="verified"){
    await record(verdict.state);
    throw Error(verdict.reason);
  }
  await record("verified");
  return "已在小红书当前浏览器的本地草稿箱核对完整草稿，未公开发布。";
}
