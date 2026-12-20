import {useState,useEffect} from "react";
import type {ScheduleItem} from "../../../../../packages/core/src/schedule/types.ts";
import {call,errorText} from "../ipc.ts";
export function SchedulePane(){
  const [items,set]=useState<ScheduleItem[]>([]),[title,edit]=useState(""),[time,plan]=useState(""),[error,warn]=useState("");
  const [busy,lock]=useState(false);
  async function run(op:string,id?:string){
    lock(true);warn("");
    try{
      set(await call<ScheduleItem[]>("schedule:local",{op,id,title,time:time?new Date(time).toISOString():undefined}));
      if(op==="new"){edit("");plan("")}
    }catch(e){warn(errorText(e))}finally{lock(false)}
  }
  useEffect(()=>{void run("list")},[]);
  return <div className="md-config"><h2>排期</h2><p>应用运行时提醒。不会自动上传或公开发布。</p>
    <form className="md-line" onSubmit={e=>{e.preventDefault();void run("new")}}>
      <input aria-label="提醒内容" placeholder="小红书 · 提醒内容" required maxLength={120} value={title} onChange={e=>edit(e.target.value)}/>
      <input type="datetime-local" aria-label="提醒时间" required value={time} onChange={e=>plan(e.target.value)}/>
      <button disabled={busy||!title.trim()}>添加提醒</button>
    </form>{error&&<p role="alert">{error}</p>}
    {items.map(row=><div className="md-line" key={row.id}><strong>{row.draftId}</strong>
      {row.plannedAt?new Date(row.plannedAt).toLocaleString():"未设时间"}
      {row.status==="completed"?"已完成":<button disabled={busy} onClick={()=>void run("done",row.id)}>标记完成</button>}</div>)}
    </div>
}
