import { create } from "zustand";
import type { DraftTargetPlatform } from "../shared/ipc-contract.ts";

export type TabId = "today" | "workshop" | "schedule" | "accounts";
export type AccountsSection = "platforms" | "ai" | "creator" | "migration" | "style" | "mcp" | "remote";
export type WorkshopDrawer = "export" | "review" | "cover" | "media" | "import" | null;

interface ShellState {
  activeTab: TabId;
  sidebarCollapsed: boolean;
  accountsSection: AccountsSection;
  workshopDrawer: WorkshopDrawer;
  activePlatform: DraftTargetPlatform;
  setActiveTab(tab: TabId): void;
  toggleSidebar(): void;
  setActivePlatform(platform: DraftTargetPlatform): void;
  setAccountsSection(section: AccountsSection): void;
  openAccountsSection(section: AccountsSection): void;
  setWorkshopDrawer(drawer: WorkshopDrawer): void;
  toggleWorkshopDrawer(drawer: Exclude<WorkshopDrawer, null>): void;
}

export const useShellStore = create<ShellState>((set) => ({
  activeTab: "workshop",
  sidebarCollapsed: false,
  accountsSection: "platforms",
  workshopDrawer: null,
  activePlatform: globalThis.localStorage?.getItem("creator.last-platform") === "xiaohongshu" ? "xiaohongshu" : "wechat-mp",
  setActiveTab: (activeTab) => set({ activeTab }),
  setActivePlatform: (activePlatform) => {
    set({ activePlatform });
    if (activePlatform === "xiaohongshu" || activePlatform === "wechat-mp")
      globalThis.localStorage?.setItem("creator.last-platform", activePlatform);
  },
  toggleSidebar: () => set((state) => ({ sidebarCollapsed: !state.sidebarCollapsed })),
  setAccountsSection: (accountsSection) => set({ accountsSection }),
  openAccountsSection: (accountsSection) => set({ activeTab: "accounts", accountsSection }),
  setWorkshopDrawer: (workshopDrawer) => set({ workshopDrawer }),
  toggleWorkshopDrawer: (drawer) =>
    set((state) => ({
      workshopDrawer: state.workshopDrawer === drawer ? null : drawer,
    })),
}));
