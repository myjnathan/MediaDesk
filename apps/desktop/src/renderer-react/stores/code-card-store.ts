import { create } from "zustand";
import type {
  CodeCardRatio,
  CodeLanguage,
  StudioCodeCardRenderResponse,
  StudioCodeCardSaveResponse,
} from "../../shared/ipc-studio-types.ts";
import {
  CODE_CARD_DEFAULT_PADDING,
  CODE_CARD_PADDING_BOUNDS,
  parseCodeCardSelection,
} from "../../shared/ipc-studio-types.ts";
import type { StudioTheme } from "../../shared/ipc-contract.ts";
import { call, errorText } from "../ipc.ts";
import { useMediaStore } from "./media-store.ts";
import { useWorkspaceStore } from "./workspace-store.ts";

interface CodeCardState {
  open: boolean;
  code: string;
  language: CodeLanguage;
  ratio: CodeCardRatio;
  theme: StudioTheme;
  padding: number;
  lineNumbers: boolean;
  filename: string;
  windowChrome: boolean;
  draftId: string | null;
  preview: StudioCodeCardRenderResponse | null;
  loading: boolean;
  saving: boolean;
  openFromSelection(text: string, draftId?: string | null): void;
  close(): void;
  setLanguage(value: CodeLanguage): void;
  setRatio(value: CodeCardRatio): void;
  setTheme(value: StudioTheme): void;
  setPadding(value: number): void;
  setLineNumbers(value: boolean): void;
  setFilename(value: string): void;
  setWindowChrome(value: boolean): void;
  render(): Promise<void>;
  save(): Promise<void>;
}

let requestSeq = 0;

function setStatus(text: string, tone = ""): void {
  useWorkspaceStore.getState().setStatus("code-card-status", text, tone);
}

function clampPadding(value: number): number {
  if (!Number.isFinite(value)) return CODE_CARD_DEFAULT_PADDING;
  return Math.min(
    CODE_CARD_PADDING_BOUNDS.max,
    Math.max(CODE_CARD_PADDING_BOUNDS.min, Math.round(value)),
  );
}

function payloadOf(state: CodeCardState): Record<string, unknown> {
  return {
    code: state.code,
    language: state.language,
    ratio: state.ratio,
    theme: state.theme,
    padding: state.padding,
    lineNumbers: state.lineNumbers,
    filename: state.filename,
    windowChrome: state.windowChrome,
    ...(state.draftId !== null ? { draftId: state.draftId } : {}),
  };
}

export const useCodeCardStore = create<CodeCardState>((set, get) => ({
  open: false,
  code: "",
  language: "plain",
  ratio: "auto",
  theme: "apple",
  padding: CODE_CARD_DEFAULT_PADDING,
  lineNumbers: false,
  filename: "",
  windowChrome: true,
  draftId: null,
  preview: null,
  loading: false,
  saving: false,

  openFromSelection(text, draftId) {
    const parsed = parseCodeCardSelection(text);
    if (!parsed || parsed.code.trim().length === 0) {
      setStatus("请先在草稿中选择一段代码（或代码块）。", "error");
      return;
    }
    set({
      open: true,
      code: parsed.code,
      language: parsed.language,
      filename: parsed.filename,
      draftId: draftId ?? null,
      preview: null,
    });
    void get().render();
  },

  close() {
    set({ open: false, preview: null });
  },

  setLanguage(value) {
    set({ language: value });
    void get().render();
  },

  setRatio(value) {
    set({ ratio: value });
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

  setLineNumbers(value) {
    set({ lineNumbers: value });
    void get().render();
  },

  setFilename(value) {
    set({ filename: value });
    void get().render();
  },

  setWindowChrome(value) {
    set({ windowChrome: value });
    void get().render();
  },

  async render() {
    const state = get();
    if (state.code.trim().length === 0) {
      setStatus("请先在草稿中选择一段代码（或代码块）。", "error");
      return;
    }
    const seq = ++requestSeq;
    set({ loading: true });
    try {
      const preview = await call<StudioCodeCardRenderResponse>(
        "studio:code-card-render",
        payloadOf(state),
      );
      if (seq !== requestSeq) return;
      set({ preview, loading: false });
      setStatus("已生成代码卡片预览。", "ok");
    } catch (error) {
      if (seq !== requestSeq) return;
      set({ loading: false });
      setStatus(errorText(error), "error");
    }
  },

  async save() {
    const state = get();
    if (state.code.trim().length === 0) {
      setStatus("请先在草稿中选择一段代码（或代码块）。", "error");
      return;
    }
    set({ saving: true });
    try {
      const data = await call<StudioCodeCardSaveResponse>(
        "studio:code-card-save",
        payloadOf(state),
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
