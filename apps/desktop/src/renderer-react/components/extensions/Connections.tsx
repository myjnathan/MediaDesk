import {call} from "../../ipc.ts";
import {documentKind} from "../../../shared/content-connector.ts";
import {useEffect,useState,useRef} from "react";
import {BookOpen,Clapperboard,Database,FileText,Globe,Plug,Plus,Search,Sparkles,ArrowUpRight} from "lucide-react";
import {useMcpStore} from "../../stores/mcp-store.ts";
import {useShellStore} from "../../app-state.ts";
import {useCreatorAccountStore} from "../../stores/creator-account-store.ts";
import type {CreatorState} from "../../../shared/creator-tools.ts";

type Page="mcp"|"skills"|"search"|"memory";
const entries=[
  {id:"jy",name:"剪映专业版",group:"视频制作",detail:"检查本机应用",icon:Clapperboard},
  {id:"voice",name:"中文配音",group:"视频制作",detail:"macOS · 婷婷",icon:FileText},
  {id:"ffmpeg",name:"FFmpeg",group:"视频制作",detail:"检测本机编码工具",icon:Clapperboard},
  {id:"local",name:"本地文稿",group:"文档素材",detail:"导入 Markdown 或 TXT",icon:FileText},
  {id:"notion-remote",name:"Notion",group:"文档素材",detail:"读取指定页面",icon:BookOpen,preset:"notion"},
  {id:"google-docs",name:"Google Docs",group:"文档素材",detail:"读取指定文档",icon:FileText,preset:"google-docs"},
  {id:"search",name:"联网搜索",group:"选题研究",detail:"百科、DeepSeek、Brave",icon:Globe},
  {id:"skills",name:"创作技能",group:"排版设计",detail:"管理图文、封面与写作技能",icon:Sparkles},
  {id:"mcp",name:"自定义 MCP",group:"更多工具",detail:"通过地址或 JSON 添加服务",icon:Plug},
] as const;
export function Connections({state,go,close}:{state:CreatorState;go:(id:Page)=>void;close:()=>void}){
  const local=useRef<HTMLInputElement>(null);
  const [jy,setJy]=useState<boolean>();
  useEffect(()=>{void call<boolean>("studio:works",{op:"editor-ready"}).then(setJy).catch(()=>setJy(false))},[]);
  const [encoder,detect]=useState<boolean>();
  const probe=()=>call<boolean>("studio:works",{op:"video-ready"}).then(detect).catch(()=>detect(false));
  useEffect(()=>{void probe()},[]);
  const [warning,warn]=useState("");
  async function load(file:File){
    try{
      if(file.size>64000||!/\.(md|txt)$/i.test(file.name))throw Error();
      const localText=new TextDecoder("utf-8",{fatal:true}).decode(await file.arrayBuffer());
      if(!localText.trim()||localText.length>16000||localText.includes("\0"))throw Error();
      window.dispatchEvent(new CustomEvent("story-attach",{detail:{localText,name:file.name,accountId:useCreatorAccountStore.getState().account?.currentId??null}}));
      useShellStore.getState().setActiveTab("workshop");close();
    }catch{warn("请选择 UTF-8 编码、1 至 16000 字的 Markdown 或 TXT 文稿。")}
  }
  const [category,choose]=useState("全部"),[query,search]=useState("");
  const [serverId,select]=useState(""),[documentId,update]=useState("");
  const servers=useMcpStore(s=>s.servers);
  useEffect(()=>{void useMcpStore.getState().refreshServers()},[]);
  const active=servers.find(s=>s.id===serverId);
  const matches=(s:string)=>s.toLowerCase().includes(query.trim().toLowerCase());
  const list=entries.filter(e=>(category==="全部"||category===e.group)&&matches(e.name+e.detail));
  const custom=servers.filter(s=>!entries.some(e=>"preset" in e&&e.preset===documentKind(s))&&matches(s.name)&&(category==="全部"||category==="更多工具"));
  function setup(id:string){
    const store=useMcpStore.getState();
    if(store.presets.some(p=>p.id===id))store.selectPreset(id);
    go("mcp");
  }
  return <div className="md-connect">
    <input hidden ref={local} aria-label="选择本地文稿" type="file" accept=".md,.txt" onChange={e=>{
      const file=e.target.files?.[0];e.target.value="";if(file)void load(file);
    }}/>
    {warning&&<p role="alert">{warning}</p>}
    <div className="md-find"><h2>连接应用</h2><label><Search size={15}/><input aria-label="搜索应用" placeholder="搜索应用" type="search" value={query} onChange={e=>search(e.target.value)}/></label>
      <button aria-label="添加 MCP 服务" onClick={()=>go("mcp")}><Plus size={18}/></button></div>
    <div className="md-groups">{["全部",...new Set(entries.map(e=>e.group))].map(c=><button key={c} aria-pressed={category===c} onClick={()=>choose(c)}>{c}</button>)}</div>
    <div className="md-catalog">{list.map(e=>{
      const connected="preset" in e?servers.filter(s=>documentKind(s)===e.preset&&s.configured):[];
      const Icon=e.icon;
      const info=e.id==="jy"&&jy!==undefined?(jy?"已安装 · 发送视频":"前往 App Store"):e.id==="ffmpeg"&&encoder!==undefined?(encoder?"已检测 · MP4 和字幕":"未检测到 · 重新检查"):connected.length?"已配置 · 选择文档":e.id==="skills"?state.skills.filter(s=>s.enabled).length+" 项已启用":e.id==="search"?({auto:"按需检索",off:"已关闭",on:"已开启"}[state.searchMode]):e.detail;
      return <button key={e.id} onClick={()=>{
        if(e.id==="voice")warn("在目标中写「加上旁白」，或为现有作品选择「生成配音」。声音和字幕保存在作品目录。");
        else if(e.id==="jy"){
          if(jy===false)void call("studio:works",{op:"editor-install"}).catch(()=>warn("无法打开 App Store。"));
          else warn("在作品上选择「交给剪映」，音频和字幕可在作品文件夹中找到。");
        }else if(e.id==="ffmpeg"){
          void probe();warn("在目标中写「生成 MP4」，或在作品上点「导出 MP4」。当前支持 Apple 芯片 Mac 上的 Homebrew FFmpeg 与 ffprobe。");
        }else if(e.id==="local"){warn("");local.current?.click()}
        else if(e.id==="skills"||e.id==="search"||e.id==="mcp")go(e.id);
        else if(connected.length){select(connected[0].id);update("")}
        else setup(e.id);
      }}><Icon size={25}/><span><strong>{e.name}</strong><small>{info}</small></span>{connected.length||e.id==="skills"||e.id==="search"?<ArrowUpRight size={17}/>:<Plus size={17}/>}</button>
    })}
    {custom.map(row=><button key={row.id} onClick={()=>go("mcp")}><Database size={23}/><span><strong>{row.name}</strong><small>{row.configured?"已配置 · 测试连接":"待配置"}</small></span><ArrowUpRight size={17}/></button>)}</div>
    {!list.length&&!custom.length&&<p>没有匹配的应用。可通过右上角添加 MCP 服务。</p>}
    {active&&<form onSubmit={e=>{
      e.preventDefault();
      window.dispatchEvent(new CustomEvent("story-attach",{detail:{serverId,documentId:documentId.trim(),name:active.name,accountId:useCreatorAccountStore.getState().account?.currentId??null}}));
      useShellStore.getState().setActiveTab("workshop");close();
    }}>
      <select aria-label="已配置的文档服务" value={serverId} onChange={e=>select(e.target.value)}>{servers.filter(s=>s.configured&&documentKind(s)===documentKind(active)).map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select>
      <input aria-label="文档 ID" required placeholder="文档 ID" value={documentId} onChange={e=>update(e.target.value)}/>
      <button className="btn primary" disabled={!/^[A-Za-z0-9_-]{1,256}$/.test(documentId.trim())}>用于本次创作</button>
      <p>提交创作时只读这份文档，正文将发送给已配置的模型。不会写回原文。</p>
    </form>}
  </div>
}
