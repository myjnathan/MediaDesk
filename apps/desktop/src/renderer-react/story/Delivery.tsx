import {useEffect,useState} from "react";
import {call,errorText} from "../ipc.ts";
import type {Format} from "../../shared/production-plan.ts";
import type {SpeechSpeed} from "../../shared/voice.ts";
import {Voice} from "./Voice.tsx";

const labels={images:"四图",video:"无声视频",voice:"配音视频"};
export function Delivery({id,disabled=false,onVideo,preferred="images",lines=[]}:{
  id:string;disabled?:boolean;onVideo?:(voice:boolean)=>Promise<void>;preferred?:Format;lines?:string[];
}){
  const [busy,setBusy]=useState(false);
  const [format,choose]=useState<Format>(preferred);
  const [message,show]=useState("");
  const key=`${id}:${lines.length}`;
  const [saved,setSaved]=useState<{key:string;speeds:SpeechSpeed[]}|null>(null);
  useEffect(()=>{
    let live=true;
    if(!lines.length)return;
    const current=`${id}:${lines.length}`;
    const fallback=lines.map(()=>"standard" as const);
    void call<{speeds:SpeechSpeed[]}|null>("studio:works",{op:"voice-state",id}).then(state=>{
      if(!live)return;
      setSaved({key:current,speeds:state&&state.speeds.length===lines.length?[...state.speeds]:fallback});
    }).catch(error=>{
      if(!live)return;
      show(errorText(error));
      setSaved({key:current,speeds:fallback});
    });
    return ()=>{live=false};
  },[id,lines.length]);
  const loaded=lines.length>0&&saved?.key===key;
  const voiceReady=lines.length===0||loaded;
  const voiceSpeeds=loaded?saved.speeds:lines.map(()=>"standard" as const);
  async function run(action:"prepare"|"save-xhs"|"edit-jy",selected:Format){
    if(busy||disabled||!voiceReady)return;
    setBusy(true);choose(selected);
    show(selected==="images"?"正在核对四图和文案…":selected==="voice"?"正在核对中文旁白、字幕与画面…":"正在检查视频…");
    try{
      const payload:Record<string,unknown>={op:"prepare",id,format:selected,reveal:action==="prepare"&&selected!=="voice"};
      if(selected==="voice"&&lines.length)payload.speeds=voiceSpeeds;
      const {version,reused}=await call<{version:string;reused:boolean}>("studio:works",payload);
      if(action==="prepare"){
        if(selected!=="images")await onVideo?.(selected==="voice");
        show(labels[selected]+(reused?"已核对":"已入库")+"，未上传。");
      }else{
        show(action==="save-xhs"?"核对账号 → 上传 → 暂存 → 复查草稿箱":"正在连接剪映…");
        show(await call<string>("studio:works",{op:action,id,version,format:selected}));
      }
    }catch(e){show(errorText(e))}
    finally{setBusy(false)}
  }
  const locked=disabled||busy||!voiceReady;
  return <div className="md-delivery">
    <strong>制作与交付</strong>
    <div>
      <button disabled={locked} onClick={()=>void run("prepare","images")}>准备图文</button>
      <button disabled={locked} onClick={()=>void run("prepare","video")}>导出 MP4</button>
      <button disabled={locked} onClick={()=>void run("prepare","voice")}>生成配音</button>
      <button disabled={locked} onClick={()=>void run("edit-jy",format==="voice"?"voice":"video")}>交给剪映</button>
    </div>
    <div>
      <select disabled={locked} aria-label="草稿类型" value={format} onChange={e=>{choose(e.target.value as Format);show("")}}>
        {(["images","video","voice"] as const).map(f=><option key={f} value={f}>{labels[f]}</option>)}
      </select>
      <button disabled={locked} onClick={()=>void run("save-xhs",format)}>存小红书草稿</button>
    </div>
    {loaded&&<Voice id={id} lines={lines} speeds={voiceSpeeds} onSpeeds={next=>setSaved({key,speeds:next})} disabled={locked} onStatus={show}/>}
    <small role="status">{message||"素材会上传。小红书草稿仅存于当前浏览器，清除数据会丢失。"}</small>
  </div>;
}
