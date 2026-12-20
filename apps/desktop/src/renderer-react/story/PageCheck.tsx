import {work} from "./art.ts";
import {createCheckTrace,isSafeCheckTarget,shouldContinueStep} from "./page-check-guard.ts";
import {useLayoutEffect,useRef,useState} from "react";

export function PageCheck({report}:{report:(message:string)=>void}){
  const root=useRef<HTMLButtonElement>(null);
  const [running,start]=useState(false);
  useLayoutEffect(()=>{
    if(!running)return;
    const main=root.current?.closest("main");
    if(!main)return;
    const buttons=Array.from(main.querySelectorAll<HTMLButtonElement>(".story-strip button"));
    const trace=createCheckTrace();
    let timer=0,ended=false,activeIndex=0;
    function stop(reason:string){
      if(ended)return;
      ended=true;
      clearTimeout(timer);
      report(reason);
      start(false);
    }
    function halt(index:number,reason:string,message=reason){
      if(ended)return;
      trace.record({index,status:"stopped",reason});
      stop(message);
    }
    const blur=()=>halt(activeIndex,"窗口失焦，已停止检查。");
    const takeover=(event:Event)=>{if(event.target!==root.current)halt(activeIndex,"已停止检查，已交还操作。")};
    const observe=()=>work<number|null>("focus-token").catch(()=>null);
    const initial=observe();
    async function stillActive(){
      const token=await initial;
      const current=await observe();
      return shouldContinueStep({
        ended,
        hidden:document.hidden||document.visibilityState!=="visible",
        focused:document.hasFocus(),
        initialToken:token,
        currentToken:current,
      });
    }
    const visibility=()=>{if(document.hidden)blur()};
    async function step(i:number){
      if(ended)return;
      activeIndex=i;
      const active=await stillActive();
      if(!active.ok)return halt(i,active.reason,"窗口失焦，已停止检查。");
      if(ended)return;
      const button=buttons[i];
      if(!button)return halt(i,"页面已变化，已停止检查。");
      const image=button.querySelector("img");
      const expected=image?.src;
      const label=(button.getAttribute("aria-label")||button.textContent||"").trim();
      if(!isSafeCheckTarget({
        disabled:button.disabled,
        visible:button.getClientRects().length>0,
        label,
        hasImage:Boolean(expected),
      }))return halt(i,"目标按钮不安全，已停止检查。");
      if(!expected)return halt(i,"页面已变化，已停止检查。");
      button.click();
      timer=window.setTimeout(async()=>{
        if(ended)return;
        const current=await stillActive();
        if(!current.ok)return halt(i,current.reason,"窗口失焦，已停止检查。");
        if(ended)return;
        const img=main?.querySelector<HTMLImageElement>(".story-board img");
        if(button.getAttribute("aria-pressed")!=="true"||img?.src!==expected||!img.naturalWidth){
          return halt(i,"第 "+(i+1)+" 张图未正确显示，检查已停。");
        }
        trace.record({index:i,status:"ok"});
        if(i+1===buttons.length)stop("已核对 "+buttons.length+" 张图的顺序和显示。");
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
