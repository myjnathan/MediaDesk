import { create } from "zustand";
import type {
  MockupBackground,
  MockupCanvas,
  MockupFocus,
  MockupFrame,
  StudioMockupRenderResponse,
  StudioMockupSaveResponse,
} from "../../shared/ipc-studio-types.ts";
import {
  MOCKUP_DEFAULT_PADDING,
  MOCKUP_DEFAULT_RADIUS,
  MOCKUP_DEFAULT_SHADOW,
  MOCKUP_DEFAULT_TILT,
  MOCKUP_PADDING_BOUNDS,
  MOCKUP_RADIUS_BOUNDS,
  MOCKUP_SHADOW_BOUNDS,
  MOCKUP_TILT_BOUNDS,
} from "../../shared/ipc-studio-types.ts";
import type { StudioTheme } from "../../shared/ipc-contract.ts";
import { call, errorText } from "../ipc.ts";
import { useMediaStore } from "./media-store.ts";
import { useWorkspaceStore } from "./workspace-store.ts";

interface MockupState {
  open: boolean;
  assetId: string | null;
  frame: MockupFrame;
  canvas: MockupCanvas;
  background: MockupBackground;
  theme: StudioTheme;
  padding: number;
  radius: number;
  shadow: number;
  tilt: number;
  focus: MockupFocus;
  url: string;
  caption: string;
  preview: StudioMockupRenderResponse | null;
  loading: boolean;
  exporting: boolean;
  saving: boolean;
  openPanel(): void;
  close(): void;
  selectAsset(id: string): void;
  setFrame(value: MockupFrame): void;
  setCanvas(value: MockupCanvas): void;
  setBackground(value: MockupBackground): void;
  setTheme(value: StudioTheme): void;
  setPadding(value: number): void;
  setRadius(value: number): void;
  setShadow(value: number): void;
  setTilt(value: number): void;
  setFocusAxis(axis: keyof MockupFocus, value: number): void;
  setUrl(value: string): void;
  setCaption(value: string): void;
  render(): Promise<void>;
  exportPng(): Promise<void>;
  save(): Promise<void>;
}

let requestSeq = 0;

function setStatus(text: string, tone = ""): void {
  useWorkspaceStore.getState().setStatus("mockup-status", text, tone);
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function clampLength(value: number, bounds: { min: number; max: number }, fallback: number): number {
  if (!Number.isFinite(value)) return fallback;
  return clamp(Math.round(value), bounds.min, bounds.max);
}

function payloadOf(state: MockupState, capture: boolean): Record<string, unknown> {
  return {
    assetId: state.assetId,
    frame: state.frame,
    canvas: state.canvas,
    background: state.background,
    theme: state.theme,
    padding: state.padding,
    radius: state.radius,
    shadow: state.shadow,
    tilt: state.tilt,
    focus: { ...state.focus },
    url: state.url,
    caption: state.caption,
    capture,
  };
}

function fileNameFor(preview: StudioMockupRenderResponse): string {
  return `mockup-${preview.frame}-${preview.canvas}-${Math.round(preview.width)}x${Math.round(preview.height)}.png`;
}

export const useMockupStore = create<MockupState>((set, get) => ({
  open: false,
  assetId: null,
  frame: "browser",
  canvas: "square",
  background: "gradient",
  theme: "apple",
  padding: MOCKUP_DEFAULT_PADDING,
  radius: MOCKUP_DEFAULT_RADIUS,
  shadow: MOCKUP_DEFAULT_SHADOW,
  tilt: MOCKUP_DEFAULT_TILT,
  focus: { x: 0.5, y: 0.5 },
  url: "",
  caption: "",
  preview: null,
  loading: false,
  exporting: false,
  saving: false,

  openPanel() {
    set({ open: true });
    void useMediaStore.getState().refresh();
    void get().render();
  },

  close() {
    set({ open: false, preview: null });
  },

  selectAsset(id) {
    set({ assetId: id });
    void get().render();
  },

  setFrame(value) {
    set({ frame: value });
    void get().render();
  },

  setCanvas(value) {
    set({ canvas: value });
    void get().render();
  },

  setBackground(value) {
    set({ background: value });
    void get().render();
  },

  setTheme(value) {
    set({ theme: value });
    void get().render();
  },

  setPadding(value) {
    set({ padding: clampLength(value, MOCKUP_PADDING_BOUNDS, MOCKUP_DEFAULT_PADDING) });
    void get().render();
  },

  setRadius(value) {
    set({ radius: clampLength(value, MOCKUP_RADIUS_BOUNDS, MOCKUP_DEFAULT_RADIUS) });
    void get().render();
  },

  setShadow(value) {
    set({ shadow: clamp(value / 100, MOCKUP_SHADOW_BOUNDS.min, MOCKUP_SHADOW_BOUNDS.max) });
    void get().render();
  },

  setTilt(value) {
    set({ tilt: clampLength(value, MOCKUP_TILT_BOUNDS, MOCKUP_DEFAULT_TILT) });
    void get().render();
  },

  setFocusAxis(axis, value) {
    set((state) => ({
      focus: { ...state.focus, [axis]: clamp(value, 0, 1) },
    }));
    void get().render();
  },

  setUrl(value) {
    set({ url: value });
    void get().render();
  },

  setCaption(value) {
    set({ caption: value });
    void get().render();
  },

  async render() {
    const state = get();
    if (!state.assetId) {
      set({ preview: null, loading: false });
      setStatus("从素材库选择一张截图开始制作样机。");
      return;
    }
    const seq = ++requestSeq;
    set({ loading: true });
    try {
      const preview = await call<StudioMockupRenderResponse>(
        "studio:mockup-render",
        payloadOf(state, false),
      );
      if (seq !== requestSeq) return;
      set({ preview, loading: false });
      setStatus(`已生成样机预览：${Math.round(preview.width)}×${Math.round(preview.height)}。`, "ok");
    } catch (error) {
      if (seq !== requestSeq) return;
      set({ loading: false });
      setStatus(errorText(error), "error");
    }
  },

  async exportPng() {
    const state = get();
    if (!state.assetId) {
      setStatus("请先选择一张素材。", "error");
      return;
    }
    set({ exporting: true });
    try {
      const preview = await call<StudioMockupRenderResponse>(
        "studio:mockup-render",
        payloadOf(state, true),
      );
      set({ exporting: false });
      if (!preview.pngDataUrl) {
        setStatus("PNG 导出失败。", "error");
        return;
      }
      const anchor = document.createElement("a");
      anchor.href = preview.pngDataUrl;
      anchor.download = fileNameFor(preview);
      anchor.click();
      setStatus(`已导出 PNG（${Math.round(preview.width)}×${Math.round(preview.height)}）。`, "ok");
    } catch (error) {
      set({ exporting: false });
      setStatus(errorText(error), "error");
    }
  },

  async save() {
    const state = get();
    if (!state.assetId) {
      setStatus("请先选择一张素材。", "error");
      return;
    }
    set({ saving: true });
    try {
      const data = await call<StudioMockupSaveResponse>(
        "studio:mockup-save",
        payloadOf(state, true),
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
