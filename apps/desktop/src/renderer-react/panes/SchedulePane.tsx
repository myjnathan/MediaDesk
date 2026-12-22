import {useState,useEffect} from "react";
import type {ScheduleItem} from "../../../../../packages/core/src/schedule/types.ts";
import type {BackgroundDelegate} from "../../main/background-delegate.ts";
import {call,errorText} from "../ipc.ts";
import {accountKeyOf} from "../story/finder-model.ts";
import {useCreatorAccountStore} from "../stores/creator-account-store.ts";

const DELEGATE_STATUS:Record<BackgroundDelegate["status"],string>={
  active:"后台进行中",paused:"已暂停",revoked:"已撤权",completed:"候选已就绪",stopped:"已停止",
};
const PLATFORM_LABEL:Record<string,string>={
  xiaohongshu:"小红书",x:"X","wechat-mp":"公众号",douyin:"抖音",sspai:"少数派",woshipm:"人人都是产品经理",uisdc:"优设","wechat-channels":"视频号",
};
export function SchedulePane(){
  const accountKey=useCreatorAccountStore(state=>accountKeyOf(state.account?.currentId));
  const [items,setItems]=useState<ScheduleItem[]>([]);
  const [delegates,setDelegates]=useState<BackgroundDelegate[]>([]);
  const [title,edit]=useState(""),[time,plan]=useState(""),[error,warn]=useState("");
  const [busy,lock]=useState(false);

  async function loadSchedule(){
    try{setItems(await call<ScheduleItem[]>("schedule:local",{op:"list"}))}
    catch(e){warn(errorText(e))}
  }
  async function loadDelegates(){
    try{setDelegates(await call<BackgroundDelegate[]>("schedule:local",{op:"delegate-list"}))}
    catch(e){warn(errorText(e))}
  }
  useEffect(()=>{warn("");setItems([]);setDelegates([]);void loadSchedule();void loadDelegates()},[accountKey]);
  useEffect(()=>{
    if(!delegates.some(row=>row.status==="active"))return;
    const timer=setInterval(()=>{void loadDelegates()},1500);
    return ()=>clearInterval(timer);
  },[delegates]);

  async function runSchedule(op:string,id?:string){
    lock(true);warn("");
    try{
      setItems(await call<ScheduleItem[]>("schedule:local",{op,id,title,time:time?new Date(time).toISOString():undefined}));
      if(op==="new"){edit("");plan("")}
    }catch(e){warn(errorText(e))}finally{lock(false)}
  }
  async function runDelegate(op:string,id?:string,candidateAlerts?:boolean){
    lock(true);warn("");
    try{
      setDelegates(await call<BackgroundDelegate[]>("schedule:local",{op,id,...(candidateAlerts!==undefined?{candidateAlerts}:{})}));
    }catch(e){warn(errorText(e))}finally{lock(false)}
  }
  async function createDelegate(scheduleId:string){
    lock(true);warn("");
    try{
      setDelegates(await call<BackgroundDelegate[]>("schedule:local",{op:"delegate-create",scheduleId}));
    }catch(e){warn(errorText(e))}finally{lock(false)}
  }

  return <div className="md-config md-schedule">
    <h2>排期与后台委托</h2>
    <p>应用运行时提醒。仅在你授权的委托范围内于关窗后准备本地候选，不会自动上传或公开发布。</p>
    <form className="md-line" onSubmit={e=>{e.preventDefault();void runSchedule("new")}}>
      <input aria-label="提醒内容" placeholder="小红书 · 提醒内容" required maxLength={120} value={title} onChange={e=>edit(e.target.value)}/>
      <input type="datetime-local" aria-label="提醒时间" required value={time} onChange={e=>plan(e.target.value)}/>
      <button disabled={busy||!title.trim()}>添加提醒</button>
    </form>
    {error&&<p role="alert">{error}</p>}
    {items.map(row=><div className="md-line" key={row.id}><strong>{row.draftId}</strong>
      <small>{row.plannedAt?new Date(row.plannedAt).toLocaleString():"未设时间"}</small>
      <span>{PLATFORM_LABEL[row.platform]??row.platform}</span>
      {row.status==="completed"?<span>已完成</span>:<button disabled={busy} onClick={()=>void runSchedule("done",row.id)}>标记完成</button>}
      {row.status!=="completed"&&<button disabled={busy} onClick={()=>void createDelegate(row.id)}>授权后台取材</button>}
    </div>)}
    <h3>后台委托</h3>
    <p className="md-config-note">每个创作身份独立保存。暂停或撤权会立即停止模型与工具调用；重开只续做未核对步骤，已核对或结果未知的步骤不会重复调用。</p>
    <button disabled={busy} onClick={()=>void loadDelegates()}>刷新委托</button>
    {delegates.length===0?<p className="md-config-note">暂无后台委托。</p>:delegates.map(row=><div className="md-line" key={row.id}>
      <strong>{row.draftId}</strong>
      <small>{DELEGATE_STATUS[row.status]} · {PLATFORM_LABEL[row.platform]??row.platform}</small>
      {row.lastError&&<small role="status">{row.lastError}</small>}
      {row.candidateTitle&&<small>候选：{row.candidateTitle}</small>}
      {row.status==="active"&&<button disabled={busy} onClick={()=>void runDelegate("delegate-pause",row.id)}>暂停</button>}
      {(row.status==="paused"||row.status==="stopped")&&<button disabled={busy} onClick={()=>void runDelegate("delegate-resume",row.id)}>继续</button>}
      {row.status!=="revoked"&&row.status!=="completed"&&<button disabled={busy} onClick={()=>void runDelegate("delegate-revoke",row.id)}>撤权</button>}
      <button aria-pressed={row.candidateAlerts} disabled={busy} onClick={()=>void runDelegate("delegate-alerts",row.id,!row.candidateAlerts)}>候选提醒</button>
    </div>)}
  </div>
}
