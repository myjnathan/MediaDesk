import { useEffect, useMemo, useState } from "react";
import { Image, Images, Layers, MessagesSquare, Search, Star } from "lucide-react";
import type { HandoffJournal } from "../../shared/bilingual.ts";
import { call } from "../ipc.ts";
import { describeBilingual, type WorkFormatKind, type WorkRowModel } from "../domain/works.ts";
import { useAppStore } from "../state/app-store.ts";
import { useWorkFavorites } from "./work-prefs.ts";

const FORMAT_ICONS: Record<WorkFormatKind, typeof Image> = {
  mixed: Layers,
  gallery: Images,
  thread: MessagesSquare,
  single: Image,
};

export function WorksWorkspace() {
  const account = useAppStore((state) => state.account);
  const bilingualList = useAppStore((state) => state.bilingualList);
  const bilingualListError = useAppStore((state) => state.bilingualListError);
  const refreshBilingualList = useAppStore((state) => state.refreshBilingualList);
  const activeWorkId = useAppStore((state) => state.activeWorkId);
  const setActiveWorkId = useAppStore((state) => state.setActiveWorkId);
  const setActiveWorkEdition = useAppStore((state) => state.setActiveWorkEdition);
  const setDrawer = useAppStore((state) => state.setDrawer);
  const accountKey = account?.currentId ?? "default";
  const { favorites, toggle } = useWorkFavorites();

  const [query, setQuery] = useState("");
  const [journals, setJournals] = useState<Record<string, HandoffJournal>>({});
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let live = true;
    setLoading(true);
    void (async () => {
      await refreshBilingualList();
      if (live) setLoading(false);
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
    const needle = query.trim().toLowerCase();
    return bilingualList
      .map((item) => describeBilingual(item, journals[item.id]))
      .filter((row) => !needle || row.search.toLowerCase().includes(needle))
      .sort((a, b) => b.sortKey - a.sortKey);
  }, [bilingualList, journals, query]);

  function openDetail(row: WorkRowModel) {
    setActiveWorkId(row.key);
    setActiveWorkEdition(null);
    setDrawer("workDetail");
  }

  async function reload() {
    setLoading(true);
    await refreshBilingualList();
    setLoading(false);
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
        </div>
        {bilingualListError ? (
          <div className="md-inline-error" role="alert">
            无法读取本机作品：{bilingualListError}
            <button type="button" className="soft" disabled={loading} onClick={() => void reload()}>
              重试
            </button>
          </div>
        ) : rows.length === 0 ? (
          <p className="muted-note">
            {loading ? "正在读取本机作品…" : "还没有匹配的作品。在左侧说出目标即可开始创作。"}
          </p>
        ) : (
          rows.map((row) => {
            const starred = Boolean(favorites[row.key]);
            const FormatIcon = FORMAT_ICONS[row.format.kind];
            return (
              <div className={activeWorkId === row.key ? "work-row current" : "work-row"} key={row.key}>
                <button type="button" className="work-row-main" onClick={() => openDetail(row)}>
                  <span
                    className="work-thumb"
                    role="img"
                    aria-label={`作品形态：${row.format.label}`}
                    title={`作品形态：${row.format.label}`}
                    data-work-format={row.format.kind}
                  >
                    <FormatIcon size={24} strokeWidth={1.5} aria-hidden="true" />
                    <small className="work-thumb-kind" aria-hidden="true">{row.format.short}</small>
                  </span>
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
