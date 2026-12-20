import {citation} from "./citation.ts";
import {readingPage} from "./reading-page.ts";
import {WebContentsView,type BrowserWindow} from "electron";
import {randomUUID} from "node:crypto";
import {fail,isRecord,ok} from "./ipc-result.ts";
import type {IpcHandlers} from "./ipc-types.ts";

declare const __ARTICLE__:string;
function https(raw:string){
  try{
    const u=new URL(raw);
    return u.protocol==="https:"&&!u.username&&!u.password;
  }catch{return false}
}

export function sidePage(win:BrowserWindow):IpcHandlers["web:side"]{
  let view:WebContentsView|undefined, owner="", generation=0, ready=false;
  let snapshot:{article:string;at:Date;original:string;final:string;generation:number}|undefined;
  let original="";
  function close(){
    snapshot=undefined;
    ready=false;
    generation++;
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
    if(!isRecord(input)||typeof input.id!=="string")return invalid();
    if(input.op==="open"){
      close();
      owner=input.id;
      if(input.text!==undefined&&typeof input.text!=="string")return invalid();
      const text=typeof input.text==="string"?input.text:undefined;
      const local=text!==undefined;
      const raw=text!==undefined?"data:text/html;charset=utf-8,"+encodeURIComponent(readingPage(text.slice(0,16000))):input.url;
      if(typeof raw!=="string"||(!local&&!https(raw)))return invalid();
      const url=raw;
      original=local?"作品网页":url;
      const current=new WebContentsView({webPreferences:{partition:"reader-"+randomUUID(),sandbox:true,contextIsolation:true,nodeIntegration:false,webSecurity:true}});
      view=current;
      ready=false;
      const wc=current.webContents;
      wc.session.setPermissionRequestHandler((_w,_p,reply)=>reply(false));
      wc.session.setPermissionCheckHandler(()=>false);
      wc.session.on("will-download",e=>e.preventDefault());
      wc.session.webRequest.onBeforeRequest((r,reply)=>reply({cancel:local?r.url!==url:!https(r.url)||(r.resourceType==="mainFrame"&&new URL(r.url).origin!==new URL(url).origin)}));
      wc.setWindowOpenHandler(()=>({action:"deny"}));
      wc.on("will-navigate",e=>e.preventDefault());
      wc.on("did-start-navigation",()=>{if(view===current)generation++});
      try{
        await wc.loadURL(url);
        if(view!==current)return invalid();
        ready=true;
        win.contentView.addChildView(current);
        return ok(local?"作品网页":new URL(wc.getURL()).origin);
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
      const [x,y,w,h]=[input.x,input.y,input.width,input.height].map(n=>Math.round(Number(n)));
      if(![x,y,w,h].every(Number.isFinite)||x<0||y<50||x>=width||y>=height||w<1||h<1)return invalid();
      view.setBounds({x,y,width:Math.min(w,width-x),height:Math.min(h,height-y)});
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
      text=await target.webContents.executeJavaScriptInIsolatedWorld(1001,[{code:"(()=>{"+__ARTICLE__+"\nreturn Reader.extract()})()"}]);
    }catch{
      return fail("INVALID_PAYLOAD","未读到可引用的正文。");
    }
    if(view!==target||!ready||before!==generation||typeof text!=="string"||!text.trim())return fail("INVALID_PAYLOAD","未读到可引用的正文。");
    snapshot={article:text,at:new Date(),generation,original,final:original==="作品网页"?original:target.webContents.getURL()};
    return ok(text.slice(0,16000));
  };
}
