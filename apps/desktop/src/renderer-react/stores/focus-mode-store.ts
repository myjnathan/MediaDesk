import { create } from "zustand";
import type { FocusMode } from "../domain/focus-mode.ts";

type FocusKind = "sentence" | "paragraph";

interface FocusModeState {
  mode: FocusMode;
  lastKind: FocusKind;
  caret: number;
  composing: boolean;
  toggle(): void;
  setMode(mode: FocusMode): void;
  setCaret(caret: number): void;
  setComposing(composing: boolean): void;
}

const DEFAULT_KIND: FocusKind = "paragraph";

export const useFocusModeStore = create<FocusModeState>((set, get) => ({
  mode: "off",
  lastKind: DEFAULT_KIND,
  caret: 0,
  composing: false,

  toggle() {
    const { mode, lastKind } = get();
    if (mode === "off") set({ mode: lastKind });
    else set({ mode: "off", composing: false });
  },

  setMode(mode) {
    set({ mode, lastKind: mode === "off" ? get().lastKind : mode });
  },

  setCaret(caret) {
    set({ caret: Number.isFinite(caret) ? Math.max(0, Math.floor(caret)) : 0 });
  },

  setComposing(composing) {
    set({ composing });
  },
}));
