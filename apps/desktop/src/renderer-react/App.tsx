import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { TabId } from "./app-state.ts";
import { useShellStore } from "./app-state.ts";
import { useLayoutStore } from "./stores/layout-store.ts";
import { useTabShortcuts } from "./use-tab-shortcuts.ts";
import { TAB_DEFINITIONS } from "./tab-config.ts";
import { TabBar } from "./components/TabBar.tsx";
import { Panel } from "./components/Panel.tsx";
import { TitleBar } from "./components/TitleBar.tsx";
import { CompanionSidebar } from "./components/CompanionSidebar.tsx";
import { CommandPalette } from "./components/CommandPalette.tsx";
import { ExtensionCenter } from "./components/extensions/ExtensionCenter.tsx";
import { TodayPane } from "./panes/TodayPane.tsx";
import { WorkshopPane } from "./panes/WorkshopPane.tsx";
import { SchedulePane } from "./panes/SchedulePane.tsx";
import { AccountsPane } from "./panes/AccountsPane.tsx";
import { useWorkspaceStore } from "./stores/workspace-store.ts";
import { useAccountsStore } from "./stores/accounts-store.ts";
import { useScheduleStore } from "./stores/schedule-store.ts";
import { startMuseBridge } from "./stores/muse-bridge.ts";
import { MuseCompanionStage } from "./muse/MuseCompanionStage.tsx";

function Pane({ id, extensionsOpen }: { id: TabId; extensionsOpen: boolean }) {
  if (id === "today") return <TodayPane />;
  if (id === "workshop") return <WorkshopPane />;
  if (id === "schedule") return <SchedulePane />;
  return <AccountsPane hideMcp={extensionsOpen} />;
}

export function App() {
  const activeTab = useShellStore((state) => state.activeTab);
  const setActiveTab = useShellStore((state) => state.setActiveTab);
  const sidebarCollapsed = useShellStore((state) => state.sidebarCollapsed);
  const toggleSidebar = useShellStore((state) => state.toggleSidebar);
  const sidebarWidth = useLayoutStore((state) => state.sidebarWidth);
  const petHeight = useLayoutStore((state) => state.petHeight);
  const inspectorWidth = useLayoutStore((state) => state.inspectorWidth);
  const sidebarMode = useLayoutStore((state) => state.sidebarMode);
  const floatRect = useLayoutStore((state) => state.floatRect);
  const [extensionsOpen, setExtensionsOpen] = useState(false);
  const shellRef = useRef<HTMLDivElement | null>(null);
  useTabShortcuts(setActiveTab, toggleSidebar);

  useLayoutEffect(() => {
    const el = shellRef.current;
    if (!el) return;
    el.style.setProperty("--sidebar-width", `${sidebarWidth}px`);
    el.style.setProperty("--pet-height", `${petHeight}px`);
    el.style.setProperty("--inspector-width", `${inspectorWidth}px`);
    el.style.setProperty("--float-x", `${floatRect.x}px`);
    el.style.setProperty("--float-y", `${floatRect.y}px`);
    el.style.setProperty("--float-w", `${floatRect.width}px`);
    el.style.setProperty("--float-h", `${floatRect.height}px`);
  }, [sidebarWidth, petHeight, inspectorWidth, floatRect]);

  useEffect(() => {
    const stopMuse = startMuseBridge();
    const workspace = useWorkspaceStore.getState();
    void workspace.loadSnapshot();
    workspace.startPolling();
    void useAccountsStore.getState().loadAll();
    const schedule = useScheduleStore.getState();
    void schedule.loadSchedule();
    schedule.startPolling();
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
    if (activeTab === "accounts") useAccountsStore.getState().startSessionPolling();
    else useAccountsStore.getState().stopSessionPolling();
  }, [activeTab]);

  return (
    <div ref={shellRef} className="app-shell react-shell">
      <div className="liquid-surface ambient-canvas" aria-hidden="true" />
      <main id="workspace" className="shell-workspace">
        <div
          className={`shell-body${sidebarCollapsed ? " is-sidebar-collapsed" : ""}${
            sidebarMode === "dock-right" ? " is-sidebar-right" : ""
          }${sidebarMode === "floating" ? " is-sidebar-floating" : ""}`}
        >
          <CompanionSidebar />
          <div className="shell-main-column">
            <TitleBar
              extensionsOpen={extensionsOpen}
              onToggleExtensions={() => setExtensionsOpen((open) => !open)}
            >
              <TabBar activeTab={activeTab} onSelect={setActiveTab} />
            </TitleBar>
            <div className="shell-panels">
              {TAB_DEFINITIONS.map((tab) => (
                <Panel key={tab.id} id={tab.id} active={activeTab === tab.id}>
                  <Pane id={tab.id} extensionsOpen={extensionsOpen} />
                </Panel>
              ))}
            </div>
          </div>
        </div>
        <MuseCompanionStage />
      </main>
      <CommandPalette />
      <ExtensionCenter open={extensionsOpen} onClose={() => setExtensionsOpen(false)} />
    </div>
  );
}
