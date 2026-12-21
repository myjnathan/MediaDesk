import { useEffect, useState } from "react";
import { FolderOpen } from "lucide-react";
import type { BilingualSummary, HandoffJournal } from "../../shared/bilingual.ts";
import { useShellStore } from "../app-state.ts";
import { call, errorText } from "../ipc.ts";
import { useBilingualStore } from "../story/bilingual-store.ts";
import { accountKeyOf } from "../story/finder-model.ts";
import { useCreatorAccountStore } from "../stores/creator-account-store.ts";
import {
  approvalLabel,
  bilingualItems,
  handoffSummary,
  platformRevisions,
  type WorksFilter,
} from "./works-filter.ts";
import "../story/finder.css";

interface BilingualWorkListProps {
  filter: WorksFilter;
  query: string;
  heading?: boolean;
  onVisibleCount?: (count: number) => void;
}

export function BilingualWorkList({ filter, query, heading = false, onVisibleCount }: BilingualWorkListProps) {
  const accountKey = useCreatorAccountStore((state) => accountKeyOf(state.account?.currentId));
  const [items, setItems] = useState<BilingualSummary[]>([]);
  const [journals, setJournals] = useState<Record<string, HandoffJournal>>({});
  const [error, setError] = useState("");
  const [journalError, setJournalError] = useState("");
  const [openError, setOpenError] = useState("");

  useEffect(() => {
    let live = true;
    setItems([]);
    setJournals({});
    setError("");
    setJournalError("");
    const refresh = () => {
      void call<BilingualSummary[]>("studio:works", { op: "bilingual-list" }).then((rows) => {
        if (!live) return;
        setItems(Array.isArray(rows) ? rows : []);
        setError("");
      }).catch((err) => {
        if (live) setError(errorText(err));
      });
    };
    refresh();
    window.addEventListener("bilingual-changed", refresh);
    return () => {
      live = false;
      window.removeEventListener("bilingual-changed", refresh);
    };
  }, [accountKey]);

  const visible = bilingualItems(filter, items, query);
  const visibleCount = visible.length;

  useEffect(() => {
    onVisibleCount?.(visibleCount);
  }, [onVisibleCount, visibleCount]);

  useEffect(() => {
    if (!visible.length) {
      setJournals({});
      return undefined;
    }
    let live = true;
    setJournalError("");
    void (async () => {
      const next: Record<string, HandoffJournal> = {};
      for (const row of visible) {
        try {
          const result = await call<{ journal: HandoffJournal }>("studio:works", {
            op: "bilingual-deliver", id: row.id, action: "status",
          });
          next[row.id] = result.journal;
        } catch (err) {
          if (live) setJournalError(errorText(err));
        }
      }
      if (live) setJournals(next);
    })();
    return () => { live = false; };
  }, [items, filter, query, accountKey]);

  if (filter === "media") return null;
  if (error) return <p role="alert" className="md-source-error">{error}</p>;
  if (!visible.length) {
    if (filter !== "bilingual") return null;
    return <p className="empty-line">{query.trim() ? "没有匹配的双语作品" : "保存后的双语作品会出现在这里。"}</p>;
  }

  async function openSaved(id: string) {
    setOpenError("");
    await useBilingualStore.getState().open(id);
    const store = useBilingualStore.getState();
    if (store.doc?.id === id) {
      useShellStore.getState().setActiveTab("workshop");
    } else if (store.error) {
      setOpenError(store.error);
    }
  }

  return (
    <section className="md-bilingual-section" aria-label="双语作品">
      {heading && <h3 className="md-shelf-heading">双语版本</h3>}
      {openError && <p role="alert" className="md-source-error">{openError}</p>}
      {journalError && <p role="status" className="work-journal-error">交接状态暂不可读：{journalError}</p>}
      <ul className="md-bilingual-list">
        {visible.map((row) => {
          const handoff = handoffSummary(journals[row.id]);
          return (
            <li className="md-bilingual-row" key={row.id} data-bilingual-id={row.id}>
              <div>
                <strong>{row.xhs.title || row.goal || "双语作品"}</strong>
                <small>
                  {row.goal ? row.goal + " · " : ""}
                  {platformRevisions(row)} · X {row.x.posts} 帖
                </small>
              </div>
              <span className="work-badges">
                <em className="work-badge" data-tone={row.xhs.approval === "approved" ? "ok" : "muted"}>
                  小红书 {approvalLabel(row.xhs.approval)}
                </em>
                <em className="work-badge" data-tone={row.x.approval === "approved" ? "ok" : "muted"}>
                  X {approvalLabel(row.x.approval)}
                </em>
                <em className="work-badge" data-tone={handoff.tone} data-handoff="1">{handoff.label}</em>
              </span>
              <button type="button" className="md-bilingual-open" onClick={() => void openSaved(row.id)}>
                <FolderOpen aria-hidden="true" size={14} strokeWidth={1.8} />
                打开编辑
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
