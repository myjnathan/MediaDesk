import type { ReactNode } from "react";
import { useWorkspaceStore } from "../stores/workspace-store.ts";
import { INTERRUPTED_TEXT } from "../domain/labels.ts";

export function TitleBar({ children }: { children?: ReactNode }) {
  const connectionInterrupted = useWorkspaceStore((state) => state.connectionInterrupted);

  return (
    <header className="shell-titlebar" data-liquid-glass="true">
      <div className="shell-brand">
        <span className="shell-brand-mark" aria-hidden="true" />
        <div>
          <h1>MediaDesk</h1>
          <p>本地优先的创作者工作台</p>
        </div>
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
        <span className="shell-badge">桌面端</span>
      </div>
    </header>
  );
}
