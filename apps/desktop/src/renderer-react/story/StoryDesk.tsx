import {ExampleArt} from "./ExampleArt.tsx";
import {PageCheck} from "./PageCheck.tsx";
import {WebPane} from "./WebPane.tsx";
import {planProduction,followup} from "../../shared/production-plan.ts";
import {Delivery} from "./Delivery.tsx";
import { localReply, wantsReel } from "../../shared/story-intent.ts";
import { useEffect, useRef, useState } from "react";
import { ArrowUp, ArrowUpRight, Copy, Check, ChevronLeft, ChevronRight, FolderOpen, Save, Film, ImagePlus, PencilLine } from "lucide-react";
import { useShellStore } from "../app-state.ts";
import { CurrentAccountBadge } from "../components/CurrentAccountBadge.tsx";
import { errorText } from "../ipc.ts";
import { renderCardsToVideoReel } from "../domain/video-reel.ts";
import { verifiedPlan, pending, clearPending, current, body, count, draw, examples, missing, photo, sample, saveStory, verifyStory, validate, work, pageAt, type Story } from "./art.ts";
import "./story.css";

function wantsMp4(goal:string){
  return planProduction(goal).format!=="images";
}
async function loadClip(id:string,mp4:boolean,voice=false){
  const {video,seconds,pageDurations}=await work<{video:Uint8Array;seconds?:number;pageDurations?:number[]}>("read",{id,part:voice?"voice":mp4?"mp4":"video"});
  const pageEnds=pageDurations?.reduce((ends,value)=>[...ends,(ends.at(-1)??0)+value],[] as number[]);
  return {bytes:video,seconds,voice,pageEnds,url:URL.createObjectURL(new Blob([new Uint8Array(video)],{type:mp4?"video/mp4":"video/webm"}))};
}

export function StoryDesk({web,closeWeb,active,reset,working}:{web:boolean;closeWeb:()=>void;active:boolean;reset:number;working:(b:boolean)=>void}){
  const [initialized,init]=useState(false);
  const [playing,play]=useState(false);
  const [attempt,setAttempt]=useState("");
  const [resumeGoal,offer]=useState("");
  const previousReset=useRef(reset);

  const [story,setStory]=useState<Story>(()=>sample(0));
  const [images,setImages]=useState<string[]>([]);
  const [index,select]=useState(0);
  const [busy,setBusy]=useState("");

  const [phase,setPhase]=useState("");
  useEffect(()=>{
    if(busy!=="正在生成图文…")return;
    let live=true;
    const timer=setInterval(()=>void work<string>("story-progress").then(value=>{if(live)setPhase(value)}).catch(()=>{if(live)setPhase("")}),500);
    return ()=>{live=false;clearInterval(timer);setPhase("")};
  },[busy]);
  const [error,setError]=useState("");
  const [note,status]=useState("");
  const [goal,setGoal]=useState("");
  const [edit,setEdit]=useState(false);
  useEffect(()=>working(Boolean(busy)||edit),[working,busy,edit]);
  const player=useRef<HTMLVideoElement>(null);
  useEffect(()=>{if(!active||web)player.current?.pause()},[active,web]);
  const [clipData,setVideo]=useState<{url:string;bytes:Uint8Array;seconds?:number;pageEnds?:number[];voice?:boolean}>();
  const video=clipData?.url;
  const [attachment,attach]=useState<{serverId:string;documentId:string;name:string}|{localText:string;name:string;reference?:string}>();
  useEffect(()=>{
    const add=(event:Event)=>{
      if(loading.current||edit){setError("请在当前创作或改稿结束后再添加文稿。");return}
      attach((event as CustomEvent).detail);
    };
    window.addEventListener("story-attach",add);
    return ()=>window.removeEventListener("story-attach",add);
  },[edit]);
  const [ready,setReady]=useState(false);
  const composer=useRef<HTMLTextAreaElement>(null);
  const input=useRef<HTMLInputElement>(null);
  const loading=useRef(false);
  const stops=useRef(0);
  const currentImages=images;
  const need=missing(story);
  const title=story.pages[0].title;
  const [detail,setDetail]=useState({title:"",caption:""});

  useEffect(()=>()=>{if(video)URL.revokeObjectURL(video)},[video]);
  useEffect(()=>{
    if(active)void work<boolean>("story-ready").then(setReady).catch(()=>setReady(false));
  },[active]);
  useEffect(()=>{
    let live=true;
    void (async()=>{
      try {
        const interrupted=await pending();
        if(live&&interrupted)offer(interrupted);
        const cached=await current();
        if(cached){
          const id=cached.saved;
          const drawn=id?await Promise.all(cached.pages.map(async(_,page)=>
            (await work<{image:string}>("read",{id,page})).image
          )).catch(()=>draw(cached)):await draw(cached);
          if(id&&(wantsReel(cached.goal)||wantsMp4(cached.goal))){
            try{
              const restored=await loadClip(id,wantsMp4(cached.goal),planProduction(cached.goal).format==="voice");
              if(live)setVideo(restored);else URL.revokeObjectURL(restored.url);
            }catch{if(live)setError(wantsMp4(cached.goal)?"图文已恢复，点击「导出 MP4」即可重试，无需重新创作。":"短片读取失败，请在作品库检查或重新转视频。")}
          }
          if(live){setStory(cached);setImages(drawn);status(missing(cached)?"进度已保存。照片只在本机处理。":"已恢复上次创作。")}
        }
      }catch{if(live)setError("无法恢复上次创作。已保存的成品仍可从作品库打开。")}
      finally{if(live)init(true)}
    })();
    return ()=>{live=false};
  },[]);
  useEffect(()=>{
    if(reset===previousReset.current||!initialized)return;
    previousReset.current=reset;
    if((goal.trim()||attachment||resumeGoal||missing(story))&&!window.confirm("开始新创作会清空未发送的输入和未完成的草稿，继续吗？"))return;
    attach(undefined);setImages([]);setStory(sample(0));setVideo(undefined);setGoal("");setError("");status("");setAttempt("");setEdit(false);select(0);
    offer("");void clearPending().catch(e=>setError(errorText(e)));
    void current(null).catch(e=>setError(errorText(e)));
    composer.current?.focus();
  },[reset,initialized,story,goal,attachment]);
  async function task(label:string, job:()=>Promise<unknown>){
    if(loading.current)return;
    loading.current=true;setBusy(label);setError("");
    try{await job()}catch(e){setError(errorText(e))}finally{loading.current=false;setBusy("")}
  }
  async function commit(next:Story,page=0,checkpoint=false){
    const drawn=await draw(next,checkpoint?i=>setBusy("正在绘制第 "+i+" / 4 页…"):undefined);
    if(missing(next)){
      await current(next);setStory(next);setVideo(undefined);play(false);setImages(drawn);select(page);
      status("进度已保存。照片只在本机处理。");return;
    }
    const mp4=wantsMp4(next.goal);
    const clip=!mp4&&wantsReel(next.goal)?await makeMovie(drawn):undefined;
    try {
      setBusy("正在校验并保存作品…");
      const saved=await saveStory(next,drawn,clip?.bytes);
      const done={...next,saved};
      setStory(done);setImages(drawn);select(page);setVideo(clip);play(!!clip);
      await current(done).catch(()=>setError("成品已入库，但未能记录当前页面。"));
      if(mp4){
        const plan=planProduction(next.goal),voice=plan.format==="voice";
        setBusy(voice?"正在逐页配音、对齐字幕并检查音视频…":"正在本机编码并逐帧检查 MP4…");
        try{
          const {version}=await work<{version:string}>("prepare",{id:saved,format:plan.format});
          setVideo(await loadClip(saved,true,voice));play(true);
          const result=plan.edit?await work<string>("edit-jy",{id:saved,format:plan.format,version}):voice?"中文配音视频、旁白和字幕已入库。":"MP4 和字幕已入库。";
          status(result+(plan.draft?" 核对预览后点击「存小红书草稿」。":" 尚未上传。"));
        }
        catch(e){setError("图文已入库。"+errorText(e))}
        return;
      }
      status(clip?"图文和无声短片已保存至作品库。":"四张图和正文已保存到作品库，已逐张回读。");
    } catch(e){if(clip)URL.revokeObjectURL(clip.url);throw e}
  }
  async function generate(n=-1,submitted=goal,resume=false){
    const text=submitted.trim();
    if(!initialized||loading.current||edit)return;
    if(n<0&&!text)return;
    if(resumeGoal&&!resume&&!window.confirm("重新创作将放弃中断任务，可能再次调用模型。继续吗？"))return;
    const answer=n<0&&localReply(text);
    if(answer){
      setAttempt("");setGoal("");setError("");status(answer);return;
    }
    const action=n<0&&!attachment&&followup(text);
    if(action&&story.saved){
      const id=story.saved;
      setAttempt("");
      await task(action.steps.slice(2).join(" → ")||"正在核对现有作品…",async()=>{
        const format=action.format==="images"&&/视频/.test(text)?(clipData?.voice?"voice":"video"):action.format;
        const {version}=await work<{version:string}>("prepare",{id,format});
        if(format!=="images"){setVideo(await loadClip(id,true,format==="voice"));play(true)}
        let result="已复用当前作品，无需重新生成。";
        if(action.edit)result=await work<string>("edit-jy",{id,format,version});
        if(action.draft&&/(?:存入|存到|上传到|保存到|存为|存小红书)/.test(text))
          result=await work<string>("save-xhs",{id,format,version});
        status(result);setGoal("");
      });
      return;
    }
    if(missing(story)&&!window.confirm("当前仍有待补照片。确定替换这份未完成的创作吗？"))return;
    setAttempt(n<0?text:examples[n]);
    if(n<0 && /(?:[五六七八九]|[5-9]|1\d)张(?:图|照片)|(?:[五六七八九]|[5-9])页/.test(text)){setError("当前支持一张封面和三张内页，请调整页数。");return}
    if(n<0&&planProduction(text).unsupported){
      setError("当前支持中文旁白，暂不支持配乐或自定义音色。");return;
    }
    const localPhotos=/(?:实拍|示例照片|真实图片|导入照片|用照片|张照片)/.test(text)&&!/不要照片|不用照片|无需照片/.test(text);
    if(n<0&&localPhotos&&/(?:搜索|检索|下载|网上找|自动找).{0,12}(?:图|照|素材)/.test(text)){
      setError("尚不能自动确认照片使用权。可改用本机三张照片，或要求绘制示意图。");return;
    }
    await task(n<0?"正在生成图文…":"正在本地绘制…",async()=>{
      const token=stops.current;
      if(n<0&&wantsMp4(text)&&!await work<boolean>("video-ready"))
        throw Error("未检测到可用的本机 FFmpeg 和 ffprobe。可改为普通无声短片。");
      if(token!==stops.current)return;
      const checkpoint=n<0&&!attachment&&!localPhotos;
      if(!resume){
        if(resumeGoal){await clearPending();offer("")}
        if(checkpoint)await pending(text);
      }
      let next:Story;
      if(n>=0) next=sample(n);
      else {
        const create=()=>work<Pick<Story,"pages"|"notice">>("story-create",{goal:text,attachment});
        const result=await (checkpoint?verifiedPlan(text,resume?undefined:create):create())
          .catch(async err=>{if(checkpoint&&!resume)await clearPending();throw err});
        if(checkpoint)offer(text);
        if(token!==stops.current){await clearPending();offer("");return}
        if(attachment&&"reference" in attachment&&attachment.reference)
          result.notice=[attachment.reference,result.notice].filter(Boolean).join("\n\n");
        next={...result,goal:text,mode:localPhotos?"本地照片":"AI 创作",photos:[]};
      }
      setBusy("正在检查画面…");
      await commit(next,0,checkpoint);
      if(checkpoint){await clearPending();offer("")}
      setGoal("");setAttempt("");attach(undefined);
    });
  }
  async function importPhotos(files:File[]){
    if(!files.length)return;
    await task("正在处理本机照片…",async()=>{
      const photos=[...story.photos];
      let slot=index?index-1:Math.max(0,photos.length%3);
      for (const file of files.slice(0,3)){
        const src=await photo(file);
        if(photos.some((x,k)=>x===src&&k!==slot))throw Error("照片重复。请选择三张不同的示例。");
        photos[slot]=src;slot=(slot+1)%3;
      }
      await commit({...story,photos,saved:undefined},slot===0?0:slot+1);
    });
  }
  function movie(){
    void task("准备视频…",async()=>{validate(story);await commit({...story,goal:story.goal+"，转视频",saved:undefined},index)});
  }
  async function makeMovie(frames:string[]){
      const result=await renderCardsToVideoReel(frames,"3:4",v=>setBusy("制作视频 "+Math.round(v*100)+"%"),3);
      try{
        const player=document.createElement("video");player.src=result.blobUrl;
        await new Promise<void>((ok,no)=>{player.onloadeddata=()=>ok();player.onerror=()=>no(Error("视频无法重开。"))});
        if(!player.videoWidth)throw Error("视频没有画面。");
        return {url:result.blobUrl,bytes:new Uint8Array(await result.blob.arrayBuffer())};
      }catch(e){URL.revokeObjectURL(result.blobUrl);throw e}
  }
  const page=story.pages[index];
  const reveal=story.saved;
  const savedAt=reveal&&/^\d{13}-/.test(reveal)
    ?new Date(Number(reveal.slice(0,13))).toLocaleString("zh-CN",{month:"numeric",day:"numeric",hour:"2-digit",minute:"2-digit"})
    :"作品库";
  const savedId=useRef(reveal);
  savedId.current=reveal;
  const copy=body(story);
  const hasWork=images.length>0&&!attempt;
  const [delivery,showDelivery]=useState(false);
  useEffect(()=>showDelivery(false),[reveal,edit,reset]);
  const welcome=!hasWork&&!busy&&!web&&!attempt;
  function save(){
    if(!hasWork||loading.current)return;
    void task(edit?"保存修改…":"正在保存…",async()=>{
      if(edit){
        const title=detail.title.trim(),caption=detail.caption.trim();
        if(count(title)<2||count(caption)<8)throw Error("标题至少 2 字，正文至少 8 字。");
        if(title!==page.title||caption!==page.caption){
          const notice=story.notice&&!story.notice.startsWith("手动改稿")?"手动改稿后请重新核对原始资料。\n"+story.notice:story.notice;
          await commit({...story,saved:undefined,notice,pages:story.pages.map((p,i)=>i===index?{...p,title,caption}:p)},index);
          setEdit(false);return;
        }
      }
      if(reveal){
        const reel=clipData?.bytes;
        if(wantsReel(story.goal)&&!wantsMp4(story.goal)&&!reel)throw Error("请先重新生成短片。");
        await verifyStory(reveal,story,images,wantsMp4(story.goal)?undefined:reel);
        if(wantsMp4(story.goal))await work("read",{id:reveal,part:planProduction(story.goal).format==="voice"?"voice":"mp4"});
      }else if(!need){await commit(story,index);setEdit(false);return}
      await current(story);
      setEdit(false);
      status(reveal?"已保存并核对作品，未创建副本。":"草稿已保存。");
    });
  }
  useEffect(()=>{
    function shortcut(e:KeyboardEvent){
      if(web||!active||!hasWork||e.isComposing)return;
      if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==="s"){
        e.preventDefault();if(!e.repeat)save();
      }
      if(e.key==="Escape"&&edit&&!busy){setEdit(false);setError("")}
    }
    window.addEventListener("keydown",shortcut);
    return ()=>window.removeEventListener("keydown",shortcut);
  });
  const message=phase||busy||error||(need&&note==="进度已保存。照片只在本机处理。"?"还缺 "+need+" 张不同的照片，已保留草稿。":note);
  return <div className="story-desk">
    <div className={"story-layout"+(welcome?" welcome":"")}>
      <aside>
        <div className="story-talk">
          <img className="story-pet" alt="Muse" src={"./muse/skins/red-panda/"+(busy?"thinking":error?"alert":"idle")+".webp"}/>
          <h2>{busy?"正在创作":welcome?"今天想创作什么？":"Muse"}</h2>
          {!hasWork&&!busy&&<p>告诉我主题和读者，按需查资料、做图文，或转成短片。</p>}
        </div>
        <CurrentAccountBadge/>
        <div className="story-log">
          {(attempt||hasWork)&&<p>{attempt||story.goal}</p>}
          {busy&&attempt&&<small>{planProduction(attempt).steps.join(" → ")}</small>}
          <div role="status">{message}</div>
          {resumeGoal&&!busy&&!attachment&&!edit&&<>
            <p>上次创作中断 · {resumeGoal.slice(0,60)}</p>
            <button onClick={()=>void generate(-1,resumeGoal,true)}>继续创作（不再调用模型）</button>
            <button onClick={()=>void task("正在清理…",async()=>{await clearPending();offer("")})}>放弃恢复</button>
          </>}
          {error&&attempt&&images.length>0&&<button onClick={()=>{setAttempt("");setError("");status("已返回上次创作。")}}>查看上次创作</button>}
        </div>
        {!busy&&<div className="story-examples">{["三分构图","留白构图","雨天摄影"].map((x,n)=><button key={x} disabled={edit||!initialized||!!attachment} title={examples[n]} onClick={()=>void generate(n)}>{welcome&&<ExampleArt scene={n}/>}<span>{x}</span>{welcome&&<ArrowUpRight size={15}/>}</button>)}</div>}
        {attachment&&<button disabled={!!busy} onClick={()=>attach(undefined)}>{attachment.name} · 本次发送到模型 ×</button>}
        <form id="chat-form" onSubmit={e=>{e.preventDefault();void generate(attachment?-1:examples.indexOf(goal.trim()))}}>
          <textarea ref={composer} disabled={!!busy||!initialized} maxLength={1500} aria-label="创作目标" placeholder={hasWork?"告诉 Muse 想怎样调整作品…":"例如，给初学者做一篇讲清日食原理的小红书图文…"} value={goal} onChange={e=>setGoal(e.target.value)}
            onKeyDown={e=>{if(e.key==="Enter"&&!e.shiftKey&&!e.nativeEvent.isComposing){e.preventDefault();e.currentTarget.form?.requestSubmit()}}}/>
          <div>{!ready?<button className="choose-model" type="button" onClick={()=>useShellStore.getState().openAccountsSection("ai")}>设置创作模型</button>:<small>按需检索 · 自动保存</small>}
          {busy==="正在生成图文…"?<button type="button" onClick={()=>{stops.current++;void work("story-stop").catch(e=>setError(errorText(e)))}}>停止</button>:<button type="submit" aria-label="生成图文" disabled={edit||!initialized||!!busy||!goal.trim()}><ArrowUp size={18}/></button>}</div>
        </form>
      </aside>
      <main hidden={welcome}>
        {!hasWork?<div className="md-empty">
          <div className="md-print" aria-hidden="true"><svg viewBox="0 0 160 186" fill="none" stroke="currentColor" strokeWidth="1.5">
            <rect x="17" y="13" width="124" height="158" rx="10" fill="white"/>
            <path d="M32 36h57M32 44h36M32 141h96M32 151h65"/>
            <rect x="32" y="59" width="94" height="67" rx="4"/>
            <circle cx="100" cy="78" r="8" fill="currentColor"/>
            <path d="M32 113l26-29 35 42m-10-12 19-17 24 23"/>
          </svg></div>
          <h2>{busy?"正在制作你的作品":error?"这次创作还没完成":"作品预览"}</h2>
          <p>{busy||error?message:"封面、内页和发布文案会出现在这里。"}</p>

        </div>:<>
        <header><strong>{title}</strong>
          {active&&!web&&!busy&&!playing&&!edit&&currentImages.length>0&&<PageCheck report={status}/>}
          <small className="save-state">{edit?"编辑中 · 保存为新版本":need?"草稿已保存":reveal?"已保存 · "+savedAt:"未保存"}</small>
          {video&&<div className="md-switch">
            <button aria-pressed={!playing} disabled={edit||!!busy} onClick={()=>play(false)}>图文</button>
            <button aria-pressed={playing} disabled={edit||!!busy} onClick={()=>play(true)}>视频</button>
          </div>}
        </header>
        <div className={web?"md-output reading":"md-output"}>
        <div className="md-art">
        <div className="story-board">
          {playing&&video?<video ref={player} controls autoPlay muted={!clipData?.voice} src={video}
            onTimeUpdate={e=>select(Math.min(images.length-1,pageAt(e.currentTarget.currentTime,clipData?.seconds??3,clipData?.pageEnds)))}
            onEnded={()=>select(images.length-1)}/>:currentImages.length>0&&<>
            <button disabled={edit||!!busy} aria-label="上一页" onClick={()=>select((index+3)%4)}><ChevronLeft/></button>
            <img alt={"图文第"+(index+1)+"页"} src={currentImages[index]}/>
            <button disabled={edit||!!busy} aria-label="下一页" onClick={()=>select((index+1)%4)}><ChevronRight/></button>
          </>}
        </div>
        <div className="story-strip">{currentImages.map((src,i)=><button key={i} aria-label={"查看第"+(i+1)+"页"} disabled={edit||!!busy} aria-pressed={index===i} onClick={()=>{play(false);select(i);setEdit(false)}}><img src={src} alt=""/></button>)}</div>
        </div>
        <section className="md-copy" hidden={web}>
          <div className="md-modes">
            <button aria-pressed={!delivery} onClick={()=>showDelivery(false)}>文案</button>
            <button aria-pressed={delivery} disabled={!reveal||edit} onClick={()=>showDelivery(true)}>制作与交付</button>
          </div>
          <div hidden={delivery}>
          <small>发布文案 · {count(copy)} 字</small>
          <h2>{title}</h2>
          <article>{copy.split("\n").map((line,i)=><p key={i}>{line}</p>)}</article>
          <button onClick={()=>void navigator.clipboard.writeText(title+"\n\n"+copy).then(()=>status("已复制标题和正文。")).catch(()=>setError("请选择文案手动复制。"))}><Copy size={14}/>复制文案</button>
          {story.notice&&<details><summary>资料来源</summary>{story.notice}</details>}
          </div>
          <div hidden={!delivery}>
          {reveal&&<div className="edition"><Check size={15}/>已保存 · {title}<small>{savedAt} · 版本 {reveal.slice(-6)}</small></div>}
          {reveal&&!edit&&<Delivery key={reveal} id={reveal} disabled={!!busy} preferred={planProduction(story.goal).format} lines={story.pages.map(p=>p.caption)} onVideo={async(voice)=>{
            const restored=await loadClip(reveal,true,voice);
            if(savedId.current!==reveal){URL.revokeObjectURL(restored.url);return}
            setVideo(restored);play(true);setError("");status("MP4 和字幕已就绪。");
          }}/>}
          </div>
        </section></div>
        {edit&&<div className="story-fields">
          <strong>第 {index+1} 页</strong>
          <input disabled={!!busy} aria-label="页标题" maxLength={11} value={detail.title} onChange={e=>setDetail({...detail,title:e.target.value})}/>
          <input disabled={!!busy} aria-label="页正文" maxLength={23} value={detail.caption} onChange={e=>setDetail({...detail,caption:e.target.value})}/>
        </div>}
        <footer>
          <small>{story.mode+" · "+count(body(story))+" 字"}　{index+1} / 4</small>
          {!edit&&story.mode==="本地照片"&&<button disabled={!!busy} onClick={()=>input.current?.click()}><ImagePlus size={16}/>补照片</button>}
          <input hidden ref={input} type="file" multiple accept="image/png,image/jpeg,image/webp" onChange={e=>{void importPhotos(Array.from(e.target.files??[]));e.target.value=""}}/>
          {edit?<button disabled={!!busy} onClick={()=>{setEdit(false);setError("")}}>取消</button>:<>
            <button disabled={!!busy} onClick={()=>{setDetail({title:page.title,caption:page.caption});setEdit(true);play(false);setError("")}}><PencilLine size={15}/>改稿</button>
            {!need&&!video&&!wantsMp4(story.goal)&&<button disabled={!!busy||images.length!==4} onClick={movie} title="生成 12 秒无声 WebM 视频"><Film size={16}/>转视频</button>}
            {reveal&&<button disabled={!!busy} onClick={()=>void work("reveal",{id:reveal}).catch(e=>setError(errorText(e)))}><FolderOpen size={16}/>打开文件夹</button>}
          </>}
          <button className="story-dark" disabled={!!busy} title="保存 (⌘S)" onClick={save}><Save size={16}/>{edit?"保存修改":need?"保存草稿":"保存作品"}</button>
        </footer></>}
        {active&&web&&!busy&&<WebPane close={closeWeb} page={hasWork?story.pages.map(p=>p.title+"\n"+p.caption).join("\n"):""} cite={attachment?undefined:(localText,name,reference)=>{attach({localText,name,reference});closeWeb()}}/>}
      </main>
    </div>
  </div>
}
