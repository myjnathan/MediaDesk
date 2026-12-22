import type { BilingualEditionName } from "../../shared/bilingual.ts";
import { useAppStore } from "../state/app-store.ts";
import { Dialog } from "./Dialog.tsx";

function formatAt(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString("zh-CN", { hour12: false });
}

export function HistoryDrawer() {
  const doc = useAppStore((state) => state.doc);
  const viewTab = useAppStore((state) => state.viewTab);
  const restoreRevision = useAppStore((state) => state.restoreRevision);
  const setDrawer = useAppStore((state) => state.setDrawer);
  const busy = useAppStore((state) => state.busy);
  if (!doc) return null;

  const edition: BilingualEditionName = viewTab === "x" ? "x" : "xhs";
  const currentRevision = edition === "x" ? doc.x.revision : doc.xhs.revision;
  const approved = (edition === "x" ? doc.x.approval : doc.xhs.approval) === "approved";
  const entries = edition === "x"
    ? doc.x.history.map((entry) => ({
        revision: entry.revision,
        at: entry.at,
        summary: entry.content.text.slice(0, 80),
      }))
    : doc.xhs.history.map((entry) => ({
        revision: entry.revision,
        at: entry.at,
        summary: `${entry.content.title} · ${entry.content.cards[0]?.title ?? ""}`,
      }));
  const history = [...entries].reverse();

  async function restore(revision: number) {
    const next = await restoreRevision(edition, revision);
    if (next) setDrawer(null);
  }

  return (
    <Dialog title={`历史版本 · ${edition === "x" ? "X 英文" : "小红书"}`} side onClose={() => setDrawer(null)}>
      <p>
        当前版本 v{currentRevision} · {approved ? "已核对" : "未核对"}。恢复旧稿会生成一个新版本，旧回执不会沿用。
      </p>
      {viewTab !== "xhs" && viewTab !== "x" ? (
        <p className="muted-note small">当前在代码短片或本地分发标签，历史版本按小红书版本展示与恢复。</p>
      ) : null}
      {history.length === 0 ? (
        <p>还没有历史版本。每次改稿会在这里保留旧稿。</p>
      ) : (
        <div className="historyList">
          {history.map((entry) => (
            <button
              type="button"
              key={entry.revision}
              className="historyItem"
              disabled={busy}
              onClick={() => void restore(entry.revision)}
            >
              <strong>v{entry.revision} → 恢复为新版本</strong>
              <small>{formatAt(entry.at)}</small>
              <small>{entry.summary}</small>
            </button>
          ))}
        </div>
      )}
    </Dialog>
  );
}
