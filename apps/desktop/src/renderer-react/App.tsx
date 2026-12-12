import { useEffect } from "react";
import type { TabId } from "./app-state.ts";
import { useShellStore } from "./app-state.ts";
import { useTabShortcuts } from "./use-tab-shortcuts.ts";
import { TAB_DEFINITIONS } from "./tab-config.ts";
import { TabBar } from "./components/TabBar.tsx";
import { Panel } from "./components/Panel.tsx";
import { TitleBar } from "./components/TitleBar.tsx";
import { CompanionSidebar } from "./components/CompanionSidebar.tsx";
import { TodayPane } from "./panes/TodayPane.tsx";
import { WorkshopPane } from "./panes/WorkshopPane.tsx";
import { SchedulePane } from "./panes/SchedulePane.tsx";
import { AccountsPane } from "./panes/AccountsPane.tsx";
import { useWorkspaceStore } from "./stores/workspace-store.ts";
import { useAccountsStore } from "./stores/accounts-store.ts";
import { useScheduleStore } from "./stores/schedule-store.ts";
import { useReviewStore } from "./stores/review-store.ts";
import { startMuseBridge } from "./stores/muse-bridge.ts";
import { MuseCompanionStage } from "./muse/MuseCompanionStage.tsx";

function Pane({ id }: { id: TabId }) {
  if (id === "today") return <TodayPane />;
  if (id === "workshop") return <WorkshopPane />;
  if (id === "schedule") return <SchedulePane />;
  return <AccountsPane />;
}

export function App() {
  const activeTab = useShellStore((state) => state.activeTab);
  const setActiveTab = useShellStore((state) => state.setActiveTab);
  const sidebarCollapsed = useShellStore((state) => state.sidebarCollapsed);
  const toggleSidebar = useShellStore((state) => state.toggleSidebar);
  useTabShortcuts(setActiveTab, toggleSidebar);

  useEffect(() => {
    const stopMuse = startMuseBridge();
    const workspace = useWorkspaceStore.getState();
    void workspace.loadSnapshot();
    workspace.startPolling();
    void useAccountsStore.getState().loadAll();
    const schedule = useScheduleStore.getState();
    void schedule.loadSchedule();
    schedule.startPolling();
    void useReviewStore.getState().loadDaily();
    const onBeforeUnload = () => {
      useWorkspaceStore.getState().stopPolling();
      useAccountsStore.getState().stopSessionPolling();
      useScheduleStore.getState().stopPolling();
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => {
      stopMuse();
      window.removeEventListener("beforeunload", onBeforeUnload);
      useWorkspaceStore.getState().stopPolling();
      useAccountsStore.getState().stopSessionPolling();
      useScheduleStore.getState().stopPolling();
    };
  }, []);

  useEffect(() => {
    if (activeTab === "schedule") void useScheduleStore.getState().loadSchedule();
    if (activeTab === "today") void useReviewStore.getState().loadDaily();
    if (activeTab === "accounts") useAccountsStore.getState().startSessionPolling();
    else useAccountsStore.getState().stopSessionPolling();
  }, [activeTab]);

  return (
    <div className="app-shell react-shell">
      <div className="liquid-surface ambient-canvas" aria-hidden="true" />
      <TitleBar>
        <TabBar activeTab={activeTab} onSelect={setActiveTab} />
      </TitleBar>
      <main id="workspace" className="shell-workspace">
        <div className={`shell-body${sidebarCollapsed ? " is-sidebar-collapsed" : ""}`}>
          <CompanionSidebar />
          <div className="shell-panels">
            {TAB_DEFINITIONS.map((tab) => (
              <Panel key={tab.id} id={tab.id} active={activeTab === tab.id}>
                <Pane id={tab.id} />
              </Panel>
            ))}
          </div>
        </div>
        <MuseCompanionStage />
      </main>
    </div>
  );
}
