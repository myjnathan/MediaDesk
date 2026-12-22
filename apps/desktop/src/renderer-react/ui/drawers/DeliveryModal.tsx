import { useEffect, useState } from "react";
import { FileText } from "lucide-react";
import type { HandoffJournal, HandoffPreview, HandoffResult } from "../../../shared/bilingual.ts";
import { call, errorText } from "../../ipc.ts";
import {
  DELIVERY_TARGETS,
  deliveryCtaLabel,
  deliveryEligible,
  deliveryGateText,
} from "../../domain/delivery.ts";
import { sessionPhaseLabel, type SessionStatus } from "../../domain/session.ts";
import { handoffStateLabel } from "../../domain/works.ts";
import { useAppStore } from "../../state/app-store.ts";
import { Dialog } from "../Dialog.tsx";
import { cardDataUrl, renderCardSvg } from "../card-svg.ts";

const TARGETS = DELIVERY_TARGETS;

let preserved: { key: string; selected: Record<string, boolean>; results: HandoffResult[] } | null = null;

interface DeliveryState {
  previews: Record<string, HandoffPreview | null>;
  sessions: Record<string, SessionStatus | null>;
  journal: HandoffJournal;
}

async function fetchDeliveryState(docId: string): Promise<DeliveryState> {
  const [status, ...rest] = await Promise.all([
    call<{ journal: HandoffJournal }>("studio:works", {
      op: "bilingual-deliver",
      id: docId,
      action: "status",
    }),
    ...TARGETS.map(async (item) => {
      try {
        const preview = await call<HandoffPreview>("studio:works", {
          op: "bilingual-deliver",
          id: docId,
          action: "preview",
          target: item.target,
        });
        return { kind: "preview" as const, target: item.target, value: preview };
      } catch (err) {
        console.warn("无法读取分发预览", item.target, err);
        return { kind: "preview" as const, target: item.target, value: null };
      }
    }),
    ...TARGETS.map(async (item) => {
      try {
        const session = await call<SessionStatus>("account:session", {
          op: "status",
          platform: item.platform,
        });
        return { kind: "session" as const, target: item.target, value: session };
      } catch (err) {
        console.warn("无法读取平台登录状态", item.platform, err);
        return { kind: "session" as const, target: item.target, value: null };
      }
    }),
  ]);
  const previews: Record<string, HandoffPreview | null> = {};
  const sessions: Record<string, SessionStatus | null> = {};
  for (const entry of rest) {
    if (entry.kind === "preview") previews[entry.target] = entry.value;
    else sessions[entry.target] = entry.value;
  }
  return { previews, sessions, journal: status.journal };
}

function defaultSelection(state: DeliveryState): Record<string, boolean> {
  const selection: Record<string, boolean> = {};
  for (const item of TARGETS) {
    selection[item.target] = deliveryEligible(
      state.previews[item.target]?.approved === true,
      state.sessions[item.target],
    );
  }
  return selection;
}

export function DeliveryModal() {
  const doc = useAppStore((state) => state.doc);
  const busy = useAppStore((state) => state.busy);
  const deliverBatch = useAppStore((state) => state.deliverBatch);
  const approveEdition = useAppStore((state) => state.approveEdition);
  const showToast = useAppStore((state) => state.showToast);
  const popDrawer = useAppStore((state) => state.popDrawer);
  const pushDrawer = useAppStore((state) => state.pushDrawer);

  const [previews, setPreviews] = useState<Record<string, HandoffPreview | null>>({});
  const [sessions, setSessions] = useState<Record<string, SessionStatus | null>>({});
  const [journal, setJournal] = useState<HandoffJournal | null>(null);
  const [selected, setSelected] = useState<Record<string, boolean>>({});
  const [results, setResults] = useState<HandoffResult[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [confirmRetry, setConfirmRetry] = useState(false);

  const docId = doc?.id ?? "";
  const revisionKey = doc ? `${doc.xhs.revision}:${doc.x.revision}` : "";

  useEffect(() => {
    let live = true;
    setPreviews({});
    setSessions({});
    setJournal(null);
    setSelected({});
    setResults([]);
    setError("");
    setConfirmRetry(false);
    if (!docId) {
      setLoading(false);
      return () => {
        live = false;
      };
    }
    setLoading(true);
    const currentKey = `${docId}:${revisionKey}`;
    void (async () => {
      try {
        const next = await fetchDeliveryState(docId);
        if (!live) return;
        const saved = preserved && preserved.key === currentKey ? preserved : null;
        preserved = null;
        setPreviews(next.previews);
        setSessions(next.sessions);
        setJournal(next.journal);
        setSelected(saved ? { ...defaultSelection(next), ...saved.selected } : defaultSelection(next));
        if (saved) setResults(saved.results);
      } catch (err) {
        if (live) setError(errorText(err));
      } finally {
        if (live) setLoading(false);
      }
    })();
    return () => {
      live = false;
    };
  }, [docId, revisionKey]);

  if (!doc) {
    return (
      <Dialog title="多平台分发" onClose={popDrawer}>
        <p>请先打开或生成一份双语作品。</p>
      </Dialog>
    );
  }

  const currentDoc = doc;

  function eligible(target: (typeof TARGETS)[number]["target"]): boolean {
    return deliveryEligible(previews[target]?.approved === true, sessions[target]);
  }

  function goAccounts() {
    preserved = { key: `${docId}:${revisionKey}`, selected, results };
    pushDrawer("accounts");
  }

  const selectedCount = TARGETS.filter((item) => selected[item.target] && eligible(item.target)).length;
  const approvedCount = TARGETS.filter((item) => previews[item.target]?.approved === true).length;
  const loggedInCount = TARGETS.filter((item) => sessions[item.target]?.state === "authenticated").length;
  const ctaLabel = deliveryCtaLabel(approvedCount, loggedInCount, TARGETS.length);
  const records = TARGETS.map((item) => journal?.targets[item.target]).filter(Boolean);
  const hasUnknown = records.some((record) => record?.unknown || record?.state === "pending");

  async function reloadDelivery() {
    try {
      const next = await fetchDeliveryState(currentDoc.id);
      setPreviews(next.previews);
      setSessions(next.sessions);
      setJournal(next.journal);
    } catch (err) {
      setError(errorText(err));
    }
  }

  async function approveTarget(item: (typeof TARGETS)[number]) {
    if (busy) return;
    const revision = item.edition === "xhs" ? currentDoc.xhs.revision : currentDoc.x.revision;
    const next = await approveEdition(item.edition, revision);
    if (!next) return;
    await reloadDelivery();
  }

  async function queryOnly() {
    try {
      await reloadDelivery();
      showToast("已查询本机交接记录，不自动重发。");
    } catch (err) {
      setError(errorText(err));
    }
  }

  async function dispatch() {
    const targets = TARGETS.filter((item) => selected[item.target] && eligible(item.target)).map(
      (item) => item.target,
    );
    if (targets.length === 0) {
      showToast(`${ctaLabel}。`);
      return;
    }
    const outcome = await deliverBatch(targets, confirmRetry);
    if (outcome) {
      setResults(outcome);
      await reloadDelivery();
    }
  }

  return (
    <Dialog title="多平台分发" onClose={popDrawer}>
      <p className="muted-note">
        本地模拟交接：不连接平台、不公开发布。只在当前版本已审核且平台已登录时允许勾选。
      </p>
      {loading ? <p className="muted-note">正在读取版本、登录与交接状态…</p> : null}
      {error ? <p role="alert" className="md-error">{error}</p> : null}
      {TARGETS.map((item) => {
        const preview = previews[item.target];
        const session = sessions[item.target];
        const record = journal?.targets[item.target];
        const revision = item.edition === "xhs" ? currentDoc.xhs.revision : currentDoc.x.revision;
        const approved = preview?.approved === true;
        const loggedIn = session?.state === "authenticated";
        const canSelect = approved && loggedIn;
        const unknown = Boolean(record?.unknown || record?.state === "pending");
        const readBack = record?.state === "done";
        const loginLabel = sessionPhaseLabel(session?.state ?? "idle");
        const gating = deliveryGateText(approved, session);
        const cover =
          item.edition === "xhs" && currentDoc.xhs.cards[0]
            ? cardDataUrl(renderCardSvg(currentDoc.xhs.cards[0], 0, currentDoc.xhs.cards.length))
            : null;
        return (
          <div className="delivery-choice" key={item.target}>
            <input
              type="checkbox"
              aria-label={`选择 ${item.label}`}
              checked={Boolean(selected[item.target]) && canSelect}
              disabled={busy || loading || !canSelect}
              onChange={(event) =>
                setSelected((previous) => ({ ...previous, [item.target]: event.target.checked }))
              }
            />
            {cover ? (
              <img className="delivery-thumb" src={cover} alt="" />
            ) : (
              <span className="delivery-thumb" aria-hidden="true">
                <FileText size={19} strokeWidth={1.6} />
              </span>
            )}
            <span className="grow">
              <span className="delivery-line">
                <b>{item.label}</b>
                <span className={approved ? "badge ok" : "badge"}>{approved ? "已审核" : "待审核"}</span>
                <span className={loggedIn ? "badge ok" : "badge"}>{loggedIn ? "已登录" : "未登录"}</span>
                <span className="badge">v{revision}</span>
                {unknown ? <span className="badge">结果未知</span> : null}
                {readBack ? <span className="badge ok">已回读</span> : null}
              </span>
              <small>
                账号：{preview?.account ?? "本机模拟账号"} · 登录：
                {loginLabel}
              </small>
              <small>{gating}</small>
              <small>
                交接：{handoffStateLabel(record?.state)} · {record?.message ?? "尚无本地交接记录"}
              </small>
              {record?.unknown ? (
                <small>上次结果未知：默认仅查询已有回执，不自动重发；请先在平台核对。</small>
              ) : null}
            </span>
            <span className="delivery-actions">
              {!approved ? (
                <button
                  type="button"
                  className="soft"
                  disabled={busy || loading}
                  onClick={() => void approveTarget(item)}
                >
                  审核
                </button>
              ) : null}
              {!loggedIn ? (
                <button type="button" className="soft" onClick={goAccounts}>
                  去登录
                </button>
              ) : null}
              {unknown ? (
                <button
                  type="button"
                  className="soft"
                  disabled={busy || loading}
                  onClick={() => void queryOnly()}
                >
                  仅查询
                </button>
              ) : null}
            </span>
          </div>
        );
      })}
      {hasUnknown ? (
        <div className="delivery-guidance">
          结果未知或待核实：系统只查询已有回执，不自动重发。请先到平台核对草稿与回执；确认后才能勾选下方重试。
          <label className="task-check" style={{ marginTop: 8 }}>
            <input
              type="checkbox"
              checked={confirmRetry}
              disabled={busy}
              onChange={(event) => setConfirmRetry(event.target.checked)}
            />
            已核对平台回执，允许对结果未知的目标重试
          </label>
        </div>
      ) : null}
      {results.length > 0 ? (
        <div className="deliveryResults" role="status">
          {results.map((row) => (
            <p key={row.target}>
              <b>{row.target === "xiaohongshu-cn" ? "小红书中文" : "X 英文"}</b>：{row.state} · {row.message}
            </p>
          ))}
        </div>
      ) : null}
      <div className="detail-footer delivery-footer">
        <button type="button" className="soft" onClick={goAccounts}>
          管理平台账号
        </button>
        <button type="button" className="soft" onClick={popDrawer}>
          关闭
        </button>
        <span className="fill" />
        <button
          type="button"
          className="primary delivery-cta"
          disabled={busy || loading || selectedCount === 0}
          onClick={() => void dispatch()}
        >
          {selectedCount > 0 ? `一键分发已选 ${selectedCount} 端` : ctaLabel}
        </button>
      </div>
    </Dialog>
  );
}
