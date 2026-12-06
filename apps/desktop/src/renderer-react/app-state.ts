import { create } from "zustand";

export type TabId = "today" | "workshop" | "schedule" | "accounts";

interface ShellState {
  activeTab: TabId;
  setActiveTab(tab: TabId): void;
}

export const useShellStore = create<ShellState>((set) => ({
  activeTab: "today",
  setActiveTab: (activeTab) => set({ activeTab }),
}));
