import type { TabId } from "../app-state.ts";
import { TAB_DEFINITIONS } from "../tab-config.ts";

interface TabBarProps {
  activeTab: TabId;
  onSelect(tab: TabId): void;
}

export function TabBar({ activeTab, onSelect }: TabBarProps) {

  return (
    <div
      id="workspace-tabs"
      className="shell-tabbar liquid-glass"
      role="tablist"
      aria-label="工作区"
    >
      {TAB_DEFINITIONS.map(({ id, label, icon: Icon }) => (
        <button
          key={id}
          id={`tab-${id}`}
          type="button"
          role="tab"
          className={`liquid-glass-tab${activeTab === id ? " is-active" : ""}`}
          aria-selected={activeTab === id}
          aria-controls={`panel-${id}`}
          onClick={() => onSelect(id)}
        >
          <Icon aria-hidden="true" size={16} strokeWidth={1.8} />
          <span className="tab-label">{label}</span>

        </button>
      ))}
    </div>
  );
}
