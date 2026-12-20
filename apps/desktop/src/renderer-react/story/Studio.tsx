import {useEffect, useRef, useState} from "react";
import {Globe, Puzzle, X, Settings2, Plus} from "lucide-react";
import {useShellStore} from "../app-state.ts";
import {AccountsPane} from "../panes/AccountsPane.tsx";
import {SchedulePane} from "../panes/SchedulePane.tsx";
import {ExtensionCenter} from "../components/extensions/ExtensionCenter.tsx";
import {TabBar} from "../components/TabBar.tsx";
import {WorkShelf} from "../components/WorkShelf.tsx";
import {StoryDesk} from "./StoryDesk.tsx";
import "./studio.css";

export function Studio(){
  const route=useShellStore(s=>s.activeTab);
  const settings=useRef<HTMLDialogElement>(null);
  const [previous,remember]=useState<Exclude<typeof route,"accounts">>("workshop");
  const opened=route==="accounts";
  const tab=opened?previous:route;
  useEffect(()=>{
    if(route==="accounts") settings.current?.showModal();
    else {settings.current?.close();remember(route)}
  },[route]);
  const select=useShellStore(s=>s.setActiveTab);
  const [extensions,show]=useState(false);
  const [web,setWeb]=useState(false);
  const [query,search]=useState("");
  const [busy,working]=useState(false);
  const [reset,clear]=useState(0);
  useEffect(()=>setWeb(false),[route,extensions,reset,busy]);
  useEffect(()=>{
    function key(e:KeyboardEvent){
      if(extensions||opened||!(e.metaKey||e.ctrlKey))return;
      if(e.key===","){e.preventDefault();select("accounts")}
      if(/^[1-3]$/.test(e.key)){
        e.preventDefault();select((["workshop","today","schedule"] as const)[Number(e.key)-1]);
      }
    }
    window.addEventListener("keydown",key);
    return ()=>window.removeEventListener("keydown",key);
  },[extensions,opened,select]);
  return <div className="md-studio">
    <div className="md-top">
      <strong><i aria-hidden="true"/>MediaDesk</strong>
      <TabBar activeTab={tab} onSelect={select}/>
      <nav>
        {tab==="workshop"&&<button aria-pressed={web} disabled={busy} onClick={()=>setWeb(!web)}><Globe size={17}/>网页</button>}
        <button title="新创作" aria-label="新创作" disabled={busy} onClick={()=>{select("workshop");clear(n=>n+1)}}><Plus size={16}/>新创作</button>
        <button title="技能、搜索与记忆" aria-label="扩展" onClick={()=>show(true)}><Puzzle size={17}/></button>
        <button title="设置 (⌘,)" aria-label="设置" aria-haspopup="dialog" onClick={()=>select("accounts")}><Settings2 size={18}/>设置</button>
      </nav>
    </div>
    <div id="panel-workshop" hidden={tab!=="workshop"} role="tabpanel" aria-labelledby="tab-workshop">
      <StoryDesk web={web} closeWeb={()=>setWeb(false)} active={tab==="workshop"&&!opened&&!extensions} reset={reset} working={working}/>
    </div>
    {tab!=="workshop"&&<section className="md-tools" id={"panel-"+tab} role="tabpanel" aria-labelledby={"tab-"+tab}>
      {tab==="today"?<div className="md-library"><div className="shelf-bar"><h2>作品库</h2><input type="search" aria-label="查找作品" placeholder="查找作品" value={query} onChange={e=>search(e.target.value)}/></div>
        <WorkShelf key={String(busy)} query={query}/></div>:<SchedulePane/>}
    </section>}
    <dialog ref={settings} className="md-settings" aria-label="设置" onCancel={()=>select(previous)}>
      <header><strong>设置</strong><button aria-label="关闭设置" onClick={()=>select(previous)}><X size={18}/></button></header>
      {opened&&<div className="md-tools"><AccountsPane/></div>}
    </dialog>
    <ExtensionCenter open={extensions} onClose={()=>show(false)}/>
  </div>
}
