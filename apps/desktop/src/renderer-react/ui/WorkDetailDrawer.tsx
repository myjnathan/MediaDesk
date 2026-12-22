import { useEffect, useState, type ReactNode } from "react";
import { AtSign, FileText, FolderOpen, Pencil, RefreshCw, Send } from "lucide-react";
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
import { useAppStore, type LegacyWork } from "../state/app-store.ts";
import { cardDataUrl, renderCardSvg } from "./card-svg.ts";
import { Dialog } from "./Dialog.tsx";

interface LegacyCopy {
  text: string;
  notice: string;
}

function EditionBlock({
  label,
  revision,
  detail,
  approved,
  busy,
  record,
  thumb,
  onApprove,
}: {
  label: string;
  revision: number;
  detail: string;
  approved: boolean;
  busy: boolean;
  record?: HandoffRecord;
  thumb: ReactNode;
  onApprove: () => void;
}) {
  const status = approvalStatus(approved ? "approved" : "unapproved");
  return (
    <div className="detail-block">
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
  const setDrawer = useAppStore((state) => state.setDrawer);
  const openBilingual = useAppStore((state) => state.openBilingual);
  const refreshBilingualList = useAppStore((state) => state.refreshBilingualList);
  const showToast = useAppStore((state) => state.showToast);
  const account = useAppStore((state) => state.account);
  const accountKey = account?.currentId ?? "default";

  const parsed = parseWorkKey(activeWorkId);
  const [doc, setDoc] = useState<BilingualDocument | null>(null);
  const [journal, setJournal] = useState<HandoffJournal | null>(null);
  const [legacy, setLegacy] = useState<LegacyWork | null>(null);
  const [copy, setCopy] = useState<LegacyCopy | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const kind = parsed?.kind ?? null;
  const id = parsed?.id ?? "";

  useEffect(() => {
    let live = true;
    setDoc(null);
    setJournal(null);
    setLegacy(null);
    setCopy(null);
    setError("");
    setLoading(true);
    if (!kind || !id) {
      setLoading(false);
      return () => {
        live = false;
      };
    }
    void (async () => {
      try {
        if (kind === "bilingual") {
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
        } else {
          const list = await call<LegacyWork[]>("studio:works", { op: "list" });
          const found = Array.isArray(list) ? list.find((row) => row.id === id) ?? null : null;
          if (!live) return;
          setLegacy(found);
          if (found) {
            const loaded = await call<LegacyCopy>("studio:works", { op: "read", id, part: "copy" });
            if (!live) return;
            setCopy(loaded);
          }
        }
      } catch (err) {
        if (live) setError(errorText(err));
      } finally {
        if (live) setLoading(false);
      }
    })();
    return () => {
      live = false;
    };
  }, [kind, id, accountKey]);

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

  async function revealLegacy() {
    if (!legacy || busy) return;
    setBusy(true);
    setError("");
    try {
      await call<boolean>("studio:works", { op: "reveal", id: legacy.id });
      showToast("已在本机定位作品文件夹。");
    } catch (err) {
      const message = errorText(err);
      setError(message);
      showToast(message);
    } finally {
      setBusy(false);
    }
  }

  const close = () => setDrawer(null);
  const notice = doc ? cleanWorkNotice(doc.notice, doc.sources.length > 0) : "";

  return (
    <Dialog title="作品详情" side onClose={close}>
      {loading ? <p>正在读取作品…</p> : null}
      {error ? <p role="alert" className="md-error">{error}</p> : null}

      {!loading && kind === "bilingual" && doc ? (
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
            <button type="button" className="primary" disabled={busy} onClick={() => void openBilingual(doc.id)}>
              <Pencil size={14} aria-hidden="true" />
              进入创作编辑
            </button>
          </div>
        </>
      ) : null}

      {!loading && kind === "legacy" ? (
        <>
          {legacy ? (
            <>
              <h3>{legacy.title}</h3>
              <p className="detail-meta">
                {legacy.count} 个文件 · {legacy.video ? "含短片" : legacy.article ? "含文章" : "图文"} · 历史单语作品（只读）
              </p>
              {copy ? (
                <>
                  <div className="detail-text">{copy.text || "（正文为空）"}</div>
                  {copy.notice ? <p className="muted-note small">{copy.notice}</p> : null}
                </>
              ) : (
                <p className="muted-note">正在读取本机正文…</p>
              )}
              <div className="detail-footer">
                <button type="button" className="soft" onClick={close}>
                  关闭
                </button>
                <span className="fill" />
                <button type="button" className="soft" disabled={busy} onClick={() => void revealLegacy()}>
                  <FolderOpen size={14} aria-hidden="true" />
                  查看文件
                </button>
                <button
                  type="button"
                  className="primary"
                  disabled
                  title="历史单语作品为只读，暂不能在双语编辑器中打开。"
                >
                  <Pencil size={14} aria-hidden="true" />
                  进入创作编辑
                </button>
              </div>
              <p className="muted-note small">历史单语作品以只读方式保留；新创作请在左侧新建双语作品。</p>
            </>
          ) : (
            <p className="muted-note">
              <RefreshCw size={14} aria-hidden="true" /> 未找到该本机作品。
            </p>
          )}
        </>
      ) : null}

      {!loading && !kind ? <p className="muted-note">请选择一个作品查看详情。</p> : null}
    </Dialog>
  );
}
