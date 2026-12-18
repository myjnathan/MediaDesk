// Persistent Apple macOS-style layout geometry for MediaDesk:
// resizable left Companion+Chat sidebar, pet-vs-chat split height,
// Workshop right inspector width, and draggable/resizable floating HUD mode.

import { create } from "zustand";

export type SidebarMode = "dock-left" | "dock-right" | "floating";

export interface FloatingRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface PersistedLayout {
  sidebarWidth: number;
  petHeight: number;
  petCollapsed: boolean;
  inspectorWidth: number;
  sidebarMode: SidebarMode;
  floatRect: FloatingRect;
}

export const LAYOUT_STORAGE_KEY = "mediadesk.layout.v1";
export const LAYOUT_CHANGE_EVENT = "mediadesk:layout-change";

const DEFAULT_SIDEBAR_WIDTH = 320;
const MIN_SIDEBAR_WIDTH = 260;
const MAX_SIDEBAR_WIDTH = 680;
const WIDE_SIDEBAR_WIDTH = 480;

const DEFAULT_PET_HEIGHT = 194;
const MIN_PET_HEIGHT = 104;
const MAX_PET_HEIGHT = 248;

const DEFAULT_INSPECTOR_WIDTH = 326;
const MIN_INSPECTOR_WIDTH = 272;
const MAX_INSPECTOR_WIDTH = 560;

const MIN_FLOAT_WIDTH = 300;
const MAX_FLOAT_WIDTH = 720;
const MIN_FLOAT_HEIGHT = 420;

const DEFAULT_FLOAT_RECT: FloatingRect = {
  x: 24,
  y: 66,
  width: 440,
  height: 660,
};

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.round(Math.min(max, Math.max(min, value)));
}

function maxSidebarWidthForViewport(): number {
  if (typeof window === "undefined") return MAX_SIDEBAR_WIDTH;
  return Math.min(MAX_SIDEBAR_WIDTH, Math.max(360, window.innerWidth - 460));
}

export function clampSidebarWidth(width: number): number {
  return clamp(width, MIN_SIDEBAR_WIDTH, maxSidebarWidthForViewport());
}

export function clampPetHeight(height: number): number {
  return clamp(height, MIN_PET_HEIGHT, MAX_PET_HEIGHT);
}

export function clampInspectorWidth(width: number): number {
  const maxForViewport =
    typeof window === "undefined"
      ? MAX_INSPECTOR_WIDTH
      : Math.min(MAX_INSPECTOR_WIDTH, Math.max(320, window.innerWidth - 520));
  return clamp(width, MIN_INSPECTOR_WIDTH, maxForViewport);
}

export function clampFloatRect(rect: FloatingRect): FloatingRect {
  const vw = typeof window === "undefined" ? 1280 : window.innerWidth;
  const vh = typeof window === "undefined" ? 840 : window.innerHeight;
  const width = clamp(rect.width, MIN_FLOAT_WIDTH, Math.min(MAX_FLOAT_WIDTH, Math.max(MIN_FLOAT_WIDTH, vw - 32)));
  const height = clamp(rect.height, MIN_FLOAT_HEIGHT, Math.max(MIN_FLOAT_HEIGHT, vh - 80));
  const x = clamp(rect.x, 12, Math.max(12, vw - width - 12));
  const y = clamp(rect.y, 56, Math.max(56, vh - height - 12));
  return { x, y, width, height };
}

function readStoredLayout(): PersistedLayout {
  const fallback: PersistedLayout = {
    sidebarWidth: DEFAULT_SIDEBAR_WIDTH,
    petHeight: DEFAULT_PET_HEIGHT,
    petCollapsed: false,
    inspectorWidth: DEFAULT_INSPECTOR_WIDTH,
    sidebarMode: "dock-left",
    floatRect: { ...DEFAULT_FLOAT_RECT },
  };
  if (typeof window === "undefined" || !window.localStorage) return fallback;
  try {
    const raw = window.localStorage.getItem(LAYOUT_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<PersistedLayout>;
    const sidebarWidth =
      typeof parsed.sidebarWidth === "number"
        ? clampSidebarWidth(parsed.sidebarWidth)
        : fallback.sidebarWidth;
    const petHeight =
      typeof parsed.petHeight === "number"
        ? clampPetHeight(parsed.petHeight)
        : fallback.petHeight;
    const petCollapsed = parsed.petCollapsed === true;
    const inspectorWidth =
      typeof parsed.inspectorWidth === "number"
        ? clampInspectorWidth(parsed.inspectorWidth)
        : fallback.inspectorWidth;
    // Restore left/right dock safely; migrate any legacy "docked" and default a
    // stored "floating" back to "dock-left" so a cold start never blocks the
    // workspace; floatRect is still preserved for the next toggle.
    const sidebarMode: SidebarMode =
      parsed.sidebarMode === "dock-right" ? "dock-right" : "dock-left";
    const floatRect =
      parsed.floatRect && typeof parsed.floatRect === "object"
        ? clampFloatRect({
            x: Number(parsed.floatRect.x ?? DEFAULT_FLOAT_RECT.x),
            y: Number(parsed.floatRect.y ?? DEFAULT_FLOAT_RECT.y),
            width: Number(parsed.floatRect.width ?? DEFAULT_FLOAT_RECT.width),
            height: Number(parsed.floatRect.height ?? DEFAULT_FLOAT_RECT.height),
          })
        : clampFloatRect(DEFAULT_FLOAT_RECT);
    return { sidebarWidth, petHeight, petCollapsed, inspectorWidth, sidebarMode, floatRect };
  } catch {
    return fallback;
  }
}

function persistLayout(next: PersistedLayout): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage?.setItem(LAYOUT_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore private-mode storage quota errors.
  }
  window.dispatchEvent(new Event(LAYOUT_CHANGE_EVENT));
}

interface LayoutState extends PersistedLayout {
  setSidebarWidth(width: number): void;
  resetSidebarWidth(): void;
  toggleSidebarWide(): void;
  setPetHeight(height: number): void;
  resetPetHeight(): void;
  togglePetCollapsed(): void;
  setInspectorWidth(width: number): void;
  resetInspectorWidth(): void;
  toggleSidebarSide(): void;
  toggleSidebarFloat(): void;
  setFloatRect(rect: FloatingRect): void;
  resetLayout(): void;
}

function snapshotOf(state: PersistedLayout): PersistedLayout {
  return {
    sidebarWidth: state.sidebarWidth,
    petHeight: state.petHeight,
    petCollapsed: state.petCollapsed,
    inspectorWidth: state.inspectorWidth,
    sidebarMode: state.sidebarMode,
    floatRect: state.floatRect,
  };
}

const initial = readStoredLayout();

export const useLayoutStore = create<LayoutState>((set, get) => ({
  ...initial,

  setSidebarWidth(width) {
    const sidebarWidth = clampSidebarWidth(width);
    set({ sidebarWidth });
    persistLayout({ ...snapshotOf(get()), sidebarWidth });
  },

  resetSidebarWidth() {
    get().setSidebarWidth(DEFAULT_SIDEBAR_WIDTH);
  },

  toggleSidebarWide() {
    const current = get().sidebarWidth;
    get().setSidebarWidth(current >= 430 ? DEFAULT_SIDEBAR_WIDTH : WIDE_SIDEBAR_WIDTH);
  },

  setPetHeight(height) {
    const petHeight = clampPetHeight(height);
    set({ petHeight });
    persistLayout({ ...snapshotOf(get()), petHeight });
  },

  resetPetHeight() {
    get().setPetHeight(DEFAULT_PET_HEIGHT);
  },

  togglePetCollapsed() {
    const petCollapsed = !get().petCollapsed;
    set({ petCollapsed });
    persistLayout({ ...snapshotOf(get()), petCollapsed });
  },

  setInspectorWidth(width) {
    const inspectorWidth = clampInspectorWidth(width);
    set({ inspectorWidth });
    persistLayout({ ...snapshotOf(get()), inspectorWidth });
  },

  resetInspectorWidth() {
    get().setInspectorWidth(DEFAULT_INSPECTOR_WIDTH);
  },

  toggleSidebarSide() {
    const sidebarMode: SidebarMode =
      get().sidebarMode === "dock-right" ? "dock-left" : "dock-right";
    set({ sidebarMode });
    persistLayout({ ...snapshotOf(get()), sidebarMode });
  },

  toggleSidebarFloat() {
    if (get().sidebarMode === "floating") {
      const sidebarMode: SidebarMode = "dock-left";
      set({ sidebarMode });
      persistLayout({ ...snapshotOf(get()), sidebarMode });
      return;
    }
    const vw = typeof window === "undefined" ? 1280 : window.innerWidth;
    const base = clampFloatRect(get().floatRect);
    // Spawn toward the right half the first time (or when parked too far left)
    // so dragging the LEFT edge leftward has the full screen width to grow into.
    const floatRect =
      base.x < 80
        ? clampFloatRect({ ...base, x: Math.max(24, vw - base.width - 28) })
        : base;
    set({ sidebarMode: "floating", floatRect });
    persistLayout({ ...snapshotOf(get()), sidebarMode: "floating", floatRect });
  },

  setFloatRect(rect) {
    const floatRect = clampFloatRect(rect);
    set({ floatRect });
    persistLayout({ ...snapshotOf(get()), floatRect });
  },

  resetLayout() {
    const next: PersistedLayout = {
      sidebarWidth: DEFAULT_SIDEBAR_WIDTH,
      petHeight: DEFAULT_PET_HEIGHT,
      petCollapsed: false,
      inspectorWidth: DEFAULT_INSPECTOR_WIDTH,
      sidebarMode: "dock-left",
      floatRect: clampFloatRect(DEFAULT_FLOAT_RECT),
    };
    set(next);
    persistLayout(next);
  },
}));
