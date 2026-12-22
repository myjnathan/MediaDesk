import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { AtSign, FileText, Pencil, Send } from "lucide-react";
import type { BilingualDocument, BilingualEditionName, HandoffJournal, HandoffRecord } from "../../shared/bilingual.ts";
import { call, errorText } from "../ipc.ts";
import {
  approvalStatus,
  cleanWorkNotice,
  formatWorkTime,
  parseWorkKey,
  recordLabel,
  sourceSummary,
  truncatePreview,
} from "../domain/works.ts";
import { loadWorkForDelivery } from "../state/app-actions.ts";
import { useAppStore } from "../state/app-store.ts";
import { cardDataUrl, renderCardSvg } from "./card-svg.ts";
import { Dialog } from "./Dialog.tsx";

function EditionBlock({
  label,
  revision,
  detail,
  approved,
  busy,
  record,
  thumb,
  onApprove,
  focused = false,
  blockRef,
}: {
  label: string;
  revision: number;
  detail: string;
  approved: boolean;
  busy: boolean;
  record?: HandoffRecord;
  thumb: ReactNode;
  onApprove: () => void;
  focused?: boolean;
  blockRef?: RefObject<HTMLDivElement | null>;
}) {
  const status = approvalStatus(approved ? "approved" : "unapproved");
  return (
    <div className="detail-block" data-focused={focused ? "true" : undefined} ref={blockRef}>
      <div className="detail-block-head">
        {thumb}
        <strong>{label}</strong>
        <span className={status.ok ? "badge ok" : "badge"}>{status.label}</span>
        <span className="badge">v{revision}</span>
      </div>
      <small>{detail}</small>
      <small>本地交接：{recordLabel(record)}</small>
      <div className="detail-block-actions">
        {approved ? (
          <span className="muted-note small">已核对该版本，可前往本地分发。</span>
        ) : (
          <button type="button" className="soft" disabled={busy} onClick={onApprove}>
            审核当前版本
          </button>
        )}
      </div>
    </div>
  );
}

export function WorkDetailDrawer() {
  const activeWorkId = useAppStore((state) => state.activeWorkId);
  const activeWorkEdition = useAppStore((state) => state.activeWorkEdition);
  const popDrawer = useAppStore((state) => state.popDrawer);
  const setActiveWorkId = useAppStore((state) => state.setActiveWorkId);
  const setActiveWorkEdition = useAppStore((state) => state.setActiveWorkEdition);
  const openBilingual = useAppStore((state) => state.openBilingual);
  const refreshBilingualList = useAppStore((state) => state.refreshBilingualList);
  const showToast = useAppStore((state) => state.showToast);
  const account = useAppStore((state) => state.account);
  const accountKey = account?.currentId ?? "default";

  const parsed = parseWorkKey(activeWorkId);
  const [doc, setDoc] = useState<BilingualDocument | null>(null);
  const [journal, setJournal] = useState<HandoffJournal | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const focusRef = useRef<HTMLDivElement | null>(null);

  const id = parsed?.id ?? "";

  useEffect(() => {
    let live = true;
    setDoc(null);
    setJournal(null);
    setError("");
    setLoading(true);
    if (!id) {
      setLoading(false);
      return () => {
        live = false;
      };
    }
    void (async () => {
      try {
        const [loaded, status] = await Promise.all([
          call<BilingualDocument>("studio:works", { op: "bilingual-load", id }),
          call<{ journal: HandoffJournal }>("studio:works", {
            op: "bilingual-deliver",
            id,
            action: "status",
          }),
        ]);
        if (!live) return;
        setDoc(loaded);
        setJournal(status.journal);
      } catch (err) {
        if (live) setError(errorText(err));
      } finally {
        if (live) setLoading(false);
      }
    })();
    return () => {
      live = false;
    };
  }, [id, accountKey]);

  async function approve(edition: BilingualEditionName) {
    if (!doc || busy) return;
    const revision = edition === "xhs" ? doc.xhs.revision : doc.x.revision;
    setBusy(true);
    setError("");
    try {
      const next = await call<BilingualDocument>("studio:works", {
        op: "bilingual-approve",
        id: doc.id,
        edition,
        revision,
      });
      setDoc(next);
      await refreshBilingualList();
      showToast(edition === "xhs" ? "已核对小红书当前版本。" : "已核对 X 英文当前版本。");
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    if (activeWorkEdition && doc) focusRef.current?.scrollIntoView({ block: "nearest" });
  }, [activeWorkEdition, doc]);

  const close = () => {
    popDrawer();
    setActiveWorkId(null);
    setActiveWorkEdition(null);
  };
  const notice = doc ? cleanWorkNotice(doc.notice, doc.sources.length > 0) : "";

  return (
    <Dialog title="作品详情" side onClose={close} onEscape={close}>
      {loading ? <p>正在读取作品…</p> : null}
      {error ? <p role="alert" className="md-error">{error}</p> : null}

      {!loading && doc ? (
        <>
          <h3>{doc.xhs.title || doc.goal || "双语作品"}</h3>
          <p className="detail-meta">
            目标：{doc.goal || "未填写"} · 更新 {formatWorkTime(doc.updatedAt)}
            <br />
            小红书 v{doc.xhs.revision} · X v{doc.x.revision} · 引用来源 {doc.sources.length} 条
          </p>
          <EditionBlock
            label="小红书中文版"
            revision={doc.xhs.revision}
            detail={`${doc.xhs.cards.length} 张图卡 · ${doc.xhs.title}`}
            approved={doc.xhs.approval === "approved"}
            busy={busy}
            record={journal?.targets["xiaohongshu-cn"]}
            thumb={
              doc.xhs.cards[0] ? (
                <img
                  className="detail-thumb"
                  src={cardDataUrl(renderCardSvg(doc.xhs.cards[0], 0, doc.xhs.cards.length))}
                  alt=""
                />
              ) : (
                <span className="detail-thumb" aria-hidden="true">
                  <FileText size={18} strokeWidth={1.6} />
                </span>
              )
            }
            onApprove={() => void approve("xhs")}
            focused={activeWorkEdition === "xhs"}
            blockRef={activeWorkEdition === "xhs" ? focusRef : undefined}
          />
          <EditionBlock
            label="X 英文版"
            revision={doc.x.revision}
            detail={`${doc.x.posts.length === 1 ? "单帖" : `${doc.x.posts.length} 段串帖`} · ${truncatePreview(doc.x.text, 70)}`}
            approved={doc.x.approval === "approved"}
            busy={busy}
            record={journal?.targets["x-en"]}
            thumb={
              <span className="detail-thumb" aria-hidden="true">
                <AtSign size={18} strokeWidth={1.6} />
              </span>
            }
            onApprove={() => void approve("x")}
            focused={activeWorkEdition === "x"}
            blockRef={activeWorkEdition === "x" ? focusRef : undefined}
          />
          <h3>引用与追溯</h3>
          {doc.sources.length > 0 ? (
            <div className="detail-block">
              {doc.sources.slice(0, 5).map((source, index) => {
                const info = sourceSummary(source);
                return (
                  <small key={index} className="source-line" title={info.url}>
                    <b>{info.title}</b>
                    {info.domain ? ` · ${info.domain}` : ""}
                  </small>
                );
              })}
              {doc.sources.length > 5 ? <small>另有 {doc.sources.length - 5} 条来源</small> : null}
            </div>
          ) : (
            <p className="muted-note">暂无外部引用来源。</p>
          )}
          {notice ? <p className="muted-note small">{notice}</p> : null}
          <div className="detail-footer">
            <button type="button" className="soft" onClick={close}>
              关闭
            </button>
            <span className="fill" />
            <button
              type="button"
              className="soft"
              disabled={busy}
              onClick={() => void loadWorkForDelivery(doc.id)}
            >
              <Send size={14} aria-hidden="true" />
              多平台分发
            </button>
            <button
              type="button"
              className="primary"
              disabled={busy}
              onClick={() => void openBilingual(doc.id, activeWorkEdition ?? undefined)}
            >
              <Pencil size={14} aria-hidden="true" />
              进入创作编辑
            </button>
          </div>
        </>
      ) : null}

      {!loading && !doc ? <p className="muted-note">请选择一个作品查看详情。</p> : null}
    </Dialog>
  );
}
