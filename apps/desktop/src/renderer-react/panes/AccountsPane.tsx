import { useEffect } from "react";
import { useShellStore } from "../app-state.ts";
import { useAccountsStore } from "../stores/accounts-store.ts";
import { useMcpStore } from "../stores/mcp-store.ts";
import { PlatformGrid, SessionGrid } from "../components/accounts/PlatformGrid.tsx";
import { LicenseSection } from "../components/accounts/LicenseSection.tsx";
import { LlmSection } from "../components/accounts/LlmSection.tsx";
import { ApiKeySection } from "../components/accounts/ApiKeySection.tsx";
import { CompanionSection } from "../components/accounts/CompanionSection.tsx";
import { StatusLine } from "../components/StatusLine.tsx";

export function AccountsPane() {
  const syncAll = useAccountsStore((state) => state.syncAll);
  const loadAll = useAccountsStore((state) => state.loadAll);
  const openDrawer = useMcpStore((state) => state.openDrawer);
  const setActiveTab = useShellStore((state) => state.setActiveTab);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  return (
    <div className="pane-stack accounts-pane">
      <div
        className="muse-slot muse-slot--corner"
        data-muse-slot
        data-muse-slot-id="accounts"
        aria-hidden="true"
      />
      <div className="section-head">
        <h3>平台账号</h3>
        <button id="btn-sync-all" type="button" className="btn primary" onClick={() => void syncAll()}>
          同步全部
        </button>
      </div>
      <StatusLine id="status-line" />
      <PlatformGrid />
      <SessionGrid />

      <div className="section-head mcp-source-row">
        <h3>外部 MCP 数据源</h3>
        <button
          id="btn-open-mcp-accounts"
          type="button"
          className="btn"
          onClick={() => {
            setActiveTab("workshop");
            void openDrawer();
          }}
        >
          管理 MCP
        </button>
      </div>

      <CompanionSection />
      <LicenseSection />
      <LlmSection />
      <ApiKeySection />
    </div>
  );
}
