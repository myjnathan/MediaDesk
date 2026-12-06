import type { ReactNode } from "react";
import type { TabId } from "../app-state.ts";
import { TAB_DEFINITIONS } from "../tab-config.ts";

interface PanelProps {
  id: TabId;
  active: boolean;
  children: ReactNode;
}

export function Panel({ id, active, children }: PanelProps) {
  const definition = TAB_DEFINITIONS.find((tab) => tab.id === id);
  if (!definition) return null;
  const Icon = definition.icon;

  return (
    <section
      id={`panel-${id}`}
      role="tabpanel"
      aria-labelledby={`tab-${id}`}
      hidden={!active}
      className="shell-panel liquid-surface"
    >
      <header className="panel-heading">
        <span className="panel-icon">
          <Icon aria-hidden="true" size={18} strokeWidth={1.8} />
        </span>
        <div>
          <h2>{definition.label}</h2>
          <p className="panel-hint">{definition.hint}</p>
        </div>
      </header>
      <div className="panel-body" data-panel={id}>
        {children}
      </div>
    </section>
  );
}
