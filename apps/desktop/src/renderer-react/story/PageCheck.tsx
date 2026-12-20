import {work} from "./art.ts";
import {useLayoutEffect,useRef,useState} from "react";

export function PageCheck({report}:{report:(message:string)=>void}){
  const root=useRef<HTMLButtonElement>(null);
  const [running,start]=useState(false);
  useLayoutEffect(()=>{
    if(!running)return;
    const main=root.current?.closest("main");
    if(!main)return;
    const buttons=Array.from(main.querySelectorAll<HTMLButtonElement>(".story-strip button"));
    let timer=0,ended=false;
    function stop(reason:string){
      if(ended)return;
      ended=true;
      clearTimeout(timer);
      report(reason);
      start(false);
    }
    const blur=()=>stop("窗口失焦，已停止检查。");
    const takeover=(event:Event)=>{if(event.target!==root.current)stop("已停止检查，已交还操作。")};
    const observe=()=>work<number|null>("focus-token").catch(()=>null);
    const initial=observe();
    async function stillActive(){
      const token=await initial;
      const current=await observe();
      return !ended&&token!==null&&token===current&&document.visibilityState==="visible"&&document.hasFocus();
    }
    const visibility=()=>{if(document.hidden)blur()};
    async function step(i:number){
      if(ended)return;
      if(!await stillActive())return blur();
      const button=buttons[i];
      const expected=button?.querySelector("img")?.src;
      if(!button||!expected||button.disabled||!button.getClientRects().length)return stop("页面已变化，已停止检查。");
      button.click();
      timer=window.setTimeout(async()=>{
        if(!await stillActive())return blur();
        const img=main?.querySelector<HTMLImageElement>(".story-board img");
        if(button.getAttribute("aria-pressed")!=="true"||img?.src!==expected||!img.naturalWidth){
          stop("第 "+(i+1)+" 张图未正确显示，检查已停。");
        }else if(i+1===buttons.length)stop("已核对 "+buttons.length+" 张图的顺序和显示。");
        else step(i+1);
      },450);
    }
    document.addEventListener("visibilitychange",visibility);
    window.addEventListener("blur",blur);
    window.addEventListener("workspace-interrupted",blur);
    window.addEventListener("pointerdown",takeover,true);
    window.addEventListener("keydown",takeover,true);
    timer=window.setTimeout(()=>step(0),200);
    return ()=>{
      ended=true;clearTimeout(timer);
      document.removeEventListener("visibilitychange",visibility);
      window.removeEventListener("blur",blur);
      window.removeEventListener("workspace-interrupted",blur);
      window.removeEventListener("pointerdown",takeover,true);
      window.removeEventListener("keydown",takeover,true);
    };
  },[running,report]);
  return <button ref={root} onClick={()=>{
    report(running?"已停止检查，已交还操作。":"正在逐页核对…");
    start(!running);
  }}>{running?"停止检查":"逐页检查"}</button>;
}
