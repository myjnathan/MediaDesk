import {Delivery} from "../story/Delivery.tsx";
import {voiceLines} from "../story/voice-lines.ts";
import { useEffect, useState } from "react";
import { FolderOpen, ChevronLeft, ChevronRight } from "lucide-react";
import { call, errorText } from "../ipc.ts";

type Work = { id: string; title: string; article: boolean; video: boolean; count: number };
type View = { mime?:string; html?: string; video?: Uint8Array; image?: string; text?: string };

export function WorkShelf({ query }: {query: string}) {
  const [items, setItems] = useState<Work[]>([]);
  const [work, select] = useState<Work | null>(null);
  const [movie,play]=useState(false);
  const [copy,setCopy]=useState({text:"",notice:""});
  useEffect(()=>{
    let live=true;
    setCopy({text:"",notice:""});
    if(work?.count===4)void call<{text:string;notice:string}>("studio:works",{op:"read",id:work.id,part:"copy"}).then(value=>{if(live)setCopy(value)}).catch(e=>warn(errorText(e)));
    return ()=>{live=false};
  },[work]);
  const [page, move] = useState(0);
  const [player, source] = useState("");
  const [view, show] = useState<View>({});
  const [error, warn] = useState("");
  useEffect(() => {
    let active = true;
    void call<Work[]>("studio:works", {op:"list"}).then(rows => {
      if (active) setItems(rows);
    }).catch(e => warn(errorText(e)));
    return () => { active = false; };
  }, []);
  useEffect(() => {
    if (!work) return;
    let active = true;
    show({});
    warn("");
    void call<View>("studio:works", {op:"read", id:work.id, page,part:movie?"video":undefined}).then(data => {
      if (active) show(data);
    }).catch(e => { if (active) warn(errorText(e)); });
    return () => { active = false; };
  }, [work, page,movie]);
  useEffect(() => {
    if (!view.video) return;
    const url = URL.createObjectURL(new Blob([new Uint8Array(view.video)], {type:view.mime??"video/webm"}));
    source(url);
    return () => URL.revokeObjectURL(url);
  }, [view.video]);
  const filtered = items.filter(row => row.title.toLowerCase().includes(query.toLowerCase()));
  return <section className="work-shelf">
    {error && <p role="alert">{error}</p>}
    {work ? <>
      <div className="shelf-bar">
        <button className="btn small" onClick={() => select(null)}><ChevronLeft size={15}/>全部成品</button>
        <strong>{work.title}</strong>
        {work.video&&work.count>1&&<button className="btn" onClick={()=>play(!movie)}>{movie?"查看图文":"播放短片"}</button>}
        <button className="btn small" onClick={() => void call("studio:works", {op:"reveal", id:work.id}).catch(e => warn(errorText(e)))}><FolderOpen size={15}/>查看文件</button>
      </div>
      {work.count===4&&<Delivery key={work.id} id={work.id} lines={voiceLines(copy.text)}/>}
      {view.html && <iframe sandbox="" referrerPolicy="no-referrer" title="文章预览" className="saved-article"
        srcDoc={`<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:"><style>body{max-width:660px;margin:20px auto;padding:12px}</style>` + view.html}/>}
      {view.video && <video className="saved-page" controls controlsList="nodownload" src={player}/>}
      {view.image && <img className="saved-page" src={view.image} alt={work.title}/>}
      {view.text && <article className="saved-text">{view.text}</article>}
      {!movie&&work.count > 1 && <div className="shelf-pages">
        <button className="btn" aria-label="上一张" disabled={!page} onClick={() => move(page - 1)}><ChevronLeft size={15}/></button>
        {page + 1} / {work.count}
        <button className="btn" aria-label="下一张" disabled={page + 1 >= work.count} onClick={() => move(page + 1)}><ChevronRight size={15}/></button>
      </div>}
      {copy.text&&<article className="saved-text">{copy.text}</article>}
      {copy.notice&&<details className="saved-text"><summary>资料来源</summary>{copy.notice}</details>}
    </> : <>
      {!filtered.length && !error && <p className="empty-line">{query ? "没有匹配的作品" : "保存后的图文和文章会出现在这里。"}</p>}
      {filtered.map(row => <button className="work-row" key={row.id} onClick={() => { play(false);move(0); select(row); }}>
        <strong>{row.title}</strong><span>{row.video ? row.count>1?"图文 · 短视频":"短视频" : row.article ? "公众号文章" : row.count + " 张图片"}</span>
        <time>{new Date(Number(row.id.split("-")[0])).toLocaleString("zh-CN")}</time>
      </button>)}
    </>}
  </section>;
}
