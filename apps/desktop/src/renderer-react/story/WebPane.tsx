import {useEffect,useRef,useState} from "react";
import {call,errorText} from "../ipc.ts";

export function WebPane({page,close,cite}:{page:string;close:()=>void;cite?:(text:string,name:string,reference:string)=>void}){
  const [id]=useState(()=>crypto.randomUUID());
  const excerpt=useRef<HTMLTextAreaElement>(null);
  async function choose(){
    const el=excerpt.current;
    if(!el||!cite||pending)return;
    const selection=el.value.slice(el.selectionStart,el.selectionEnd).trim();
    if(!selection){status("请先在摘录中选中要引用的原文。");return}
    wait(true);
    try{
      const reference=await call<string>("web:side",{id,op:"cite",selection});
      if(excerpt.current===el)cite(selection,source,reference);
    }catch(e){status(errorText(e))}finally{wait(false)}
  }
  const box=useRef<HTMLDivElement>(null);
  const [url,setUrl]=useState("");
  const [source,setSource]=useState("");
  const [text,setText]=useState("");
  const [message,status]=useState("");
  const [pending,wait]=useState(false);
  useEffect(()=>()=>{void call("web:side",{id,op:"close"}).catch(()=>{})},[id]);
  useEffect(()=>{
    const el=box.current;
    if(!el||!source)return;
    const resize=new ResizeObserver(()=>{
      const {x,y,width,height}=el.getBoundingClientRect();
      void call("web:side",{id,op:"bounds",x,y,width,height}).catch(()=>{});
    });
    resize.observe(el);
    return ()=>resize.disconnect();
  },[id,source]);
  async function run(op:"open"|"read",local=false){
    wait(true);setText("");status(op==="open"?"正在打开…":"正在读取…");
    if(op==="open")setSource("");
    try{
      const result=await call<string>("web:side",{id,op,url,text:local?page:undefined});
      if(op==="open")setSource(result);else setText(result);
      status(op==="read"?"在摘录中选中原文后引用，最多 1200 字。":"");
    }catch(e){status(errorText(e))}finally{wait(false)}
  }
  return <section className="web-pane">
    <form onSubmit={e=>{e.preventDefault();void run("open")}}>
      <div><input aria-label="网页地址" value={url} placeholder="https://" onChange={e=>setUrl(e.target.value)}/>
      <button disabled={pending||!url}>打开</button></div><div>
      <button type="button" disabled={pending||!page} onClick={()=>void run("open",true)}>作品网页</button>
      <button type="button" onClick={close}>关闭网页</button></div>
    </form>
    <div className="web-content" ref={box}>{!source&&!message&&"输入 HTTPS 地址，或将当前作品排成网页阅读。"}</div>
    <div role="status">{message||source}</div>
    {text&&<textarea aria-label="网页摘录" rows={4} ref={excerpt} value={text} readOnly maxLength={16000}/>}
    <div><button disabled={!source||pending} onClick={()=>void run("read")}>读取本页</button>
      {text&&<button className="story-dark" disabled={pending||!cite||!text.trim()} onClick={()=>void choose()}>{cite?"引用到创作":"请先移除已有附件"}</button>}
    </div>
  </section>
}
