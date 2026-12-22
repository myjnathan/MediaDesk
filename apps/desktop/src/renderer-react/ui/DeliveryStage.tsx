import { useEffect, useState } from "react";
import { ArrowRight, RefreshCw } from "lucide-react";
import type { HandoffJournal, HandoffResult, HandoffTarget } from "../../shared/bilingual.ts";
import { call, errorText } from "../ipc.ts";
import {
  DELIVERY_TARGETS,
  deliveryCtaLabel,
  deliveryEligible,
  deliveryGateText,
  type DeliveryTarget,
} from "../domain/delivery.ts";
import type { SessionStatus } from "../domain/session.ts";
import { useAppStore } from "../state/app-store.ts";

function stateLabel(state: string): string {
  if (state === "done") return "已核对";
  if (state === "pending") return "待核实";
  if (state === "rejected") return "已拒绝";
  return "未分发";
}

async function fetchSessions(): Promise<Record<string, SessionStatus | null>> {
  const entries = await Promise.all(
    DELIVERY_TARGETS.map(async (item) => {
      try {
        const session = await call<SessionStatus>("account:session", {
          op: "status",
          platform: item.platform,
        });
        return [item.target, session] as const;
      } catch (error) {
        console.warn("无法读取平台登录状态", item.platform, error);
        return [item.target, null] as const;
      }
    }),
  );
  const next: Record<string, SessionStatus | null> = {};
  for (const [target, session] of entries) next[target] = session;
  return next;
}

export function DeliveryStage() {
  const doc = useAppStore((state) => state.doc);
  const deliverBatch = useAppStore((state) => state.deliverBatch);
  const approveEdition = useAppStore((state) => state.approveEdition);
  const busy = useAppStore((state) => state.busy);
  const drawer = useAppStore((state) => state.drawer);
  const pushDrawer = useAppStore((state) => state.pushDrawer);
  const showToast = useAppStore((state) => state.showToast);
  const [journal, setJournal] = useState<HandoffJournal | null>(null);
  const [sessions, setSessions] = useState<Record<string, SessionStatus | null>>({});
  const [selected, setSelected] = useState<Record<HandoffTarget, boolean>>({
    "xiaohongshu-cn": false,
    "x-en": false,
  });
  const [results, setResults] = useState<HandoffResult[]>([]);
  const [note, setNote] = useState("");
  const [loading, setLoading] = useState(true);

  const docId = doc?.id ?? "";
  const revisionKey = doc ? `${doc.xhs.revision}:${doc.x.revision}` : "";

  useEffect(() => {
    let live = true;
    setJournal(null);
    setSessions({});
    setResults([]);
    setNote("");
    setSelected({ "xiaohongshu-cn": false, "x-en": false });
    if (!docId) {
      setLoading(false);
      return () => { live = false; };
    }
    setLoading(true);
    void (async () => {
      try {
        const [status, slots] = await Promise.all([
          call<{ journal: HandoffJournal }>("studio:works", {
            op: "bilingual-deliver",
            id: docId,
            action: "status",
          }),
          fetchSessions(),
        ]);
        if (!live) return;
        setJournal(status.journal);
        setSessions(slots);
      } catch (error) {
        if (live) setNote(errorText(error));
      } finally {
        if (live) setLoading(false);
      }
    })();
    return () => { live = false; };
  }, [docId, revisionKey]);

  useEffect(() => {
    if (drawer !== null || !docId) return;
    let live = true;
    void fetchSessions().then((slots) => {
      if (live) setSessions(slots);
    });
    return () => { live = false; };
  }, [drawer, docId, revisionKey]);

  if (!doc) return null;

  function eligible(item: DeliveryTarget): boolean {
    const approved = (item.edition === "xhs" ? doc!.xhs.approval : doc!.x.approval) === "approved";
    return deliveryEligible(approved, sessions[item.target]);
  }

  const chosenCount = DELIVERY_TARGETS.filter((item) => selected[item.target] && eligible(item)).length;
  const approvedCount = DELIVERY_TARGETS.filter((item) => (item.edition === "xhs" ? doc.xhs : doc.x).approval === "approved").length;
  const loggedInCount = DELIVERY_TARGETS.filter((item) => sessions[item.target]?.state === "authenticated").length;
  const ctaLabel = deliveryCtaLabel(approvedCount, loggedInCount, DELIVERY_TARGETS.length);

  async function refreshStatus() {
    try {
      const [status, slots] = await Promise.all([
        call<{ journal: HandoffJournal }>("studio:works", {
          op: "bilingual-deliver",
          id: docId,
          action: "status",
        }),
        fetchSessions(),
      ]);
      setJournal(status.journal);
      setSessions(slots);
      setNote("");
    } catch (error) {
      setNote(errorText(error));
    }
  }

  async function handleApprove(item: DeliveryTarget) {
    if (!doc || busy) return;
    const revision = item.edition === "xhs" ? doc.xhs.revision : doc.x.revision;
    const next = await approveEdition(item.edition, revision);
    if (next) await refreshStatus();
  }

  async function dispatch() {
    const targets = DELIVERY_TARGETS
      .filter((item) => selected[item.target] && eligible(item))
      .map((item) => item.target);
    if (targets.length === 0) {
      showToast(`${ctaLabel}。`);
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
      <p>本地模拟交接，不连接平台，不自动发布。只在当前版本已审核且平台已登录时允许勾选。</p>
      {loading ? <p className="muted-note">正在读取版本与平台登录状态…</p> : null}
      <div className="deliveryTargets">
        {DELIVERY_TARGETS.map((item) => {
          const edition = item.edition === "xhs" ? doc.xhs : doc.x;
          const record = journal?.targets[item.target];
          const session = sessions[item.target] ?? null;
          const approved = edition.approval === "approved";
          const loggedIn = session?.state === "authenticated";
          const canSelect = deliveryEligible(approved, session);
          return (
            <div className="row" key={item.target}>
              <input
                type="checkbox"
                aria-label={`选择 ${item.label}`}
                checked={selected[item.target] && canSelect}
                disabled={busy || loading || !canSelect}
                onChange={(event) => setSelected((prev) => ({ ...prev, [item.target]: event.target.checked }))}
              />
              <span>
                <span className="delivery-line">
                  <b>{item.label}</b>
                  <span className={approved ? "badge ok" : "badge"}>{approved ? "已审核" : "待审核"}</span>
                  <span className={loggedIn ? "badge ok" : "badge"}>{loggedIn ? "已登录" : "未登录"}</span>
                  <span className="badge">v{edition.revision}</span>
                  {record?.unknown || record?.state === "pending" ? <span className="badge">结果未知</span> : null}
                  {record?.state === "done" ? <span className="badge ok">已回读</span> : null}
                </span>
                <small>{deliveryGateText(approved, session)}</small>
                <small>{record ? `${stateLabel(record.state)} · ${record.message}` : "尚无本地交接记录"}</small>
              </span>
              <span className="deliveryTargetActions">
                {!approved ? (
                  <button
                    type="button"
                    className="soft"
                    disabled={busy || loading}
                    onClick={() => void handleApprove(item)}
                  >
                    审核
                  </button>
                ) : null}
                {!loggedIn ? (
                  <button type="button" className="soft" onClick={() => pushDrawer("accounts")}>
                    去登录
                  </button>
                ) : null}
              </span>
            </div>
          );
        })}
      </div>
      <div className="actions">
        <button type="button" className="soft" disabled={busy} onClick={() => void refreshStatus()}>
          <RefreshCw size={14} aria-hidden="true" />
          刷新状态
        </button>
        <span className="fill" />
        <button type="button" className="primary" disabled={busy || loading || chosenCount === 0} onClick={() => void dispatch()}>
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
