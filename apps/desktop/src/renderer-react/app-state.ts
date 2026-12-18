import { create } from "zustand";

export type TabId = "today" | "workshop" | "schedule" | "accounts";
export type AccountsSection = "platforms" | "ai" | "style" | "mcp" | "remote";
export type WorkshopDrawer = "export" | "review" | "cover" | "media" | "import" | null;

interface ShellState {
  activeTab: TabId;
  sidebarCollapsed: boolean;
  accountsSection: AccountsSection;
  workshopDrawer: WorkshopDrawer;
  setActiveTab(tab: TabId): void;
  toggleSidebar(): void;
  setAccountsSection(section: AccountsSection): void;
  openAccountsSection(section: AccountsSection): void;
  setWorkshopDrawer(drawer: WorkshopDrawer): void;
  toggleWorkshopDrawer(drawer: Exclude<WorkshopDrawer, null>): void;
}

export const useShellStore = create<ShellState>((set) => ({
  activeTab: "today",
  sidebarCollapsed: false,
  accountsSection: "platforms",
  workshopDrawer: "export",
  setActiveTab: (activeTab) => set({ activeTab }),
  toggleSidebar: () => set((state) => ({ sidebarCollapsed: !state.sidebarCollapsed })),
  setAccountsSection: (accountsSection) => set({ accountsSection }),
  openAccountsSection: (accountsSection) => set({ activeTab: "accounts", accountsSection }),
  setWorkshopDrawer: (workshopDrawer) => set({ workshopDrawer }),
  toggleWorkshopDrawer: (drawer) =>
    set((state) => ({
      workshopDrawer: state.workshopDrawer === drawer ? null : drawer,
    })),
}));
