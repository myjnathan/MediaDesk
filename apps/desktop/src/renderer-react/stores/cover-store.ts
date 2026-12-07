import { create } from "zustand";
import type {
  CoverAlign,
  CoverFocus,
  StudioCoverRenderResponse,
  StudioCoverSaveResponse,
} from "../../shared/ipc-studio-types.ts";
import { COVER_DEFAULT_SCRIM, COVER_SCRIM_BOUNDS } from "../../shared/ipc-studio-types.ts";
import type { StudioTheme } from "../../shared/ipc-contract.ts";
import { call, errorText } from "../ipc.ts";
import { useMediaStore } from "./media-store.ts";
import { useWorkspaceStore } from "./workspace-store.ts";

interface CoverState {
  open: boolean;
  title: string;
  subtitle: string;
  align: CoverAlign;
  theme: StudioTheme;
  scrimStrength: number;
  focus: CoverFocus;
  baseImageId: string | null;
  preview: StudioCoverRenderResponse | null;
  loading: boolean;
  saving: boolean;
  openPanel(title: string): void;
  close(): void;
  setTitle(value: string): void;
  setSubtitle(value: string): void;
  setAlign(value: CoverAlign): void;
  setTheme(value: StudioTheme): void;
  setScrimStrength(value: number): void;
  setFocusAxis(axis: keyof CoverFocus, value: number): void;
  setBaseImageId(value: string | null): void;
  render(): Promise<void>;
  save(): Promise<void>;
}

let requestSeq = 0;

function setStatus(text: string, tone = ""): void {
  useWorkspaceStore.getState().setStatus("cover-status", text, tone);
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function payloadOf(state: CoverState): Record<string, unknown> {
  return {
    title: state.title,
    subtitle: state.subtitle,
    align: state.align,
    theme: state.theme,
    scrimStrength: state.scrimStrength,
    focus: { ...state.focus },
    ...(state.baseImageId !== null ? { baseImageId: state.baseImageId } : {}),
  };
}

export const useCoverStore = create<CoverState>((set, get) => ({
  open: false,
  title: "",
  subtitle: "",
  align: "left",
  theme: "apple",
  scrimStrength: COVER_DEFAULT_SCRIM,
  focus: { x: 0.5, y: 0.5 },
  baseImageId: null,
  preview: null,
  loading: false,
  saving: false,

  openPanel(title) {
    set({ open: true, title: title.trim(), preview: null });
    void useMediaStore.getState().refresh();
  },

  close() {
    set({ open: false, preview: null });
  },

  setTitle(value) {
    set({ title: value });
  },

  setSubtitle(value) {
    set({ subtitle: value });
  },

  setAlign(value) {
    set({ align: value });
  },

  setTheme(value) {
    set({ theme: value });
  },

  setScrimStrength(value) {
    set({ scrimStrength: clamp(value, COVER_SCRIM_BOUNDS.min, COVER_SCRIM_BOUNDS.max) });
  },

  setFocusAxis(axis, value) {
    set((state) => ({
      focus: { ...state.focus, [axis]: clamp(value, 0, 1) },
    }));
  },

  setBaseImageId(value) {
    set({ baseImageId: value });
  },

  async render() {
    const state = get();
    if (state.title.trim().length === 0) {
      setStatus("请先输入封面标题。", "error");
      return;
    }
    const seq = ++requestSeq;
    set({ loading: true });
    try {
      const preview = await call<StudioCoverRenderResponse>(
        "studio:cover-render",
        payloadOf(state),
      );
      if (seq !== requestSeq) return;
      set({ preview, loading: false });
      setStatus(
        preview.usedFallback ? "已用主题渐变生成封面预览。" : "已生成封面预览。",
        "ok",
      );
    } catch (error) {
      if (seq !== requestSeq) return;
      set({ loading: false });
      setStatus(errorText(error), "error");
    }
  },

  async save() {
    const state = get();
    if (state.title.trim().length === 0) {
      setStatus("请先输入封面标题。", "error");
      return;
    }
    set({ saving: true });
    try {
      const data = await call<StudioCoverSaveResponse>(
        "studio:cover-save",
        payloadOf(state),
      );
      set({ saving: false });
      const deduped = data.covers.every((cover) => cover.deduped);
      setStatus(deduped ? "已保存到素材库（相同图片已去重）。" : "已保存到素材库。", "ok");
      useMediaStore.getState().openDrawer();
    } catch (error) {
      set({ saving: false });
      setStatus(errorText(error), "error");
    }
  },
}));
