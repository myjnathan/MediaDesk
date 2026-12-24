import { useEffect, useRef, useState } from "react";
import type { CSSProperties, PointerEvent as ReactPointerEvent } from "react";
import { BookOpen, Globe, Library, ListChecks, PenLine, Settings as SettingsIcon } from "lucide-react";
import { useAppStore } from "../state/app-store.ts";
import { ConversationPane } from "./ConversationPane.tsx";
import { CreationWorkspace } from "./CreationWorkspace.tsx";
import { DshWorkbenchLiveSurface } from "./DshWorkbenchLiveSurface.tsx";
import { HistoryDrawer } from "./HistoryDrawer.tsx";
import { SourcesWorkspace } from "./SourcesWorkspace.tsx";
import { WorksWorkspace } from "./WorksWorkspace.tsx";
import { WorkDetailDrawer } from "./WorkDetailDrawer.tsx";
import { TasksWorkspace } from "./TasksWorkspace.tsx";
import { SettingsDrawer } from "./drawers/SettingsDrawer.tsx";
import { ApiConfigDrawer } from "./drawers/ApiConfigDrawer.tsx";
import { AccountsDrawer } from "./drawers/AccountsDrawer.tsx";
import { ToolsDrawer } from "./drawers/ToolsDrawer.tsx";
import { BackgroundDrawer } from "./drawers/BackgroundDrawer.tsx";
import { AppearanceDrawer } from "./drawers/AppearanceDrawer.tsx";
import { DeliveryModal } from "./drawers/DeliveryModal.tsx";
import { AvatarDrawer } from "./drawers/AvatarDrawer.tsx";
import { FinderModal } from "./drawers/FinderModal.tsx";
import { WebSidebarDrawer } from "./drawers/WebSidebarDrawer.tsx";
import { StructuredCandidateReview } from "./StructuredCandidateReview.tsx";

const AREAS = [
  { id: "home", label: "创作", Icon: PenLine },
  { id: "sources", label: "资料", Icon: BookOpen },
  { id: "works", label: "作品", Icon: Library },
  { id: "tasks", label: "任务", Icon: ListChecks },
] as const;

const MODES = [
  { id: "A", label: "创作" },
  { id: "B", label: "专注编辑" },
  { id: "C", label: "发布前预览" },
] as const;

export function AppShell() {
  const area = useAppStore((state) => state.area);
  const mode = useAppStore((state) => state.mode);
  const doc = useAppStore((state) => state.doc);
  const busy = useAppStore((state) => state.busy);
  const account = useAppStore((state) => state.account);
  const drawer = useAppStore((state) => state.drawer);
  const toast = useAppStore((state) => state.toast);
  const conversationWidth = useAppStore((state) => state.conversationWidth);
  const fullscreen = useAppStore((state) => state.fullscreen);
  const setArea = useAppStore((state) => state.setArea);
  const setMode = useAppStore((state) => state.setMode);
  const setDrawer = useAppStore((state) => state.setDrawer);
  const setConversationWidth = useAppStore((state) => state.setConversationWidth);
  const dragging = useRef(false);
  const [workbenchEnabled] = useState(() => { try { return location.protocol === "file:" && localStorage.getItem("mediadesk.workbench.enable") === "1"; } catch { return false; } });
  const [dialogOpen, setDialogOpen] = useState(false);

  useEffect(() => {
    void useAppStore.getState().bootstrap();
  }, []);

  useEffect(() => {
    if (!workbenchEnabled) return;
    const update = () => setDialogOpen(Boolean(document.querySelector('[role="dialog"]')));
    update();
    const observer = new MutationObserver(update);
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["role", "aria-hidden"] });
    return () => observer.disconnect();
  }, [workbenchEnabled]);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.defaultPrevented) return;
      const target = event.target as HTMLElement | null;
      const editable = target ? /INPUT|TEXTAREA|SELECT/.test(target.tagName) || target.isContentEditable : false;
      const mod = event.metaKey || event.ctrlKey;
      if (mod && event.key.toLowerCase() === "k") {
        event.preventDefault();
        useAppStore.getState().pushDrawer("finder");
        return;
      }
      if (mod && event.key === ",") {
        event.preventDefault();
        useAppStore.getState().setDrawer("settings");
        return;
      }
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const state = useAppStore.getState();
      if (event.key === "Escape") {
        if (state.drawer) {
          event.preventDefault();
          state.popDrawer();
          return;
        }
        if (state.fullscreen) {
          event.preventDefault();
          state.setFullscreen(false);
          return;
        }
        if (!editable && state.area !== "home") {
          event.preventDefault();
          state.setArea("home");
        }
        return;
      }
      if (state.drawer || document.querySelector('[role="dialog"]') || editable || state.area !== "home" || !state.doc) {
        return;
      }
      if (event.key === "1") state.setMode("A");
      else if (event.key === "2") state.setMode("B");
      else if (event.key === "3") state.setMode("C");
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const pending = busy || Boolean(doc && (doc.xhs.approval !== "approved" || doc.x.approval !== "approved"));
  const avatarChar = (account?.currentName || "我").slice(0, 1);

  function onPointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    dragging.current = true;
    event.currentTarget.setPointerCapture(event.pointerId);
  }
  function onPointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    if (!dragging.current) return;
    setConversationWidth((event.clientX / window.innerWidth) * 100);
  }
  function onPointerUp(event: ReactPointerEvent<HTMLDivElement>) {
    dragging.current = false;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  }

  function renderDrawer() {
    switch (drawer) {
      case "settings":
        return <SettingsDrawer />;
      case "api":
        return <ApiConfigDrawer />;
      case "accounts":
        return <AccountsDrawer />;
      case "tools":
        return <ToolsDrawer />;
      case "background":
        return <BackgroundDrawer />;
      case "appearance":
        return <AppearanceDrawer />;
      case "workDetail":
        return <WorkDetailDrawer />;
      case "avatar":
        return <AvatarDrawer />;
      case "delivery":
        return <DeliveryModal />;
      case "finder":
        return <FinderModal />;
      case "web":
        return <WebSidebarDrawer />;
      case "history":
        return <HistoryDrawer />;
      default:
        return null;
    }
  }

  return (
    <div className={`md-shell${fullscreen ? " fullscreen" : ""}${workbenchEnabled ? " workbench-mode" : ""}`} data-mode={mode}>
      <header className="md-header">
        <div className="md-brand">
          <svg viewBox="0 0 32 32" width="29" height="29" fill="currentColor" aria-hidden="true">
            <path d="M2 9Q2 7 4 6L13 2V24L2 29ZM16 2 23 6V28L16 24ZM26 6 31 4V26L26 29Z" />
          </svg>
          <span>MediaDesk</span>
        </div>
        <nav className="md-nav" aria-label="主导航">
          {AREAS.map(({ id, label, Icon }) => (
            <button
              type="button"
              key={id}
              className={area === id ? "on" : ""}
              aria-current={area === id ? "page" : undefined}
              onClick={() => setArea(id)}
            >
              <Icon size={16} strokeWidth={1.8} aria-hidden="true" />
              {label}
            </button>
          ))}
        </nav>
        <i className="md-line" aria-hidden="true" />
        <button
          type="button"
          className="md-icon-btn"
          title="设置 (⌘,)"
          aria-label="设置"
          onClick={() => setDrawer("settings")}
        >
          <SettingsIcon size={18} strokeWidth={1.8} aria-hidden="true" />
        </button>
        <button
          type="button"
          className={pending ? "md-avatar dot" : "md-avatar"}
          title="个人信息、它了解的我与待我处理"
          aria-label="个人信息、它了解的我与待我处理"
          onClick={() => setDrawer("avatar")}
        >
          {avatarChar}
        </button>
      </header>
      <main className="md-main" style={{ "--p": `${conversationWidth}%` } as CSSProperties}>
        {workbenchEnabled ? null : <>
          <aside className="md-aside"><ConversationPane /></aside>
          <div
            className="md-splitter"
            role="separator"
            aria-label="调整对话区宽度"
            aria-orientation="vertical"
            tabIndex={0}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
            onDoubleClick={() => setConversationWidth(32)}
          />
        </>}
        <section className="md-section">
          {area === "home" ? (workbenchEnabled ? <DshWorkbenchLiveSurface covered={Boolean(drawer) || dialogOpen} /> : <CreationWorkspace />) : null}
          {area === "sources" ? <SourcesWorkspace /> : null}
          {area === "works" ? <WorksWorkspace /> : null}
          {area === "tasks" ? <TasksWorkspace /> : null}
        </section>
      </main>
      <footer className="md-footer">
        <div className="md-foot-left">
          <small>MediaDesk · 本地优先</small>
          <StructuredCandidateReview />
          <button
            type="button"
            className="md-foot-link"
            title="网页"
            aria-label="网页"
            onClick={() => setDrawer("web")}
          >
            <Globe size={14} strokeWidth={1.7} aria-hidden="true" />
          </button>
        </div>
        {area !== "home" || doc ? (
          <div className="md-modes" role="group" aria-label="视图模式">
            {area === "home" ? (
              MODES.map((item) => (
                <button
                  type="button"
                  key={item.id}
                  className={mode === item.id ? "on" : ""}
                  aria-pressed={mode === item.id}
                  onClick={() => setMode(item.id)}
                >
                  {item.label}
                </button>
              ))
            ) : (
              <button type="button" onClick={() => setArea("home")}>
                Esc 返回创作
              </button>
            )}
          </div>
        ) : null}
        <div className="md-foot-right">
          <button
            type="button"
            className="md-foot-link"
            title="后台与生命周期"
            onClick={() => setDrawer("background")}
          >
            后台运行
          </button>
        </div>
      </footer>
      {renderDrawer()}
      {toast ? <div className="md-toast" role="status">{toast}</div> : null}
    </div>
  );
}
