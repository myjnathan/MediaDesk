import { create } from "zustand";

export type TabId = "today" | "workshop" | "schedule" | "accounts";

interface ShellState {
  activeTab: TabId;
  sidebarCollapsed: boolean;
  setActiveTab(tab: TabId): void;
  toggleSidebar(): void;
}

export const useShellStore = create<ShellState>((set) => ({
  activeTab: "today",
  sidebarCollapsed: false,
  setActiveTab: (activeTab) => set({ activeTab }),
  toggleSidebar: () => set((state) => ({ sidebarCollapsed: !state.sidebarCollapsed })),
}));
