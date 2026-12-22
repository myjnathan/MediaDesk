import { useEffect, useState } from "react";
import { ArrowRight, RefreshCw } from "lucide-react";
import type { HandoffJournal, HandoffResult, HandoffTarget } from "../../shared/bilingual.ts";
import { call, errorText } from "../ipc.ts";
import { useAppStore } from "../state/app-store.ts";

const TARGETS: Array<{ id: HandoffTarget; label: string }> = [
  { id: "xiaohongshu-cn", label: "小红书中文版" },
  { id: "x-en", label: "X 英文版" },
];

function stateLabel(state: string): string {
  if (state === "done") return "已核对";
  if (state === "pending") return "待核实";
  if (state === "rejected") return "已拒绝";
  return "未分发";
}

export function DeliveryStage() {
  const doc = useAppStore((state) => state.doc);
  const deliverBatch = useAppStore((state) => state.deliverBatch);
  const busy = useAppStore((state) => state.busy);
  const showToast = useAppStore((state) => state.showToast);
  const [journal, setJournal] = useState<HandoffJournal | null>(null);
  const [selected, setSelected] = useState<Record<HandoffTarget, boolean>>({
    "xiaohongshu-cn": true,
    "x-en": true,
  });
  const [results, setResults] = useState<HandoffResult[]>([]);
  const [note, setNote] = useState("");

  const docId = doc?.id ?? "";
  const revisionKey = doc ? `${doc.xhs.revision}:${doc.x.revision}` : "";

  useEffect(() => {
    let live = true;
    setJournal(null);
    setResults([]);
    setNote("");
    if (!docId) return () => { live = false; };
    void (async () => {
      try {
        const status = await call<{ journal: HandoffJournal }>("studio:works", {
          op: "bilingual-deliver",
          id: docId,
          action: "status",
        });
        if (live) setJournal(status.journal);
      } catch (error) {
        if (live) setNote(errorText(error));
      }
    })();
    return () => { live = false; };
  }, [docId, revisionKey]);

  if (!doc) return null;

  async function refreshStatus() {
    try {
      const status = await call<{ journal: HandoffJournal }>("studio:works", {
        op: "bilingual-deliver",
        id: docId,
        action: "status",
      });
      setJournal(status.journal);
    } catch (error) {
      setNote(errorText(error));
    }
  }

  async function dispatch() {
    const targets = TARGETS.filter((target) => selected[target.id]).map((target) => target.id);
    if (targets.length === 0) {
      showToast("请至少选择一个分发目标。");
      return;
    }
    const outcome = await deliverBatch(targets);
    if (outcome) {
      setResults(outcome);
      await refreshStatus();
    }
  }

  return (
    <div className="deliveryView">
      <h2>本地分发</h2>
      <p>本地模拟交接，不连接平台，不自动发布。先逐端审核，再记录本地交付结果。</p>
      <div className="deliveryTargets">
        {TARGETS.map((target) => {
          const edition = target.id === "xiaohongshu-cn" ? doc.xhs : doc.x;
          const record = journal?.targets[target.id];
          return (
            <label className="row" key={target.id}>
              <input
                type="checkbox"
                checked={selected[target.id]}
                onChange={(event) => setSelected((prev) => ({ ...prev, [target.id]: event.target.checked }))}
              />
              <span>
                <b>{target.label}</b> · v{edition.revision} · {edition.approval === "approved" ? "已审核" : "待审核"}
                <small>{record ? `${stateLabel(record.state)} · ${record.message}` : "尚无本地交接记录"}</small>
              </span>
              <span className="fill" />
            </label>
          );
        })}
      </div>
      <div className="actions">
        <button type="button" className="soft" disabled={busy} onClick={() => void refreshStatus()}>
          <RefreshCw size={14} aria-hidden="true" />
          刷新状态
        </button>
        <span className="fill" />
        <button type="button" className="primary" disabled={busy} onClick={() => void dispatch()}>
          <ArrowRight size={15} aria-hidden="true" />
          核对并记录本地交接
        </button>
      </div>
      {note ? <p role="alert" className="md-error">{note}</p> : null}
      {results.length > 0 ? (
        <div className="deliveryResults" role="status">
          {results.map((row) => (
            <p key={row.target}>
              <b>{row.target === "xiaohongshu-cn" ? "小红书" : "X"}</b>：{row.state} · {row.message}
            </p>
          ))}
        </div>
      ) : null}
    </div>
  );
}
