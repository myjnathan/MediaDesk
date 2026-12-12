import { useEffect } from "react";
import type { TabId } from "./app-state.ts";
import { TAB_DEFINITIONS } from "./tab-config.ts";

const SHORTCUT_KEYS = ["1", "2", "3", "4"] as const;

export function useTabShortcuts(
  selectTab: (tab: TabId) => void,
  toggleSidebar: () => void,
): void {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey) return;
      if (event.key === "\\") {
        event.preventDefault();
        toggleSidebar();
        return;
      }
      const tab = TAB_DEFINITIONS[SHORTCUT_KEYS.indexOf(event.key as (typeof SHORTCUT_KEYS)[number])];
      if (!tab) return;
      event.preventDefault();
      selectTab(tab.id);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [selectTab, toggleSidebar]);
}
