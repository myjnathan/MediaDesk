import { useState } from "react";
import { Check, Expand, History, Pencil, Save, Send, Shrink } from "lucide-react";
import type { BilingualEditionName } from "../../shared/bilingual.ts";
import { useAppStore, type ViewTab } from "../state/app-store.ts";
import { getErrorRecoveryAction } from "../domain/error-recovery.ts";
import { CardStage } from "./CardStage.tsx";
import { DeliveryStage } from "./DeliveryStage.tsx";
import { TextReadingStage } from "./TextReadingStage.tsx";
import { VideoStage } from "./VideoStage.tsx";
import { WorkspaceModalHost, type WorkspaceModal } from "./WorkspaceModals.tsx";

const TABS: Array<{ id: ViewTab; label: string }> = [
  { id: "xhs", label: "小红书" },
  { id: "x", label: "X 英文" },
  { id: "video", label: "代码短片" },
  { id: "delivery", label: "本地分发" },
];

export function CreationWorkspace() {
  const doc = useAppStore((state) => state.doc);
  const viewTab = useAppStore((state) => state.viewTab);
  const mode = useAppStore((state) => state.mode);
  const cardIndex = useAppStore((state) => state.cardIndex);
  const busy = useAppStore((state) => state.busy);
  const error = useAppStore((state) => state.error);
  const fullscreen = useAppStore((state) => state.fullscreen);
  const bilingualList = useAppStore((state) => state.bilingualList);
  const setViewTab = useAppStore((state) => state.setViewTab);
  const toggleFullscreen = useAppStore((state) => state.toggleFullscreen);
  const setDrawer = useAppStore((state) => state.setDrawer);
  const pushDrawer = useAppStore((state) => state.pushDrawer);
  const openBilingual = useAppStore((state) => state.openBilingual);
  const saveBilingual = useAppStore((state) => state.saveBilingual);
  const [modal, setModal] = useState<WorkspaceModal>(null);

  if (!doc) {
    const recovery = getErrorRecoveryAction(error);
    return (
      <div className="workspace" data-mode={mode}>
        <div className="stage empty-stage">
          <div className="emptyWork">
            <h2>先从一份作品开始</h2>
            <p>在左侧说出目标，Muse 会整理成小红书图文与英文 X 版本。</p>
            {error ? <p role="alert" className="md-error">{error}</p> : null}
            {recovery ? (
              <div className="inline-form" style={{ justifyContent: "center" }}>
                <button type="button" className="soft" onClick={() => pushDrawer(recovery.drawer)}>
                  {recovery.label}
                </button>
              </div>
            ) : null}
            {bilingualList.length > 0 ? (
              <>
                <p>或打开本机保存的双语作品：</p>
                <div className="savedList">
                  {bilingualList.map((item) => (
                    <button type="button" key={item.id} disabled={busy} onClick={() => void openBilingual(item.id)}>
                      <span>
                        <b>{item.xhs.title || item.goal || "双语作品"}</b>
                        <small>
                          {item.goal ? `${item.goal} · ` : ""}
                          小红书 v{item.xhs.revision} · X v{item.x.revision} · {item.xhs.cards} 张
                        </small>
                      </span>
                    </button>
                  ))}
                </div>
              </>
            ) : null}
          </div>
        </div>
      </div>
    );
  }

  const edition: BilingualEditionName = viewTab === "x" ? "x" : "xhs";
  const cardTotal = doc.xhs.cards.length;
  const pageNow = Math.min(cardIndex, Math.max(0, cardTotal - 1)) + 1;
  const info = viewTab === "xhs"
    ? `${pageNow} / ${cardTotal} · v${doc.xhs.revision}${doc.xhs.approval === "approved" ? " · 已核对" : ""}`
    : viewTab === "x"
      ? `${doc.x.posts.length} 帖 · v${doc.x.revision}${doc.x.approval === "approved" ? " · 已核对" : ""}`
      : `小红书 v${doc.xhs.revision} · X v${doc.x.revision}`;

  const editLabel = viewTab === "xhs" ? "编辑卡片" : "编辑小红书卡片";
  const approveLabel = viewTab === "xhs" ? "审核" : "审核小红书版";
  const historyTitle = viewTab === "x"
    ? "查看 X 英文版本历史"
    : viewTab === "xhs"
      ? "查看小红书版本历史"
      : "历史版本按小红书版本展示与恢复（当前标签页非小红书）";

  function editCurrent() {
    if (viewTab === "x") {
      setModal({ kind: "x" });
      return;
    }
    if (viewTab !== "xhs") setViewTab("xhs");
    setModal({ kind: "card" });
  }

  return (
    <div className="workspace" data-mode={mode}>
      <div className="tabs" role="tablist" aria-label="作品视图">
        {TABS.map((tab) => (
          <button
            type="button"
            key={tab.id}
            role="tab"
            aria-selected={viewTab === tab.id}
            className={viewTab === tab.id ? "tab on" : "tab"}
            onClick={() => setViewTab(tab.id)}
          >
            {tab.label}
          </button>
        ))}
        <span className="fill" />
        <button
          type="button"
          className="md-icon-btn"
          title={fullscreen ? "退出全屏" : "全屏"}
          aria-label={fullscreen ? "退出全屏" : "全屏"}
          onClick={toggleFullscreen}
        >
          {fullscreen ? <Shrink size={18} strokeWidth={1.8} aria-hidden="true" /> : <Expand size={18} strokeWidth={1.8} aria-hidden="true" />}
        </button>
      </div>
      {error ? <div className="md-inline-error" role="alert">{error}</div> : null}
      <div className={`stage stage-${viewTab}`}>
        {viewTab === "xhs" ? (
          <CardStage onEditCard={() => setModal({ kind: "card" })} onEditCopy={() => setModal({ kind: "copy" })} />
        ) : null}
        {viewTab === "x" ? (
          <TextReadingStage
            key={doc.id}
            onEditText={() => setModal({ kind: "x" })}
            onApprove={() => setModal({ kind: "approve", edition: "x" })}
          />
        ) : null}
        {viewTab === "video" ? <VideoStage /> : null}
        {viewTab === "delivery" ? <DeliveryStage /> : null}
      </div>
      <div className="tools">
        <small>{info}</small>
        <button type="button" className="soft" title={historyTitle} onClick={() => setDrawer("history")}>
          <History size={14} aria-hidden="true" />
          历史版本
        </button>
        <span className="fill" />
        {viewTab !== "x" ? (
          <button type="button" className="soft" onClick={editCurrent}>
            <Pencil size={14} aria-hidden="true" />
            {editLabel}
          </button>
        ) : null}
        <button type="button" className="soft" disabled={busy} onClick={() => void saveBilingual()}>
          <Save size={14} aria-hidden="true" />
          保存
        </button>
        {viewTab !== "x" ? (
          <button type="button" className="soft" onClick={() => setModal({ kind: "approve", edition })}>
            <Check size={14} aria-hidden="true" />
            {approveLabel}
          </button>
        ) : null}
        <button type="button" className="primary" onClick={() => setDrawer("delivery")}>
          <Send size={14} aria-hidden="true" />
          分发作品
        </button>
      </div>
      <WorkspaceModalHost modal={modal} onClose={() => setModal(null)} />
    </div>
  );
}
