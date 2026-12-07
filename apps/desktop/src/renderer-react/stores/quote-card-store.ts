import { create } from "zustand";
import type {
  QuoteCardAlign,
  QuoteCardRatio,
  StudioQuoteCardRenderResponse,
  StudioQuoteCardSaveResponse,
} from "../../shared/ipc-studio-types.ts";
import {
  QUOTE_CARD_DEFAULT_PADDING,
  QUOTE_CARD_PADDING_BOUNDS,
} from "../../shared/ipc-studio-types.ts";
import type { StudioTheme } from "../../shared/ipc-contract.ts";
import { call, errorText } from "../ipc.ts";
import { useMediaStore } from "./media-store.ts";
import { useWorkspaceStore } from "./workspace-store.ts";

interface QuoteCardState {
  open: boolean;
  text: string;
  ratio: QuoteCardRatio;
  align: QuoteCardAlign;
  theme: StudioTheme;
  padding: number;
  author: string;
  source: string;
  preview: StudioQuoteCardRenderResponse | null;
  loading: boolean;
  saving: boolean;
  openFromSelection(text: string): void;
  close(): void;
  setRatio(value: QuoteCardRatio): void;
  setAlign(value: QuoteCardAlign): void;
  setTheme(value: StudioTheme): void;
  setPadding(value: number): void;
  setAuthor(value: string): void;
  setSource(value: string): void;
  render(): Promise<void>;
  save(): Promise<void>;
}

let requestSeq = 0;

function setStatus(text: string, tone = ""): void {
  useWorkspaceStore.getState().setStatus("quote-card-status", text, tone);
}

function clampPadding(value: number): number {
  if (!Number.isFinite(value)) return QUOTE_CARD_DEFAULT_PADDING;
  return Math.min(
    QUOTE_CARD_PADDING_BOUNDS.max,
    Math.max(QUOTE_CARD_PADDING_BOUNDS.min, Math.round(value)),
  );
}

function optionsOf(state: QuoteCardState): Record<string, unknown> {
  return {
    text: state.text,
    ratio: state.ratio,
    theme: state.theme,
    align: state.align,
    padding: state.padding,
    author: state.author,
    source: state.source,
  };
}

export const useQuoteCardStore = create<QuoteCardState>((set, get) => ({
  open: false,
  text: "",
  ratio: "square",
  align: "left",
  theme: "apple",
  padding: QUOTE_CARD_DEFAULT_PADDING,
  author: "",
  source: "",
  preview: null,
  loading: false,
  saving: false,

  openFromSelection(text) {
    const trimmed = text.trim();
    if (trimmed.length === 0) {
      setStatus("请先在草稿中选择一句金句。", "error");
      return;
    }
    set({ open: true, text: trimmed, preview: null });
    void get().render();
  },

  close() {
    set({ open: false, preview: null });
  },

  setRatio(value) {
    set({ ratio: value });
    void get().render();
  },

  setAlign(value) {
    set({ align: value });
    void get().render();
  },

  setTheme(value) {
    set({ theme: value });
    void get().render();
  },

  setPadding(value) {
    set({ padding: clampPadding(value) });
    void get().render();
  },

  setAuthor(value) {
    set({ author: value });
    void get().render();
  },

  setSource(value) {
    set({ source: value });
    void get().render();
  },

  async render() {
    const state = get();
    if (state.text.trim().length === 0) {
      setStatus("请先在草稿中选择一句金句。", "error");
      return;
    }
    const seq = ++requestSeq;
    set({ loading: true });
    try {
      const preview = await call<StudioQuoteCardRenderResponse>(
        "studio:quote-card-render",
        optionsOf(state),
      );
      if (seq !== requestSeq) return;
      set({ preview, loading: false });
      setStatus(
        preview.truncated ? "文字过长，已自动省略。" : "已生成金句卡片预览。",
        preview.truncated ? "warn" : "ok",
      );
    } catch (error) {
      if (seq !== requestSeq) return;
      set({ loading: false });
      setStatus(errorText(error), "error");
    }
  },

  async save() {
    const state = get();
    if (state.text.trim().length === 0) {
      setStatus("请先在草稿中选择一句金句。", "error");
      return;
    }
    set({ saving: true });
    try {
      const data = await call<StudioQuoteCardSaveResponse>(
        "studio:quote-card-save",
        optionsOf(state),
      );
      set({ saving: false });
      setStatus(data.deduped ? "已保存到素材库（相同图片已去重）。" : "已保存到素材库。", "ok");
      useMediaStore.getState().openDrawer();
    } catch (error) {
      set({ saving: false });
      setStatus(errorText(error), "error");
    }
  },
}));
