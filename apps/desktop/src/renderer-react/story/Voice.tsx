import {useState} from "react";
import {call,errorText} from "../ipc.ts";
import {AUTHORIZED_VOICE_LABEL,SPEECH_SPEEDS,type SpeechSpeed} from "../../shared/voice.ts";

export function Voice({id,lines,speeds,onSpeeds,disabled,onStatus}:{
  id:string;lines:string[];speeds:SpeechSpeed[];onSpeeds:(next:SpeechSpeed[])=>void;disabled?:boolean;onStatus:(message:string)=>void;
}){
  const [busy,setBusy]=useState<number|null>(null);
  const [url,setUrl]=useState<string>();
  async function preview(index:number,force:boolean){
    if(busy!==null||disabled||!lines[index])return;
    setBusy(index);onStatus(`第 ${index+1} 段 · 正在合成单段…`);
    try{
      const clip=await call<{wave:Uint8Array;durationSec:number;reused:boolean;speed:SpeechSpeed}>("studio:works",{
        op:"voice-segment",id,index,speed:speeds[index]??"standard",force,
      });
      const next=URL.createObjectURL(new Blob([new Uint8Array(clip.wave)],{type:"audio/wav"}));
      if(url)URL.revokeObjectURL(url);
      setUrl(next);
      await new Audio(next).play().catch(()=>undefined);
      onStatus(`第 ${index+1} 段 · ${SPEECH_SPEEDS[clip.speed].label} · ${clip.durationSec.toFixed(2)} 秒 · ${clip.reused?"复用已有片段":"已重新合成"}。`);
    }catch(error){onStatus(errorText(error))}
    finally{setBusy(null)}
  }
  function changeSpeed(index:number,speed:SpeechSpeed){
    const next=[...speeds];next[index]=speed;onSpeeds(next);
    onStatus(`第 ${index+1} 段语速已改为${SPEECH_SPEEDS[speed].label}，点击「试听」只重合成该段，再点「生成配音」应用；字幕与后续位置会重排。`);
  }
  if(!lines.length)return null;
  return <div className="md-voice">
    <small>旁白声音：{AUTHORIZED_VOICE_LABEL} · 已授权，仅本机合成</small>
    <ol>
      {lines.map((line,index)=>{
        const speed=speeds[index]??"standard";
        return <li key={index}>
          <span>第 {index+1} 段：{line.length>18?line.slice(0,18)+"…":line}</span>
          <select aria-label={`第 ${index+1} 段语速`} disabled={disabled||busy!==null} value={speed} onChange={event=>changeSpeed(index,event.target.value as SpeechSpeed)}>
            {(Object.keys(SPEECH_SPEEDS) as SpeechSpeed[]).map(value=><option key={value} value={value}>{SPEECH_SPEEDS[value].label} · {SPEECH_SPEEDS[value].ratio}×</option>)}
          </select>
          <button disabled={disabled||busy!==null} aria-label={`试听第 ${index+1} 段`} onClick={()=>void preview(index,false)}>{busy===index?"合成中…":"试听"}</button>
          <button disabled={disabled||busy!==null} aria-label={`重合成第 ${index+1} 段`} onClick={()=>void preview(index,true)}>重合成</button>
        </li>;
      })}
    </ol>
    <audio controls src={url}/>
  </div>;
}
