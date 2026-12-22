import { useEffect, useMemo, useState } from "react";
import { BookOpen, FileText, Film, Search, Star } from "lucide-react";
import type { HandoffJournal } from "../../shared/bilingual.ts";
import { call, errorText } from "../ipc.ts";
import {
  describeBilingual,
  describeLegacy,
  type WorkRowModel,
} from "../domain/works.ts";
import { useAppStore, type LegacyWork } from "../state/app-store.ts";
import { useWorkFavorites } from "./work-prefs.ts";

type FilterId = "all" | "bilingual" | "legacy";

const FILTERS: Array<{ id: FilterId; label: string }> = [
  { id: "all", label: "全部" },
  { id: "bilingual", label: "双语版本" },
  { id: "legacy", label: "图文视频" },
];

export function WorksWorkspace() {
  const account = useAppStore((state) => state.account);
  const bilingualList = useAppStore((state) => state.bilingualList);
  const refreshBilingualList = useAppStore((state) => state.refreshBilingualList);
  const activeWorkId = useAppStore((state) => state.activeWorkId);
  const setActiveWorkId = useAppStore((state) => state.setActiveWorkId);
  const setDrawer = useAppStore((state) => state.setDrawer);
  const accountKey = account?.currentId ?? "default";
  const { favorites, toggle } = useWorkFavorites();

  const [filter, setFilter] = useState<FilterId>("all");
  const [query, setQuery] = useState("");
  const [legacy, setLegacy] = useState<LegacyWork[]>([]);
  const [journals, setJournals] = useState<Record<string, HandoffJournal>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let live = true;
    setLoading(true);
    setError("");
    void refreshBilingualList();
    void (async () => {
      try {
        const list = await call<LegacyWork[]>("studio:works", { op: "list" });
        if (!live) return;
        setLegacy(Array.isArray(list) ? list : []);
      } catch (err) {
        if (live) setError(errorText(err));
      } finally {
        if (live) setLoading(false);
      }
    })();
    return () => {
      live = false;
    };
  }, [accountKey]);

  useEffect(() => {
    let live = true;
    if (bilingualList.length === 0) {
      setJournals({});
      return () => {
        live = false;
      };
    }
    void (async () => {
      const entries = await Promise.all(
        bilingualList.map(async (item) => {
          try {
            const status = await call<{ journal: HandoffJournal }>("studio:works", {
              op: "bilingual-deliver",
              id: item.id,
              action: "status",
            });
            return [item.id, status.journal] as const;
          } catch (err) {
            console.warn("无法读取作品交接状态", item.id, err);
            return null;
          }
        }),
      );
      if (!live) return;
      const next: Record<string, HandoffJournal> = {};
      for (const entry of entries) {
        if (entry) next[entry[0]] = entry[1];
      }
      setJournals(next);
    })();
    return () => {
      live = false;
    };
  }, [bilingualList, accountKey]);

  const rows = useMemo(() => {
    const list: WorkRowModel[] = [];
    if (filter === "all" || filter === "bilingual") {
      for (const item of bilingualList) list.push(describeBilingual(item, journals[item.id]));
    }
    if (filter === "all" || filter === "legacy") {
      for (const item of legacy) list.push(describeLegacy(item));
    }
    const needle = query.trim().toLowerCase();
    return list
      .filter((row) => !needle || row.search.toLowerCase().includes(needle))
      .sort((a, b) => b.sortKey - a.sortKey);
  }, [filter, bilingualList, legacy, journals, query]);

  function openDetail(row: WorkRowModel) {
    setActiveWorkId(row.key);
    setDrawer("workDetail");
  }

  function iconFor(row: WorkRowModel) {
    if (row.kind === "bilingual") return <BookOpen size={24} strokeWidth={1.5} aria-hidden="true" />;
    if (legacy.find((item) => item.id === row.id)?.video) {
      return <Film size={24} strokeWidth={1.5} aria-hidden="true" />;
    }
    return <FileText size={24} strokeWidth={1.5} aria-hidden="true" />;
  }

  return (
    <div className="page-scroll">
      <div className="page-body">
        <h1>作品</h1>
        <div className="page-toolbar">
          <label className="page-search">
            <Search size={16} strokeWidth={1.8} aria-hidden="true" />
            <input
              value={query}
              placeholder="搜索作品标题、目标或文案"
              aria-label="搜索作品"
              onChange={(event) => setQuery(event.target.value)}
            />
          </label>
          <div className="filter-tabs" role="tablist" aria-label="作品筛选">
            {FILTERS.map((item) => (
              <button
                type="button"
                role="tab"
                key={item.id}
                aria-selected={filter === item.id}
                className={filter === item.id ? "on" : ""}
                onClick={() => setFilter(item.id)}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>
        {error ? <p role="alert" className="md-error">{error}</p> : null}
        {rows.length === 0 ? (
          <p className="muted-note">
            {loading ? "正在读取本机作品…" : "还没有匹配的作品。在左侧说出目标即可开始创作。"}
          </p>
        ) : (
          rows.map((row) => {
            const starred = Boolean(favorites[row.key]);
            return (
              <div className={activeWorkId === row.key ? "work-row current" : "work-row"} key={row.key}>
                <button type="button" className="work-row-main" onClick={() => openDetail(row)}>
                  <span className="work-thumb" aria-hidden="true">{iconFor(row)}</span>
                  <span className="work-row-text">
                    <b>{row.title}</b>
                    <small>{row.meta}</small>
                  </span>
                  <span className={row.ok ? "badge ok" : "badge"}>{row.status}</span>
                </button>
                <div className="work-row-actions">
                  <button type="button" className="soft row-action" onClick={() => openDetail(row)}>
                    审核与分发
                  </button>
                  <button
                    type="button"
                    className={starred ? "star-btn on" : "star-btn"}
                    aria-label={starred ? `取消收藏：${row.title}` : `收藏：${row.title}`}
                    aria-pressed={starred}
                    title={starred ? "取消收藏" : "收藏（本机偏好）"}
                    onClick={() => toggle(row.key)}
                  >
                    <Star size={17} strokeWidth={1.7} aria-hidden="true" />
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
