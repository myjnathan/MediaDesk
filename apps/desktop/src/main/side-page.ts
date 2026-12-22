import {citation} from "./citation.ts";
import {readingPage} from "./reading-page.ts";
import {WebContentsView,type BrowserWindow} from "electron";
import {randomUUID} from "node:crypto";
import {fail,isRecord,ok} from "./ipc-result.ts";
import type {IpcHandlers} from "./ipc-types.ts";
import {
  clampPaneBounds,
  clipExcerpt,
  isAllowedPageRequest,
  isHttpsUrl,
  LOCAL_PAGE_NAME,
  sameHttpsOrigin,
} from "./side-page-policy.ts";

const LOCAL_PAGE_PREFIX="data:text/html;charset=utf-8,";
const ARTICLE_EXTRACT_SCRIPT=`(()=>{
  const doc=document.implementation.createHTMLDocument((document.title||"").slice(0,160));
  const article=doc.createElement("article");
  doc.body.append(article);
  let remaining=64000;
  for(const el of document.querySelectorAll("h1,h2,h3,p,li,pre,blockquote")){
    if(!remaining)break;
    if(el.closest("nav,aside,footer,form,[contenteditable],[hidden],[aria-hidden=true]")||!el.getClientRects().length||el.querySelector("input,textarea,select,[contenteditable],p,li"))continue;
    const text=(el.innerText||el.textContent||"").trim().slice(0,remaining);
    if(!text)continue;
    const p=doc.createElement("p");
    p.textContent=text+"\\n";
    article.append(p);
    remaining-=text.length;
  }
  return (article.textContent||"").slice(0,16000);
})()`;

export function sidePage(win:BrowserWindow):IpcHandlers["web:side"]{
  let view:WebContentsView|undefined, owner="", generation=0, ready=false;
  let snapshot:{article:string;at:Date;original:string;final:string;generation:number}|undefined;
  let original="";
  function close(){
    snapshot=undefined;
    ready=false;
    generation++;
    owner="";
    original="";
    const old=view;
    view=undefined;
    if(!old)return;
    if(!win.isDestroyed())win.contentView.removeChildView(old);
    if(!old.webContents.isDestroyed())old.webContents.close();
  }
  win.on("closed",close);
  win.webContents.on("did-start-navigation",close);
  return async input=>{
    const invalid=()=>fail("INVALID_PAYLOAD","请打开 HTTPS 网页或选择作品网页。");
    if(!isRecord(input)||typeof input.id!=="string"||input.id.length<1)return invalid();
    if(input.op==="open"){
      if(input.text!==undefined&&typeof input.text!=="string")return invalid();
      const text=typeof input.text==="string"?input.text:undefined;
      const local=text!==undefined;
      const url=local?LOCAL_PAGE_PREFIX+encodeURIComponent(readingPage(clipExcerpt(text))):input.url;
      if(typeof url!=="string"||(!local&&!isHttpsUrl(url)))return invalid();
      close();
      owner=input.id;
      original=local?LOCAL_PAGE_NAME:url;
      const current=new WebContentsView({webPreferences:{partition:"reader-"+randomUUID(),sandbox:true,contextIsolation:true,nodeIntegration:false,webSecurity:true}});
      view=current;
      ready=false;
      const wc=current.webContents;
      const policy={local,url};
      wc.session.setPermissionRequestHandler((_w,_p,reply)=>reply(false));
      wc.session.setPermissionCheckHandler(()=>false);
      wc.session.on("will-download",e=>e.preventDefault());
      wc.session.webRequest.onBeforeRequest((r,reply)=>reply({cancel:!isAllowedPageRequest(r.url,r.resourceType,policy)}));
      wc.setWindowOpenHandler(()=>({action:"deny"}));
      wc.on("will-navigate",e=>e.preventDefault());
      wc.on("did-start-navigation",()=>{if(view===current)generation++});
      try{
        await wc.loadURL(url);
        if(view!==current)return invalid();
        const landed=wc.getURL();
        if(!local&&!sameHttpsOrigin(url,landed))throw new Error("side-page: origin changed");
        ready=true;
        win.contentView.addChildView(current);
        return ok(local?LOCAL_PAGE_NAME:new URL(landed).origin);
      }catch{
        if(view===current)close();
        return fail("INVALID_PAYLOAD","网页加载失败，请检查地址或网络。");
      }
    }
    if(input.id!==owner)return invalid();
    if(input.op==="close"){close();return ok(true)}
    if(!view)return invalid();
    if(input.op==="bounds"){
      const {width,height}=win.getContentBounds();
      const bounds=clampPaneBounds(input,width,height);
      if(!bounds)return invalid();
      view.setBounds(bounds);
      return ok(true);
    }
    if(input.op==="cite"){
      if(!snapshot||generation!==snapshot.generation||typeof input.selection!=="string")return invalid();
      try{
        return ok(citation(snapshot.original,snapshot.final,snapshot.article,input.selection,snapshot.at));
      }catch{return fail("INVALID_PAYLOAD","请在本页重新选择 1 至 1200 字的连续原文。")}
    }
    if(input.op!=="read")return invalid();
    snapshot=undefined;
    const target=view;
    if(!target||!ready)return fail("INVALID_PAYLOAD","未读到可引用的正文。");
    const before=generation;
    let text:unknown;
    try{
      text=await target.webContents.executeJavaScriptInIsolatedWorld(1001,[{code:ARTICLE_EXTRACT_SCRIPT}]);
    }catch{
      return fail("INVALID_PAYLOAD","未读到可引用的正文。");
    }
    if(view!==target||!ready||before!==generation||typeof text!=="string")return fail("INVALID_PAYLOAD","未读到可引用的正文。");
    const excerpt=clipExcerpt(text);
    if(!excerpt.trim())return fail("INVALID_PAYLOAD","未读到可引用的正文。");
    snapshot={article:excerpt,at:new Date(),generation,original,final:original===LOCAL_PAGE_NAME?original:target.webContents.getURL()};
    return ok(excerpt);
  };
}
