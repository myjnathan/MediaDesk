import {useState,useEffect} from "react";
import {SUPPORTED_PLATFORMS,type PlatformId} from "../../adapters/platforms.ts";
import type {SessionPhase} from "../../adapters/session-protocol.ts";
import {useShellStore} from "../app-state.ts";
import {LlmSection} from "../components/accounts/LlmSection.tsx";
import {CreatorAccountPanel} from "../components/accounts/CreatorAccountPanel.tsx";
import {LibraryMigrationPanel} from "../components/accounts/LibraryMigrationPanel.tsx";
import {StudioAppearancePanel} from "../story/StudioAppearancePanel.tsx";
import {StudioToolsPanel} from "../story/StudioToolsPanel.tsx";
import {useCreatorAccountStore} from "../stores/creator-account-store.ts";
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
export function AccountsPane({onOpenExtensions}:{onOpenExtensions?:()=>void}={}){
  const tab=useShellStore(s=>s.accountsSection),select=useShellStore(s=>s.setAccountsSection);
  const current=useCreatorAccountStore(s=>s.account?.currentName)??"默认账号";
  useEffect(()=>{void useCreatorAccountStore.getState().load()},[]);
  const tabs=[
    ["platforms","平台账号"],
    ["ai","API 与密钥"],
    ["tools","工具与扩展"],
    ["appearance","外观"],
    ["creator","创作账号"],
    ["migration","旧库迁移"],
  ] as const;
  return <div className="md-config">
    <p className="md-account-current" data-current-account={current}>当前创作账号：<strong>{current}</strong></p>
    <nav>{tabs.map(([id,label])=><button key={id} aria-pressed={tab===id} onClick={()=>select(id)}>{label}</button>)}</nav>
    {tab==="ai"?<><p className="md-config-note">API 与密钥（AI 与密钥）：配置多供应商与模型，密钥仅加密存于本机保险库。</p><div className="accounts-ai-grid"><LlmSection/></div></>
      :tab==="tools"?<StudioToolsPanel onOpenExtensions={onOpenExtensions}/>
      :tab==="appearance"?<StudioAppearancePanel/>
      :tab==="creator"?<CreatorAccountPanel/>
      :tab==="migration"?<LibraryMigrationPanel/>
      :<>
        <p>登录状态与草稿送达分别核对。连接器、搜索与记忆在「扩展」中管理。</p>
        {SUPPORTED_PLATFORMS.map(p=><Account key={p.id} id={p.id} name={p.displayName}/>)}
      </>}
  </div>
}
