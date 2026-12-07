import { create } from "zustand";
import type {
  CollageCanvasRatio,
  CollageFit,
  CollageFocus,
  CollagePreset,
  StudioCollageRenderResponse,
  StudioCollageSaveResponse,
} from "../../shared/ipc-studio-types.ts";
import {
  COLLAGE_DEFAULT_GUTTER,
  COLLAGE_DEFAULT_PADDING,
  COLLAGE_GUTTER_BOUNDS,
  COLLAGE_MAX_IMAGES,
  COLLAGE_MIN_IMAGES,
  COLLAGE_PADDING_BOUNDS,
} from "../../shared/ipc-studio-types.ts";
import type { StudioTheme } from "../../shared/ipc-contract.ts";
import { call, errorText } from "../ipc.ts";
import { useMediaStore } from "./media-store.ts";
import { useWorkspaceStore } from "./workspace-store.ts";

export interface CollageImageDraft {
  assetId: string;
  fit: CollageFit;
  focus: CollageFocus;
  caption: string;
}

interface CollageState {
  open: boolean;
  images: CollageImageDraft[];
  preset: CollagePreset;
  canvasRatio: CollageCanvasRatio;
  gutter: number;
  padding: number;
  theme: StudioTheme;
  preview: StudioCollageRenderResponse | null;
  loading: boolean;
  exporting: boolean;
  saving: boolean;
  openPanel(): void;
  close(): void;
  toggleImage(assetId: string): void;
  setPreset(value: CollagePreset): void;
  setCanvasRatio(value: CollageCanvasRatio): void;
  setGutter(value: number): void;
  setPadding(value: number): void;
  setTheme(value: StudioTheme): void;
  setCellFit(index: number, value: CollageFit): void;
  setCellFocus(index: number, axis: keyof CollageFocus, value: number): void;
  setCellCaption(index: number, value: string): void;
  render(): Promise<void>;
  exportPng(): Promise<void>;
  save(): Promise<void>;
}

let requestSeq = 0;

function setStatus(text: string, tone = ""): void {
  useWorkspaceStore.getState().setStatus("collage-status", text, tone);
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function clampLength(value: number, bounds: { min: number; max: number }, fallback: number): number {
  if (!Number.isFinite(value)) return fallback;
  return clamp(Math.round(value), bounds.min, bounds.max);
}

function payloadOf(state: CollageState, capture: boolean): Record<string, unknown> {
  return {
    images: state.images.map((image) => ({
      assetId: image.assetId,
      fit: image.fit,
      focus: { ...image.focus },
      caption: image.caption,
    })),
    preset: state.preset,
    canvasRatio: state.canvasRatio,
    gutter: state.gutter,
    padding: state.padding,
    theme: state.theme,
    capture,
  };
}

function fileNameFor(preview: StudioCollageRenderResponse): string {
  return `collage-${preview.preset}-${Math.round(preview.width)}x${Math.round(preview.height)}.png`;
}

export const useCollageStore = create<CollageState>((set, get) => ({
  open: false,
  images: [],
  preset: "grid-3x3",
  canvasRatio: "xhs",
  gutter: COLLAGE_DEFAULT_GUTTER,
  padding: COLLAGE_DEFAULT_PADDING,
  theme: "apple",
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

  toggleImage(assetId) {
    const images = get().images;
    const existing = images.findIndex((image) => image.assetId === assetId);
    if (existing >= 0) {
      set({ images: images.filter((_, index) => index !== existing) });
    } else {
      if (images.length >= COLLAGE_MAX_IMAGES) {
        setStatus(`最多选择 ${COLLAGE_MAX_IMAGES} 张图片。`, "error");
        return;
      }
      set({
        images: [...images, { assetId, fit: "cover", focus: { x: 0.5, y: 0.5 }, caption: "" }],
      });
    }
    void get().render();
  },

  setPreset(value) {
    set({ preset: value });
    void get().render();
  },

  setCanvasRatio(value) {
    set({ canvasRatio: value });
    void get().render();
  },

  setGutter(value) {
    set({ gutter: clampLength(value, COLLAGE_GUTTER_BOUNDS, COLLAGE_DEFAULT_GUTTER) });
    void get().render();
  },

  setPadding(value) {
    set({ padding: clampLength(value, COLLAGE_PADDING_BOUNDS, COLLAGE_DEFAULT_PADDING) });
    void get().render();
  },

  setTheme(value) {
    set({ theme: value });
    void get().render();
  },

  setCellFit(index, value) {
    set((state) => ({
      images: state.images.map((image, at) =>
        at === index ? { ...image, fit: value } : image,
      ),
    }));
    void get().render();
  },

  setCellFocus(index, axis, value) {
    set((state) => ({
      images: state.images.map((image, at) =>
        at === index
          ? { ...image, focus: { ...image.focus, [axis]: clamp(value, 0, 1) } }
          : image,
      ),
    }));
    void get().render();
  },

  setCellCaption(index, value) {
    set((state) => ({
      images: state.images.map((image, at) => (at === index ? { ...image, caption: value } : image)),
    }));
    void get().render();
  },

  async render() {
    const state = get();
    if (state.images.length === 0) {
      set({ preview: null, loading: false });
      setStatus(`从素材库选择 ${COLLAGE_MIN_IMAGES}–${COLLAGE_MAX_IMAGES} 张图片开始拼版。`);
      return;
    }
    if (state.images.length < COLLAGE_MIN_IMAGES) {
      set({ preview: null, loading: false });
      setStatus(`再选择 ${COLLAGE_MIN_IMAGES - state.images.length} 张图片即可拼版。`);
      return;
    }
    const seq = ++requestSeq;
    set({ loading: true });
    try {
      const preview = await call<StudioCollageRenderResponse>(
        "studio:collage-render",
        payloadOf(state, false),
      );
      if (seq !== requestSeq) return;
      set({ preview, loading: false });
      setStatus(
        `已生成拼版预览：${preview.columns}×${preview.rows}，共 ${preview.cells.length} 格。`,
        "ok",
      );
    } catch (error) {
      if (seq !== requestSeq) return;
      set({ loading: false });
      setStatus(errorText(error), "error");
    }
  },

  async exportPng() {
    const state = get();
    if (state.images.length < COLLAGE_MIN_IMAGES) {
      setStatus(`请先选择至少 ${COLLAGE_MIN_IMAGES} 张素材。`, "error");
      return;
    }
    set({ exporting: true });
    try {
      const preview = await call<StudioCollageRenderResponse>(
        "studio:collage-render",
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
    if (state.images.length < COLLAGE_MIN_IMAGES) {
      setStatus(`请先选择至少 ${COLLAGE_MIN_IMAGES} 张素材。`, "error");
      return;
    }
    set({ saving: true });
    try {
      const data = await call<StudioCollageSaveResponse>(
        "studio:collage-save",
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
