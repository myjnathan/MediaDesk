import type { ReactNode } from "react";
import { PanelLeft } from "lucide-react";
import { useWorkspaceStore } from "../stores/workspace-store.ts";
import { useShellStore } from "../app-state.ts";
import { INTERRUPTED_TEXT } from "../domain/labels.ts";

export function TitleBar({ children }: { children?: ReactNode }) {
  const connectionInterrupted = useWorkspaceStore((state) => state.connectionInterrupted);
  const sidebarCollapsed = useShellStore((state) => state.sidebarCollapsed);
  const toggleSidebar = useShellStore((state) => state.toggleSidebar);

  return (
    <header className="shell-titlebar" data-liquid-glass="true">
      <div className="shell-brand">
        <button
          id="btn-toggle-sidebar"
          type="button"
          className="shell-icon-button"
          aria-label={sidebarCollapsed ? "展开陪伴侧栏" : "收起陪伴侧栏"}
          aria-pressed={!sidebarCollapsed}
          title="切换陪伴侧栏 (⌘\\)"
          onClick={toggleSidebar}
        >
          <PanelLeft aria-hidden="true" size={16} strokeWidth={1.7} />
        </button>
        <h1 className="shell-wordmark">MediaDesk</h1>
      </div>
      <div className="shell-titlebar-center">{children}</div>
      <div className="shell-titlebar-status">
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
