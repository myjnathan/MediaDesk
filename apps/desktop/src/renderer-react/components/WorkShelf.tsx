import { Delivery } from "../story/Delivery.tsx";
import { voiceLines } from "../story/voice-lines.ts";
import { useEffect, useState } from "react";
import { AlertTriangle, FolderOpen, ChevronLeft, ChevronRight } from "lucide-react";
import { call, errorText } from "../ipc.ts";
import { libraryCall } from "../panes/library-api.ts";
import {
  consumeFinderFocus,
  subscribeFinderFocus,
  takeFinderFocus,
  type FinderFocus,
} from "../story/finder-focus.ts";
import { useCreatorAccountStore } from "../stores/creator-account-store.ts";
import { BilingualWorkList } from "./BilingualWorkList.tsx";
import {
  revokedCitationFolders,
  standardItems,
  workKindBadges,
  worksEmptyVisible,
  type WorksFilter,
} from "./works-filter.ts";

type Work = { id: string; title: string; article: boolean; video: boolean; count: number };
type View = { mime?: string; html?: string; video?: Uint8Array; image?: string; text?: string };

export function WorkShelf({ query, filter = "all" }: { query: string; filter?: WorksFilter }) {
  const accountKey = useCreatorAccountStore((state) => state.account?.currentId ?? "default");
  const [items, setItems] = useState<Work[]>([]);
  const [bilingualCount, setBilingualCount] = useState(0);
  const [work, select] = useState<Work | null>(null);
  const [movie, play] = useState(false);
  const [copy, setCopy] = useState({ text: "", notice: "" });
  const [activeFolders, setFolders] = useState<string[] | null>(null);
  const [revision, bump] = useState(0);
  const [error, warn] = useState("");
  const [revokedById, setRevokedById] = useState<Record<string, boolean>>({});
  const [focusId, setFocusId] = useState<string | null>(null);
  const [page, move] = useState(0);
  const [player, source] = useState("");
  const [view, show] = useState<View>({});
  useEffect(() => {
    const refresh = () => bump((value) => value + 1);
    window.addEventListener("library-changed", refresh);
    return () => window.removeEventListener("library-changed", refresh);
  }, []);
  useEffect(() => {
    let live = true;
    setCopy({ text: "", notice: "" });
    if (work) void call<{ text: string; notice: string }>("studio:works", { op: "read", id: work.id, part:"copy" }).then(value => { if (live) setCopy(value); }).catch(e => warn(errorText(e)));
    return () => { live = false; };
  }, [work]);
  useEffect(() => {
    const onFocus = (focus: FinderFocus) => {
      if (focus.kind !== "work" || focus.accountKey !== accountKey) return;
      consumeFinderFocus(focus);
      setFocusId(focus.id);
    };
    const pending = takeFinderFocus("work", accountKey);
    if (pending) onFocus(pending);
    return subscribeFinderFocus(onFocus);
  }, [accountKey]);
  useEffect(() => {
    if (!focusId) return;
    const row = items.find((item) => item.id === focusId);
    if (!row) return;
    setFocusId(null);
    play(false);
    move(0);
    select(row);
  }, [focusId, items]);
  useEffect(() => {
    let active = true;
    select(null);
    setItems([]);
    setFocusId(null);
    setRevokedById({});
    void call<Work[]>("studio:works", { op: "list" }).then(rows => {
      if (active) setItems(rows);
    }).catch(e => { if (active) warn(errorText(e)); });
    return () => { active = false; };
  }, [accountKey]);
  useEffect(() => {
    let active = true;
    setFolders(null);
    void libraryCall<{ folders?: Array<{ name?: unknown }> }>({ op: "folders" }).then(result => {
      if (!active) return;
      setFolders((Array.isArray(result.folders) ? result.folders : [])
        .map((folder) => (typeof folder.name === "string" ? folder.name : ""))
        .filter(Boolean));
    }).catch(() => { if (active) setFolders([]); });
    return () => { active = false; };
  }, [accountKey, revision]);
  useEffect(() => {
    if (!activeFolders) return;
    let live = true;
    const folders = activeFolders;
    void (async () => {
      const next: Record<string, boolean> = {};
      for (const row of items) {
        try {
          const value = await call<{ text?: string; notice?: string }>("studio:works", { op: "read", id: row.id, part:"copy" });
          next[row.id] = revokedCitationFolders(value.notice ?? "", folders).length > 0;
        } catch {
          // Corrupt or moved works are reported when opened; leave their badge off here.
          next[row.id] = false;
        }
      }
      if (live) setRevokedById(next);
    })();
    return () => { live = false; };
  }, [items, activeFolders, accountKey]);
  useEffect(() => {
    if (!work) return;
    let active = true;
    show({});
    warn("");
    void call<View>("studio:works", { op: "read", id: work.id, page, part: movie ? "video" : undefined }).then(data => {
      if (active) show(data);
    }).catch(e => { if (active) warn(errorText(e)); });
    return () => { active = false; };
  }, [work, page, movie]);
  useEffect(() => {
    if (!view.video) return;
    const url = URL.createObjectURL(new Blob([new Uint8Array(view.video)], { type: view.mime ?? "video/webm" }));
    source(url);
    return () => URL.revokeObjectURL(url);
  }, [view.video]);
  const filtered = standardItems(filter, items, query);
  const revoked = revokedCitationFolders(copy.notice, activeFolders);
  return <section className="work-shelf">
    {error && <p role="alert">{error}</p>}
    {work ? <>
      <div className="shelf-bar">
        <button className="btn small" onClick={() => select(null)}><ChevronLeft size={15} />全部成品</button>
        <strong>{work.title}</strong>
        <span className="work-badges">
          {workKindBadges(work).map((badge) => <em key={badge} className="work-badge" data-tone="muted">{badge}</em>)}
          {revoked.length > 0 && <em className="work-badge" data-tone="warn">已撤销引用</em>}
        </span>
        {work.video && work.count > 1 && <button className="btn" onClick={() => play(!movie)}>{movie ? "查看图文" : "播放短片"}</button>}
        <button className="btn small" onClick={() => void call("studio:works", { op: "reveal", id: work.id }).catch(e => warn(errorText(e)))}><FolderOpen size={15} />查看文件</button>
      </div>
      {revoked.length > 0 && (
        <p className="work-revoked-citations" role="status">
          <AlertTriangle aria-hidden="true" size={14} strokeWidth={1.8} />
          引用目录已撤销：{revoked.join("、")} · 历史作品保留，不再参与检索
        </p>
      )}
      {work.count === 4 && <Delivery key={work.id} id={work.id} lines={voiceLines(copy.text)} />}
      {view.html && <iframe sandbox="" referrerPolicy="no-referrer" title="文章预览" className="saved-article"
        srcDoc={`<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:"><style>body{max-width:660px;margin:20px auto;padding:12px}</style>` + view.html} />}
      {view.video && <video className="saved-page" controls controlsList="nodownload" src={player} />}
      {view.image && <img className="saved-page" src={view.image} alt={work.title} />}
      {view.text && <article className="saved-text">{view.text}</article>}
      {!movie && work.count > 1 && <div className="shelf-pages">
        <button className="btn" aria-label="上一张" disabled={!page} onClick={() => move(page - 1)}><ChevronLeft size={15} /></button>
        {page + 1} / {work.count}
        <button className="btn" aria-label="下一张" disabled={page + 1 >= work.count} onClick={() => move(page + 1)}><ChevronRight size={15} /></button>
      </div>}
      {copy.text && <article className="saved-text">{copy.text}</article>}
      {copy.notice && <details className="saved-text"><summary>资料来源</summary>{copy.notice}</details>}
    </> : <>
      <BilingualWorkList filter={filter} query={query} heading={filter === "all"} onVisibleCount={setBilingualCount} />
      {filter !== "bilingual" && <>
        {filter === "all" && filtered.length > 0 && <h3 className="md-shelf-heading">图文视频</h3>}
        {worksEmptyVisible(filter, filtered.length, bilingualCount) && !error && <p className="empty-line">{query ? "没有匹配的作品" : "保存后的图文和文章会出现在这里。"}</p>}
        {filtered.map(row => <button className="work-row" key={row.id} data-work-id={row.id} onClick={() => { play(false); move(0); select(row); }}>
          <strong>{row.title}</strong>
          <span className="work-badges">
            {workKindBadges(row).map((badge) => <em key={badge} className="work-badge" data-tone="muted">{badge}</em>)}
            {revokedById[row.id] && <em className="work-badge" data-tone="warn">已撤销引用</em>}
          </span>
          <time>{new Date(Number(row.id.split("-")[0])).toLocaleString("zh-CN")}</time>
        </button>)}
      </>}
    </>}
  </section>;
}
