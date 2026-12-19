import type { ReactNode } from "react";
import {
  Maximize2,
  Minimize2,
  PanelLeft,
  PanelRight,
  PictureInPicture2,
  Puzzle,
  RotateCcw,
  Search,
  Square,
} from "lucide-react";
import { useWorkspaceStore } from "../stores/workspace-store.ts";
import { useWorkshopStore } from "../stores/workshop-store.ts";
import { useLayoutStore } from "../stores/layout-store.ts";
import { useShellStore } from "../app-state.ts";
import { useCommandPaletteStore } from "../stores/command-palette-store.ts";
import { INTERRUPTED_TEXT } from "../domain/labels.ts";

interface TitleBarProps {
  children?: ReactNode;
  extensionsOpen?: boolean;
  onToggleExtensions?: () => void;
}

export function TitleBar({ children, extensionsOpen = false, onToggleExtensions }: TitleBarProps) {
  const connectionInterrupted = useWorkspaceStore((state) => state.connectionInterrupted);
  const sidebarCollapsed = useShellStore((state) => state.sidebarCollapsed);
  const toggleSidebar = useShellStore((state) => state.toggleSidebar);
  const sidebarMode = useLayoutStore((state) => state.sidebarMode);
  const sidebarWidth = useLayoutStore((state) => state.sidebarWidth);
  const toggleSidebarWide = useLayoutStore((state) => state.toggleSidebarWide);
  const toggleSidebarSide = useLayoutStore((state) => state.toggleSidebarSide);
  const toggleSidebarFloat = useLayoutStore((state) => state.toggleSidebarFloat);
  const chatBusy = useWorkshopStore((state) => state.chatBusy);
  const resetChat = useWorkshopStore((state) => state.resetChat);
  const stopChat = useWorkshopStore((state) => state.stopChat);

  const isFloating = sidebarMode === "floating";
  const isDockRight = sidebarMode === "dock-right";
  const isWide = sidebarWidth >= 430;

  return (
    <header className="shell-titlebar" data-liquid-glass="true">
      <div className="shell-brand">
        <button
          id="btn-toggle-sidebar"
          type="button"
          className="shell-icon-button"
          aria-label={sidebarCollapsed ? "展开对话栏" : "收起对话栏"}
          aria-pressed={!sidebarCollapsed}
          title="切换对话栏 (⌘\)"
          onClick={toggleSidebar}
        >
          <PanelLeft aria-hidden="true" size={16} strokeWidth={1.7} />
        </button>
        <h1 className="shell-wordmark sr-only">MediaDesk</h1>
      </div>

      <div className="shell-titlebar-center">{children}</div>

      <div className="shell-titlebar-status">
        <div className="titlebar-control-group" role="group" aria-label="对话控制">
          <button
            id="btn-chat-reset"
            type="button"
            className="shell-icon-button"
            title="新会话"
            aria-label="新会话"
            onClick={() => void resetChat()}
          >
            <RotateCcw aria-hidden="true" size={14} strokeWidth={1.75} />
          </button>
          <button
            id="btn-chat-stop"
            type="button"
            className="shell-icon-button"
            title="停止生成"
            aria-label="停止生成"
            onClick={() => void stopChat()}
            disabled={!chatBusy}
          >
            <Square aria-hidden="true" size={12} strokeWidth={1.8} />
          </button>
        </div>

        {!sidebarCollapsed ? (
          <>
            <span className="titlebar-divider" aria-hidden="true" />
            <div className="titlebar-control-group" role="group" aria-label="对话栏布局">
              {!isFloating ? (
                <button
                  id="btn-sidebar-widen"
                  type="button"
                  className="shell-icon-button"
                  title={isWide ? "恢复标准宽度" : "展开更宽对话区"}
                  aria-label={isWide ? "恢复标准宽度" : "展开更宽对话区"}
                  onClick={toggleSidebarWide}
                >
                  {isWide ? (
                    <Minimize2 aria-hidden="true" size={14} strokeWidth={1.75} />
                  ) : (
                    <Maximize2 aria-hidden="true" size={14} strokeWidth={1.75} />
                  )}
                </button>
              ) : null}
              {!isFloating ? (
                <button
                  id="btn-sidebar-side"
                  type="button"
                  className="shell-icon-button"
                  title={isDockRight ? "停靠左侧" : "停靠右侧"}
                  aria-label={isDockRight ? "停靠左侧" : "停靠右侧"}
                  aria-pressed={isDockRight}
                  onClick={toggleSidebarSide}
                >
                  {isDockRight ? (
                    <PanelLeft aria-hidden="true" size={14} strokeWidth={1.75} />
                  ) : (
                    <PanelRight aria-hidden="true" size={14} strokeWidth={1.75} />
                  )}
                </button>
              ) : null}
              <button
                id="btn-sidebar-float"
                type="button"
                className="shell-icon-button"
                title={isFloating ? "停靠到左侧" : "自由浮窗"}
                aria-label={isFloating ? "停靠到左侧" : "切换自由浮窗"}
                aria-pressed={isFloating}
                onClick={toggleSidebarFloat}
              >
                {isFloating ? (
                  <PanelLeft aria-hidden="true" size={14} strokeWidth={1.75} />
                ) : (
                  <PictureInPicture2 aria-hidden="true" size={14} strokeWidth={1.75} />
                )}
              </button>
            </div>
          </>
        ) : null}

        <span className="titlebar-divider" aria-hidden="true" />

        <button
          id="btn-extension-center"
          type="button"
          className="shell-icon-button"
          aria-label="打开扩展中心"
          aria-pressed={extensionsOpen}
          title="扩展中心（技能 · MCP · 联网搜索 · 记忆）"
          onClick={onToggleExtensions}
        >
          <Puzzle aria-hidden="true" size={14} strokeWidth={1.8} />
        </button>

        <button
          id="btn-command-palette"
          type="button"
          className="shell-icon-button command-palette-trigger"
          aria-label="打开命令面板"
          title="快速搜索与操作 (⌘K)"
          onClick={() => useCommandPaletteStore.getState().toggle()}
        >
          <Search aria-hidden="true" size={14} strokeWidth={1.8} />
        </button>

        <span
          id="global-connection-status"
          className="connection-indicator"
          data-tone="error"
          role="status"
          aria-live="polite"
          hidden={!connectionInterrupted}
        >
          {connectionInterrupted ? INTERRUPTED_TEXT : ""}
        </span>
      </div>
    </header>
  );
}
