import { create } from "zustand";
import type { TitleScoreReport } from "../../shared/ipc-studio-types.ts";
import { call, errorText } from "../ipc.ts";
import { useWorkspaceStore } from "./workspace-store.ts";

interface TitleScoreState {
  open: boolean;
  report: TitleScoreReport | null;
  loading: boolean;
  toggle(): void;
  clear(): void;
  analyze(title: string): Promise<void>;
}

let requestSeq = 0;

function setStatus(text: string, tone = ""): void {
  useWorkspaceStore.getState().setStatus("title-score-status", text, tone);
}

export const useTitleScoreStore = create<TitleScoreState>((set, get) => ({
  open: false,
  report: null,
  loading: false,

  toggle() {
    const next = !get().open;
    set({ open: next });
    setStatus(next ? "标题评分已开启，随标题实时更新。" : "", next ? "ok" : "");
  },

  clear() {
    set({ report: null });
  },

  async analyze(title) {
    if (title.trim().length === 0) {
      set({ report: null });
      return;
    }
    const seq = ++requestSeq;
    set({ loading: true });
    try {
      const report = await call<TitleScoreReport>("studio:title-score", { title });
      if (seq !== requestSeq) return;
      set({ report, loading: false });
    } catch (error) {
      if (seq !== requestSeq) return;
      set({ loading: false });
      setStatus(errorText(error), "error");
    }
  },
}));
