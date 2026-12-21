import { useEffect, useMemo, useReducer, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  BookOpen,
  CalendarDays,
  FileText,
  Languages,
  Library,
  Search,
  Settings2,
  X,
} from "lucide-react";
import { useShellStore } from "../app-state.ts";
import { call, errorText } from "../ipc.ts";
import { libraryCall } from "../panes/library-api.ts";
import { useCreatorAccountStore } from "../stores/creator-account-store.ts";
import { useBilingualStore } from "./bilingual-store.ts";
import { requestFinderFocus } from "./finder-focus.ts";
import {
  accountKeyOf,
  buildFinderGroups,
  finderReducer,
  firstFinderEntry,
  initialFinderState,
  isStaleResult,
  normalizeFinderQuery,
  type FinderEntry,
  type FinderFileRow,
  type FinderIndex,
  type FinderKind,
} from "./finder-model.ts";
import "./finder.css";

type RawWork = { id: string; title: string; article?: boolean; video?: boolean; count?: number };
type RawBilingual = {
  id: string;
  goal?: string;
  xhs?: { title?: string; revision?: number };
  x?: { text?: string; revision?: number };
};
type RawWiki = { id: string; title: string; overview?: string; manualOpinion?: string };
type RawSchedule = { id: string; draftId: string; platform: string; plannedAt?: string | null; status?: string };
type RawDelegate = { id: string; draftId: string; platform: string; status: string; candidateTitle?: string; lastError?: string };

const PLATFORM_LABEL: Record<string, string> = {
  xiaohongshu: "小红书",
  x: "X",
  "wechat-mp": "公众号",
  douyin: "抖音",
  sspai: "少数派",
  woshipm: "人人都是产品经理",
  uisdc: "优设",
  "wechat-channels": "视频号",
};

const DELEGATE_LABEL: Record<string, string> = {
  active: "后台进行中",
  paused: "已暂停",
  revoked: "已撤权",
  completed: "候选已就绪",
  stopped: "已停止",
};

function currentAccountKey(): string {
  return accountKeyOf(useCreatorAccountStore.getState().account?.currentId);
}

function iconFor(kind: FinderKind) {
  if (kind === "work") return <Library aria-hidden="true" size={15} strokeWidth={1.8} />;
  if (kind === "bilingual") return <Languages aria-hidden="true" size={15} strokeWidth={1.8} />;
  if (kind === "file") return <FileText aria-hidden="true" size={15} strokeWidth={1.8} />;
  if (kind === "wiki") return <BookOpen aria-hidden="true" size={15} strokeWidth={1.8} />;
  if (kind === "task") return <CalendarDays aria-hidden="true" size={15} strokeWidth={1.8} />;
  return <Settings2 aria-hidden="true" size={15} strokeWidth={1.8} />;
}

const EMPTY_INDEX: FinderIndex = { works: [], bilingual: [], files: [], wikis: [], tasks: [] };

export function StudioFinderDialog({ open, onClose }: { open: boolean; onClose(): void }) {
  const accountKey = useCreatorAccountStore((state) => accountKeyOf(state.account?.currentId));
  const [state, dispatch] = useReducer(finderReducer, accountKey, initialFinderState);
  const [index, setIndex] = useState<FinderIndex>(EMPTY_INDEX);
  const [files, setFiles] = useState<FinderFileRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const field = useRef<HTMLInputElement>(null);
  const previousAccount = useRef(accountKey);

  useEffect(() => {
    if (previousAccount.current === accountKey) return;
    previousAccount.current = accountKey;
    dispatch({ type: "account", accountKey });
    setIndex(EMPTY_INDEX);
    setFiles([]);
    setError("");
    onClose();
  }, [accountKey, onClose]);

  useEffect(() => {
    if (open) {
      dispatch({ type: "open", accountKey });
      const timer = setTimeout(() => field.current?.focus(), 0);
      return () => clearTimeout(timer);
    }
    dispatch({ type: "close" });
    return undefined;
  }, [open, accountKey]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  useEffect(() => {
    if (!open) return;
    let live = true;
    const owner = accountKey;
    setLoading(true);
    setError("");
    void (async () => {
      try {
        const [works, bilingual, wiki, schedules, delegates] = await Promise.all([
          call<RawWork[]>("studio:works", { op: "list" }),
          call<RawBilingual[]>("studio:works", { op: "bilingual-list" }),
          libraryCall<{ topics?: RawWiki[] }>({ op: "wiki-list" }),
          call<RawSchedule[]>("schedule:local", { op: "list" }),
          call<RawDelegate[]>("schedule:local", { op: "delegate-list" }),
        ]);
        if (!live || isStaleResult(owner, currentAccountKey())) return;
        const tasks: FinderIndex["tasks"] = [
          ...(Array.isArray(schedules) ? schedules : []).map((row) => ({
            id: "schedule:" + row.id,
            title: row.draftId,
            detail: `排期提醒 · ${PLATFORM_LABEL[row.platform] ?? row.platform}${row.status === "completed" ? " · 已完成" : ""}`,
            keywords: `${row.platform} ${row.status ?? ""}`,
          })),
          ...(Array.isArray(delegates) ? delegates : []).map((row) => ({
            id: "delegate:" + row.id,
            title: row.candidateTitle?.trim() || row.draftId,
            detail: `后台委托 · ${DELEGATE_LABEL[row.status] ?? row.status} · ${PLATFORM_LABEL[row.platform] ?? row.platform}`,
            keywords: `${row.draftId} ${row.lastError ?? ""}`,
          })),
        ];
        setIndex({
          works: (Array.isArray(works) ? works : []).map((row) => ({
            id: row.id, title: row.title, article: row.article, video: row.video, count: row.count,
          })),
          bilingual: (Array.isArray(bilingual) ? bilingual : []).map((row) => ({
            id: row.id,
            goal: row.goal ?? "",
            xhsTitle: row.xhs?.title ?? "",
            xhsRevision: row.xhs?.revision ?? 1,
            xText: row.x?.text ?? "",
            xRevision: row.x?.revision ?? 1,
          })),
          files: [],
          wikis: (Array.isArray(wiki.topics) ? wiki.topics : []).map((row) => ({
            id: row.id, title: row.title, overview: row.overview, manualOpinion: row.manualOpinion,
          })),
          tasks,
        });
      } catch (err) {
        if (live) setError(errorText(err));
      } finally {
        if (live) setLoading(false);
      }
    })();
    return () => { live = false; };
  }, [open, accountKey]);

  useEffect(() => {
    if (!open) return;
    const query = normalizeFinderQuery(state.query);
    setFiles([]);
    if (!query) return undefined;
    let live = true;
    const owner = accountKey;
    const timer = setTimeout(() => {
      void libraryCall<{ hits?: FinderFileRow[] }>({ op: "search", query }).then((result) => {
        if (!live || isStaleResult(owner, currentAccountKey())) return;
        setFiles((Array.isArray(result.hits) ? result.hits : []).map((hit) => ({
          folderId: hit.folderId,
          folderName: hit.folderName,
          relPath: hit.relPath,
          name: hit.name,
          excerpt: hit.excerpt,
          note: hit.note,
          matched: true,
        })));
      }).catch((err) => {
        if (!live) return;
        setFiles([]);
        setError(errorText(err));
      });
    }, 120);
    return () => { live = false; clearTimeout(timer); };
  }, [open, accountKey, state.query]);

  const groups = useMemo(
    () => buildFinderGroups({ ...index, files }, state.query),
    [index, files, state.query],
  );
  const flat = useMemo(() => groups.flatMap((group) => group.items), [groups]);

  function choose(entry: FinderEntry) {
    const target = entry.target;
    const shell = useShellStore.getState();
    if (target.kind === "work") {
      shell.setActiveTab("today");
      requestFinderFocus({ kind: "work", id: target.id, accountKey });
    } else if (target.kind === "bilingual") {
      shell.setActiveTab("workshop");
      void useBilingualStore.getState().open(target.id);
    } else if (target.kind === "source") {
      shell.setActiveTab("sources");
      requestFinderFocus({ kind: "source", folderId: target.folderId, relPath: target.relPath, accountKey });
    } else if (target.kind === "wiki") {
      shell.setActiveTab("sources");
      requestFinderFocus({ kind: "wiki", topicId: target.topicId, accountKey });
    } else if (target.kind === "tab") {
      shell.setActiveTab(target.tab);
    } else {
      shell.closeExtensions();
      shell.openAccountsSection(target.section);
    }
    setFiles([]);
    onClose();
  }

  if (!open) return null;
  const query = normalizeFinderQuery(state.query);
  return createPortal(
    <div
      className="md-finder-backdrop"
      role="presentation"
      onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}
    >
      <section className="md-finder" role="dialog" aria-modal="true" aria-label="全局查找">
        <header className="md-finder-search">
          <Search aria-hidden="true" size={18} strokeWidth={1.8} />
          <input
            ref={field}
            type="search"
            aria-label="全局关键词"
            placeholder="查找资料、作品、任务或设置"
            autoComplete="off"
            spellCheck={false}
            value={state.query}
            onChange={(event) => {
              setError("");
              dispatch({ type: "query", value: event.target.value });
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                if (event.nativeEvent.isComposing) return;
                const first = firstFinderEntry(groups);
                if (first) {
                  event.preventDefault();
                  choose(first);
                }
              } else if (event.key === "Escape") {
                event.preventDefault();
                event.stopPropagation();
                onClose();
              }
            }}
          />
          <button type="button" aria-label="关闭查找" onClick={onClose}>
            <X aria-hidden="true" size={16} strokeWidth={1.8} />
          </button>
        </header>
        {error && <p className="md-finder-error" role="alert">{error}</p>}
        <div className="md-finder-results" id="finder-hits">
          {loading && <p className="md-finder-empty">正在读取当前身份下的资料…</p>}
          {!loading && !error && flat.length === 0 && (
            <p className="md-finder-empty">{query ? "当前身份下无匹配结果。" : "输入关键词查找作品、资料、任务或设置。"}</p>
          )}
          {groups.map((group) => (
            <section key={group.name} className="md-finder-group" aria-label={group.name}>
              <h3>{group.name}</h3>
              <ul>
                {group.items.map((item) => (
                  <li key={item.id}>
                    <button type="button" data-finder-id={item.id} onClick={() => choose(item)}>
                      {iconFor(item.kind)}
                      <span>
                        <strong>{item.title}</strong>
                        <small>{item.detail}</small>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
        <footer className="md-finder-foot">
          <span>仅搜索当前创作身份</span>
          <span><kbd>Enter</kbd> 打开首个结果 · <kbd>Esc</kbd> 关闭</span>
        </footer>
      </section>
    </div>,
    document.body,
  );
}
