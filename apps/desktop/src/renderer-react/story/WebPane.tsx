import {useEffect,useRef,useState} from "react";
import {call,errorText} from "../ipc.ts";

export function WebPane({page,close,cite,visible=true}:{page:string;close:()=>void;cite?:(text:string,name:string,reference:string)=>void;visible?:boolean}){
  const [id]=useState(()=>crypto.randomUUID());
  const seq=useRef(0);
  const excerpt=useRef<HTMLTextAreaElement>(null);
  const box=useRef<HTMLDivElement>(null);
  const pageRef=useRef(page);
  const sourcePageRef=useRef(page);
  const clearedPage=useRef(page);
  const sourceRef=useRef("");
  const [url,setUrl]=useState("");
  const [source,setSource]=useState("");
  const [text,setText]=useState("");
  const [message,status]=useState("");
  const [pending,wait]=useState(false);
  pageRef.current=page;
  sourceRef.current=source;
  useEffect(()=>()=>{
    seq.current++;
    void call("web:side",{id,op:"close"}).catch(()=>{});
  },[id]);
  useEffect(()=>{
    if(visible)return;
    seq.current++;
    wait(false);
    void call("web:side",{id,op:"close"}).catch(()=>{});
    if(sourceRef.current)status("网页视图已收起，输入与摘录已保留；返回创作后可重新打开。");
  },[id,visible]);
  useEffect(()=>{
    if(clearedPage.current===page)return;
    clearedPage.current=page;
    seq.current++;
    wait(false);
    setSource("");
    setText("");
    status("");
    void call("web:side",{id,op:"close"}).catch(()=>{});
  },[id,page]);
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
  async function choose(){
    const el=excerpt.current;
    if(!el||!cite||pending)return;
    if(!sourceRef.current||sourcePageRef.current!==pageRef.current)return;
    const selection=el.value.slice(el.selectionStart,el.selectionEnd).trim();
    if(!selection){status("请先在摘录中选中要引用的原文。");return}
    const token=++seq.current;
    const requestPage=pageRef.current;
    wait(true);
    try{
      const reference=await call<string>("web:side",{id,op:"cite",selection});
      if(seq.current!==token||excerpt.current!==el||pageRef.current!==requestPage||sourcePageRef.current!==requestPage)return;
      const currentSource=sourceRef.current;
      if(!currentSource)return;
      cite(selection,currentSource,reference);
    }catch(e){
      if(seq.current!==token)return;
      status(errorText(e));
    }finally{
      if(seq.current===token)wait(false);
    }
  }
  async function run(op:"open"|"read",local=false){
    const token=++seq.current;
    const requestPage=page;
    wait(true);
    setText("");
    status(op==="open"?"正在打开…":"正在读取…");
    if(op==="open")setSource("");
    try{
      const result=await call<string>("web:side",{id,op,url,text:local?requestPage:undefined});
      if(seq.current!==token||pageRef.current!==requestPage)return;
      if(op==="open"){sourcePageRef.current=requestPage;setSource(result)}else setText(result);
      status(op==="read"?"在摘录中选中原文后引用，最多 1200 字。":"");
    }catch(e){
      if(seq.current!==token)return;
      status(errorText(e));
    }finally{
      if(seq.current===token)wait(false);
    }
  }
  function dismiss(){
    seq.current++;
    wait(false);
    setSource("");
    setText("");
    status("");
    close();
  }
  return <section className="web-pane">
    <form onSubmit={e=>{e.preventDefault();void run("open")}}>
      <div><input aria-label="网页地址" value={url} placeholder="https://" onChange={e=>{seq.current++;wait(false);setUrl(e.target.value)}}/>
      <button disabled={pending||!url}>打开</button></div><div>
      <button type="button" disabled={pending||!page} onClick={()=>void run("open",true)}>作品网页</button>
      <button type="button" onClick={dismiss}>关闭网页</button></div>
    </form>
    <div className="web-content" ref={box}>{!source&&!message&&"输入 HTTPS 地址，或将当前作品排成网页阅读。"}</div>
    <div role="status">{message||source}</div>
    {text&&<textarea aria-label="网页摘录" rows={4} ref={excerpt} value={text} readOnly maxLength={16000}/>}
    <div><button disabled={!source||pending} onClick={()=>void run("read")}>读取本页</button>
      {text&&<button className="story-dark" disabled={pending||!cite||!text.trim()} onClick={()=>void choose()}>{cite?"引用到创作":"请先移除已有附件"}</button>}
    </div>
  </section>
}
