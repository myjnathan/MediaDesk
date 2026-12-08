import { create } from "zustand";
import type { MediaAssetView, MediaListResponse } from "../../shared/ipc-contract.ts";
import type {
  BrandContrastWarning,
  BrandFontPair,
  BrandKit,
  BrandKitColorRole,
  BrandKitColors,
  BrandKitDeleteResponse,
  BrandKitExtractResponse,
  BrandKitListView,
  BrandKitPreviewResponse,
  BrandKitSaveResponse,
  BrandPaletteColor,
} from "../../shared/ipc-studio-types.ts";
import { call, errorText } from "../ipc.ts";
import { useWorkspaceStore } from "./workspace-store.ts";

export const BRAND_KIT_ROLES: { role: BrandKitColorRole; label: string }[] = [
  { role: "background", label: "背景" },
  { role: "foreground", label: "正文" },
  { role: "accent", label: "强调" },
  { role: "muted", label: "弱化" },
  { role: "surface", label: "卡片面" },
];

interface BrandKitState {
  open: boolean;
  kits: BrandKit[];
  activeId: string | null;
  limit: number;
  fontPairs: BrandFontPair[];
  name: string;
  colors: BrandKitColors | null;
  fontPairId: string;
  logoAssetId: string;
  mediaAssets: MediaAssetView[];
  palette: BrandPaletteColor[];
  preview: BrandKitPreviewResponse | null;
  warnings: BrandContrastWarning[];
  pending: BrandKitSaveResponse | null;
  loading: boolean;
  saving: boolean;
  openPanel(): void;
  close(): void;
  refresh(): Promise<void>;
  startNew(): void;
  setName(value: string): void;
  setColor(role: BrandKitColorRole, value: string): void;
  setFontPairId(value: string): void;
  chooseLogo(assetId: string): Promise<void>;
  render(): Promise<void>;
  save(activate: boolean): Promise<void>;
  confirmApply(): Promise<void>;
  dismissWarning(): void;
  applyKit(id: string): Promise<void>;
  removeKit(id: string): Promise<void>;
  syncList(): Promise<void>;
}

let requestSeq = 0;
let renderTimer: ReturnType<typeof setTimeout> | null = null;

function setStatus(text: string, tone = ""): void {
  useWorkspaceStore.getState().setStatus("brand-kit-status", text, tone);
}

function kitPayload(kit: BrandKit): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    id: kit.id,
    name: kit.name,
    colors: kit.colors,
    fontPairId: kit.fontPairId,
  };
  if (kit.logoMediaId) payload.logoMediaId = kit.logoMediaId;
  return payload;
}

export const useBrandKitStore = create<BrandKitState>((set, get) => ({
  open: false,
  kits: [],
  activeId: null,
  limit: 5,
  fontPairs: [],
  name: "",
  colors: null,
  fontPairId: "system",
  logoAssetId: "",
  mediaAssets: [],
  palette: [],
  preview: null,
  warnings: [],
  pending: null,
  loading: false,
  saving: false,

  openPanel() {
    set({ open: true });
    void get().refresh();
  },

  close() {
    set({ open: false, preview: null, pending: null });
  },

  async refresh() {
    set({ loading: true });
    try {
      const list = await call<BrandKitListView>("studio:brand-kit-list");
      const media = await call<MediaListResponse>("media:list");
      const active = list.kits.find((kit) => kit.id === list.activeId) ?? list.kits[0] ?? null;
      set({
        kits: list.kits,
        activeId: list.activeId,
        limit: list.limit,
        fontPairs: list.fontPairs,
        mediaAssets: media.assets,
      });
      if (active) {
        set({
          name: active.name,
          colors: active.colors,
          fontPairId: active.fontPairId,
          logoAssetId: active.logoMediaId ?? "",
        });
      } else {
        const base = await call<BrandKitPreviewResponse>("studio:brand-kit-preview", {
          capture: false,
        });
        set({
          name: "",
          colors: base.colors,
          fontPairId: base.fontPair.id,
          logoAssetId: "",
          palette: [],
        });
      }
      await get().render();
    } catch (error) {
      set({ loading: false });
      setStatus(errorText(error), "error");
    }
  },

  startNew() {
    const preview = get().preview;
    set({
      name: "",
      colors: preview?.colors ?? null,
      fontPairId: preview?.fontPair.id ?? "system",
      logoAssetId: "",
      palette: [],
      warnings: [],
      pending: null,
      preview: null,
    });
    void get().render();
  },

  setName(value) {
    set({ name: value });
  },

  setColor(role, value) {
    const colors = get().colors;
    if (!colors) return;
    set({ colors: { ...colors, [role]: value }, pending: null });
    scheduleRender();
  },

  setFontPairId(value) {
    set({ fontPairId: value, pending: null });
    scheduleRender();
  },

  async chooseLogo(assetId) {
    set({ logoAssetId: assetId, palette: [], pending: null });
    if (assetId.length === 0) return;
    const seq = ++requestSeq;
    set({ loading: true });
    try {
      const extracted = await call<BrandKitExtractResponse>("studio:brand-kit-extract-palette", {
        assetId,
        maxColors: 6,
      });
      if (seq !== requestSeq) return;
      set({
        loading: false,
        palette: extracted.palette.colors,
        colors: extracted.suggestedColors,
      });
      setStatus(`已从 Logo 提取 ${extracted.palette.colors.length} 个主色。`, "ok");
      await get().render();
    } catch (error) {
      if (seq !== requestSeq) return;
      set({ loading: false });
      setStatus(errorText(error), "error");
    }
  },

  async render() {
    const state = get();
    if (!state.colors) return;
    const seq = ++requestSeq;
    set({ loading: true });
    try {
      const payload: Record<string, unknown> = {
        colors: state.colors,
        fontPairId: state.fontPairId,
        capture: true,
      };
      if (state.name.trim().length > 0) payload.name = state.name.trim();
      const preview = await call<BrandKitPreviewResponse>("studio:brand-kit-preview", payload);
      if (seq !== requestSeq) return;
      set({ loading: false, preview, warnings: preview.warnings });
    } catch (error) {
      if (seq !== requestSeq) return;
      set({ loading: false });
      setStatus(errorText(error), "error");
    }
  },

  async save(activate) {
    const state = get();
    if (!state.colors) {
      setStatus("请先选择 Logo 或填写品牌颜色。", "error");
      return;
    }
    if (state.name.trim().length === 0) {
      setStatus("请填写品牌名称。", "error");
      return;
    }
    set({ saving: true });
    const payload: Record<string, unknown> = {
      name: state.name.trim(),
      colors: state.colors,
      fontPairId: state.fontPairId,
      activate,
      confirm: false,
    };
    if (state.logoAssetId.length > 0) payload.logoMediaId = state.logoAssetId;
    try {
      const result = await call<BrandKitSaveResponse>("studio:brand-kit-save", payload);
      set({ saving: false });
      if (result.requiresConfirmation) {
        set({ pending: result, warnings: result.warnings });
        setStatus("所选颜色对比度不足，确认后才会写入并应用。", "warn");
        return;
      }
      set({ activeId: result.activeId, pending: null });
      await get().syncList();
      setStatus(activate ? "品牌资料已应用。" : "品牌资料已保存。", "ok");
      await get().render();
    } catch (error) {
      set({ saving: false });
      setStatus(errorText(error), "error");
    }
  },

  async confirmApply() {
    const state = get();
    const pending = state.pending;
    if (!pending) return;
    const colors = pending.colors;
    if (!colors) return;
    set({ saving: true, colors });
    const payload: Record<string, unknown> = {
      name: state.name.trim(),
      colors,
      fontPairId: state.fontPairId,
      activate: true,
      confirm: true,
    };
    if (state.logoAssetId.length > 0) payload.logoMediaId = state.logoAssetId;
    try {
      const result = await call<BrandKitSaveResponse>("studio:brand-kit-save", payload);
      set({ saving: false, activeId: result.activeId, pending: null, warnings: [] });
      await get().syncList();
      setStatus("已按校正后的颜色应用品牌资料。", "ok");
      await get().render();
    } catch (error) {
      set({ saving: false });
      setStatus(errorText(error), "error");
    }
  },

  dismissWarning() {
    set({ pending: null });
  },

  async applyKit(id) {
    const kit = get().kits.find((item) => item.id === id);
    if (!kit) return;
    set({
      name: kit.name,
      colors: kit.colors,
      fontPairId: kit.fontPairId,
      logoAssetId: kit.logoMediaId ?? "",
      pending: null,
    });
    await get().render();
    set({ saving: true });
    try {
      const result = await call<BrandKitSaveResponse>("studio:brand-kit-save", {
        ...kitPayload(kit),
        activate: true,
        confirm: false,
      });
      set({ saving: false });
      if (result.requiresConfirmation) {
        set({ pending: result, warnings: result.warnings });
        setStatus("该品牌资料对比度不足，确认后才会应用。", "warn");
        return;
      }
      set({ activeId: result.activeId });
      await get().syncList();
      setStatus("品牌资料已应用。", "ok");
    } catch (error) {
      set({ saving: false });
      setStatus(errorText(error), "error");
    }
  },

  async removeKit(id) {
    try {
      const result = await call<BrandKitDeleteResponse>("studio:brand-kit-delete", { id });
      set({ activeId: result.activeId });
      await get().syncList();
      setStatus("品牌资料已删除。", "ok");
    } catch (error) {
      setStatus(errorText(error), "error");
    }
  },

  async syncList() {
    try {
      const list = await call<BrandKitListView>("studio:brand-kit-list");
      set({
        kits: list.kits,
        activeId: list.activeId,
        limit: list.limit,
        fontPairs: list.fontPairs,
      });
    } catch (error) {
      setStatus(errorText(error), "error");
    }
  },
}));

// Live colour edits re-render the preview matrix once the edits settle.
function scheduleRender(): void {
  if (renderTimer) clearTimeout(renderTimer);
  renderTimer = setTimeout(() => {
    renderTimer = null;
    void useBrandKitStore.getState().render();
  }, 180);
}
