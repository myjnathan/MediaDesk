import { create } from "zustand";
import type { DraftTargetPlatform } from "../shared/ipc-contract.ts";

export type TabId = "today" | "workshop" | "schedule" | "sources";
export type AccountsSection =
  | "platforms"
  | "ai"
  | "creator"
  | "migration"
  | "tools"
  | "appearance"
  | "style"
  | "mcp"
  | "remote";
export type WorkshopDrawer = "export" | "review" | "cover" | "media" | "import" | null;

interface ShellState {
  activeTab: TabId;
  sidebarCollapsed: boolean;
  settingsOpen: boolean;
  extensionsOpen: boolean;
  accountsSection: AccountsSection;
  workshopDrawer: WorkshopDrawer;
  activePlatform: DraftTargetPlatform;
  setActiveTab(tab: TabId): void;
  toggleSidebar(): void;
  setActivePlatform(platform: DraftTargetPlatform): void;
  setAccountsSection(section: AccountsSection): void;
  openAccountsSection(section: AccountsSection): void;
  openSettings(): void;
  closeSettings(): void;
  openExtensions(): void;
  closeExtensions(): void;
  setWorkshopDrawer(drawer: WorkshopDrawer): void;
  toggleWorkshopDrawer(drawer: Exclude<WorkshopDrawer, null>): void;
}

export const useShellStore = create<ShellState>((set) => ({
  activeTab: "workshop",
  sidebarCollapsed: false,
  settingsOpen: false,
  extensionsOpen: false,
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
  openAccountsSection: (accountsSection) => set({ accountsSection, settingsOpen: true }),
  openSettings: () => set({ settingsOpen: true }),
  closeSettings: () => set({ settingsOpen: false }),
  openExtensions: () => set({ extensionsOpen: true }),
  closeExtensions: () => set({ extensionsOpen: false }),
  setWorkshopDrawer: (workshopDrawer) => set({ workshopDrawer }),
  toggleWorkshopDrawer: (drawer) =>
    set((state) => ({
      workshopDrawer: state.workshopDrawer === drawer ? null : drawer,
    })),
}));
