import { useShellStore } from "./app-state.ts";
import { useTabShortcuts } from "./use-tab-shortcuts.ts";
import { TAB_DEFINITIONS } from "./tab-config.ts";
import { TabBar } from "./components/TabBar.tsx";
import { Panel } from "./components/Panel.tsx";
import { TitleBar } from "./components/TitleBar.tsx";

export function App() {
  const activeTab = useShellStore((state) => state.activeTab);
  const setActiveTab = useShellStore((state) => state.setActiveTab);
  useTabShortcuts(setActiveTab);

  return (
    <div className="app-shell react-shell">
      <TitleBar />
      <main id="workspace" className="shell-workspace">
        <TabBar activeTab={activeTab} onSelect={setActiveTab} />
        <div className="shell-panels">
          {TAB_DEFINITIONS.map((tab) => (
            <Panel key={tab.id} id={tab.id} active={activeTab === tab.id} />
          ))}
        </div>
      </main>
    </div>
  );
}
