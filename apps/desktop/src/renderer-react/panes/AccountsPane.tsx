import {useState,useEffect} from "react";
import {SUPPORTED_PLATFORMS,type PlatformId} from "../../adapters/platforms.ts";
import type {SessionPhase} from "../../adapters/session-protocol.ts";
import {useShellStore} from "../app-state.ts";
import {LlmSection} from "../components/accounts/LlmSection.tsx";
import {call,errorText} from "../ipc.ts";

const phases:Record<SessionPhase,string>={idle:"未检查",opening:"正在打开",awaiting_user:"请登录",human_action_required:"需要验证",authenticated:"已连接",expired:"登录过期",closed:"窗口已关闭",error:"连接失败"};
function Account({id,name}:{id:PlatformId;name:string}){
  const [status,show]=useState("未检查");
  async function session(op:string){
    try{show(phases[(await call<{state:SessionPhase}>("account:session",{op,platform:id})).state])}
    catch(e){show(errorText(e))}
  }
  useEffect(()=>{void session("status")},[id]);
  return <div className="md-line"><strong>{name}</strong><small>{status}</small>
    <button onClick={()=>void session("refresh")}>检查状态</button>
    <button onClick={()=>void session("open")}>打开后台</button></div>
}
export function AccountsPane(){
  const tab=useShellStore(s=>s.accountsSection),select=useShellStore(s=>s.setAccountsSection);
  return <div className="md-config">
    <nav><button aria-pressed={tab!=="ai"} onClick={()=>select("platforms")}>平台账号</button>
      <button aria-pressed={tab==="ai"} onClick={()=>select("ai")}>AI 与密钥</button></nav>
    {tab==="ai"?<div className="accounts-ai-grid"><LlmSection/></div>:<>
      <p>登录状态与草稿送达分别核对。连接器、搜索与记忆在「扩展」中管理。</p>
      {SUPPORTED_PLATFORMS.map(p=><Account key={p.id} id={p.id} name={p.displayName}/>)}</>}
  </div>
}
