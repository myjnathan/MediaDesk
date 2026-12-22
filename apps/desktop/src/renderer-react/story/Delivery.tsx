import {useEffect,useRef,useState} from "react";
import {Send} from "lucide-react";
import {call,errorText} from "../ipc.ts";
import type {Format} from "../../shared/production-plan.ts";
import type {SpeechSpeed} from "../../shared/voice.ts";
import {Voice} from "./Voice.tsx";
import {HANDOFF_TARGETS,type BilingualDocument,type HandoffJournal,type HandoffPreview,type HandoffResult,type HandoffState,type HandoffTarget} from "../../shared/bilingual.ts";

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

const TARGET_LABELS:Record<HandoffTarget,string>={"xiaohongshu-cn":"小红书中文版","x-en":"X 英文版"};
const STATE_LABELS:Record<HandoffState,string>={idle:"未交接",pending:"待核实",rejected:"已拒绝",done:"已核实（本地模拟）"};

export function BilingualDelivery({doc}:{doc:BilingualDocument}){
  const [busy,setBusy]=useState("");
  const [message,setMessage]=useState("");
  const [preview,setPreview]=useState<HandoffPreview|null>(null);
  const [journal,setJournal]=useState<HandoffJournal|null>(null);
  const [results,setResults]=useState<HandoffResult[]>([]);
  const [failX,setFailX]=useState(false);
  const [copyStatus,setCopyStatus]=useState("");
  const copyBox=useRef<HTMLTextAreaElement>(null);
  const bothApproved=doc.xhs.approval==="approved"&&doc.x.approval==="approved";
  useEffect(()=>{
    let live=true;
    setJournal(null);setResults([]);setPreview(null);setMessage("");setCopyStatus("");
    void call<{journal:HandoffJournal}>("studio:works",{op:"bilingual-deliver",id:doc.id,action:"status"}).then(data=>{
      if(live)setJournal(data.journal);
    }).catch(error=>{if(live)setMessage(errorText(error))});
    return ()=>{live=false};
  },[doc.id]);
  async function runPreview(target:HandoffTarget){
    if(busy)return;
    setBusy("正在生成本地预览…");setMessage("");setCopyStatus("");
    try{
      const data=await call<HandoffPreview>("studio:works",{op:"bilingual-deliver",id:doc.id,action:"preview",target});
      setPreview(data);setMessage("本地预览已生成，未连接平台。");
    }catch(error){setMessage(errorText(error))}
    finally{setBusy("")}
  }
  function copyText():string{
    if(!preview)return "";
    if(preview.platform==="x"){
      const posts=preview.posts?.length?preview.posts:preview.text?[preview.text]:[];
      return posts.join("\n\n");
    }
    const tags=(preview.tags??[]).map(tag=>"#"+tag).join(" ");
    return [preview.title??"",preview.body??"",tags].filter(part=>part.trim().length>0).join("\n\n");
  }
  async function copyPreview(){
    const box=copyBox.current;
    if(!box)return;
    const board=typeof navigator==="undefined"?undefined:navigator.clipboard;
    if(board&&typeof board.writeText==="function"){
      try{
        await board.writeText(box.value);
        setCopyStatus("已复制纯文字，可手动粘贴到目标平台；未自动发送。");
        return;
      }catch{
        // Clipboard permission can be denied; fall back to manual selection below.
      }
    }
    box.focus();box.select();
    setCopyStatus("剪贴板不可用或未授权，已全选内容，请手动复制。");
  }
  async function runHandoff(){
    if(busy||!bothApproved)return;
    setBusy("正在模拟本地交接…");setMessage("");
    try{
      const data=await call<{journal:HandoffJournal;results:HandoffResult[]}>("studio:works",{
        op:"bilingual-deliver",id:doc.id,action:"handoff",
        ...(failX?{simulate:{"x-en":"mismatch"}}:{}),
      });
      setJournal(data.journal);setResults(data.results);
      const done=data.results.filter(row=>row.state==="done").length;
      setMessage("本地模拟交接完成 "+done+"/"+data.results.length+" 项；未连接任何平台。");
      setFailX(false);
    }catch(error){setMessage(errorText(error))}
    finally{setBusy("")}
  }
  function stateFor(target:HandoffTarget):HandoffState{
    const last=[...results].reverse().find(row=>row.target===target);
    if(last)return last.state;
    const editionRevision=target==="xiaohongshu-cn"?doc.xhs.revision:doc.x.revision;
    const record=journal?.targets[target];
    return record&&record.revision===editionRevision?record.state:"idle";
  }
  const failed=results.some(row=>row.state==="rejected"||row.state==="pending");
  return <div className="bl-delivery">
    <div className="bl-delivery-main">
      <h2>本地预览与模拟交接</h2>
      <p>两版分别核对与交接。这里只做本机模拟，不连接任何平台账号，不写入真实草稿箱，不公开发布。</p>
      <ul className="bl-targets">
        {HANDOFF_TARGETS.map(target=>{
          const state=stateFor(target);
          const edition=target==="xiaohongshu-cn"?doc.xhs:doc.x;
          const note=[...results].reverse().find(row=>row.target===target)?.message
            ??journal?.targets[target]?.message
            ??(edition.approval!=="approved"?"请先在对应平台页核对此版本。":"等待模拟交接。");
          return <li key={target} data-target={target} data-state={state}>
            <div>
              <strong>{TARGET_LABELS[target]}</strong>
              <small>v{edition.revision} · {edition.approval==="approved"?"已核对":"待核对"} · {STATE_LABELS[state]}</small>
              <small className="bl-target-note">{note}</small>
            </div>
            <button type="button" disabled={Boolean(busy)} onClick={()=>void runPreview(target)}>本地预览</button>
          </li>;
        })}
      </ul>
      <label className="bl-check">
        <input type="checkbox" aria-label="模拟 X 英文回执不一致" checked={failX} disabled={Boolean(busy)} onChange={event=>setFailX(event.target.checked)}/>
        本次模拟 X 英文回执不一致（仅演练部分失败）
      </label>
      {preview&&<div className="bl-preview" role="region" aria-label="本地预览">
        <strong>本地预览 · {preview.label} · {preview.version} · {preview.approved?"已核对":"待核对"}</strong>
        {preview.platform==="xiaohongshu"?<>
          <h3>{preview.title}</h3>
          <p>{preview.body}</p>
          <small>{preview.cards} 张图卡 · {(preview.tags??[]).map(tag=>"#"+tag).join(" ")}</small>
        </>:<>
          <p>{preview.text}</p>
          <small>{preview.posts?.length??1} 段 · {preview.cards>0?preview.cards+" 张可选图卡":"纯文字，无图卡"}</small>
        </>}
        <small>{preview.note}</small>
        <div className="bl-copy" data-copy-for={preview.target}>
          <label>
            <span>纯文字交接内容（只读，可手动复制）</span>
            <textarea
              ref={copyBox}
              readOnly
              rows={4}
              aria-label="纯文字交接内容"
              value={copyText()}
              onFocus={event=>event.currentTarget.select()}
            />
          </label>
          <div className="bl-controls">
            <button type="button" onClick={()=>void copyPreview()}>复制纯文字</button>
          </div>
          <small role="status" className="bl-copy-status">
            {copyStatus||"未自动发送；复制后由作者到目标平台核对账号并粘贴。"}
          </small>
        </div>
      </div>}
      <small role="status" className="bl-delivery-status">{busy||message||"本地模拟：仅核对回执，不发送到任何外部服务。"}</small>
    </div>
    <div className="bl-actions">
      <small>{bothApproved?"两版已核对，可模拟本地交接。":"两版都核对后才能模拟交接。"}</small>
      <button type="button" className="bl-primary" disabled={Boolean(busy)||!bothApproved} onClick={()=>void runHandoff()}>
        <Send aria-hidden="true" size={14}/>{failed?"重试未完成项":"模拟交接已核对版本"}
      </button>
    </div>
  </div>;
}
