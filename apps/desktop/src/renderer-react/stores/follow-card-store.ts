import { create } from "zustand";
import type {
  FollowCardPreset,
  StudioFollowCardRenderResponse,
  StudioFollowCardSaveResponse,
} from "../../shared/ipc-studio-types.ts";
import type { MediaAssetView, StudioTheme } from "../../shared/ipc-contract.ts";
import { call, errorText } from "../ipc.ts";
import { useMediaStore } from "./media-store.ts";
import { useWorkspaceStore } from "./workspace-store.ts";

interface FollowCardState {
  open: boolean;
  payload: string;
  preset: FollowCardPreset;
  theme: StudioTheme;
  caption: string;
  handle: string;
  tagline: string;
  avatarAssetId: string;
  logoAssetId: string;
  preview: StudioFollowCardRenderResponse | null;
  savedAsset: MediaAssetView | null;
  loading: boolean;
  saving: boolean;
  openPanel(): void;
  close(): void;
  setPayload(value: string): void;
  setPreset(value: FollowCardPreset): void;
  setTheme(value: StudioTheme): void;
  setCaption(value: string): void;
  setHandle(value: string): void;
  setTagline(value: string): void;
  setAvatarAssetId(value: string): void;
  setLogoAssetId(value: string): void;
  render(): Promise<void>;
  save(): Promise<void>;
  insert(): void;
}

let requestSeq = 0;

function setStatus(text: string, tone = ""): void {
  useWorkspaceStore.getState().setStatus("follow-card-status", text, tone);
}

function optionsOf(state: FollowCardState): Record<string, unknown> {
  const options: Record<string, unknown> = {
    payload: state.payload,
    preset: state.preset,
    theme: state.theme,
    caption: state.caption,
    handle: state.handle,
    tagline: state.tagline,
  };
  if (state.avatarAssetId.length > 0) options.avatarAssetId = state.avatarAssetId;
  if (state.logoAssetId.length > 0) options.logoAssetId = state.logoAssetId;
  return options;
}

export const useFollowCardStore = create<FollowCardState>((set, get) => ({
  open: false,
  payload: "",
  preset: "wechat",
  theme: "apple",
  caption: "",
  handle: "",
  tagline: "",
  avatarAssetId: "",
  logoAssetId: "",
  preview: null,
  savedAsset: null,
  loading: false,
  saving: false,

  openPanel() {
    set({ open: true });
  },

  close() {
    set({ open: false, preview: null });
  },

  setPayload(value) {
    set({ payload: value });
    void get().render();
  },

  setPreset(value) {
    set({ preset: value });
    void get().render();
  },

  setTheme(value) {
    set({ theme: value });
    void get().render();
  },

  setCaption(value) {
    set({ caption: value });
    void get().render();
  },

  setHandle(value) {
    set({ handle: value });
    void get().render();
  },

  setTagline(value) {
    set({ tagline: value });
    void get().render();
  },

  setAvatarAssetId(value) {
    set({ avatarAssetId: value });
    void get().render();
  },

  setLogoAssetId(value) {
    set({ logoAssetId: value });
    void get().render();
  },

  async render() {
    const state = get();
    if (state.payload.trim().length === 0) {
      set({ preview: null });
      return;
    }
    const seq = ++requestSeq;
    set({ loading: true });
    try {
      const preview = await call<StudioFollowCardRenderResponse>(
        "studio:follow-card-render",
        optionsOf(state),
      );
      if (seq !== requestSeq) return;
      set({ preview, loading: false });
      setStatus(
        preview.captionTruncated ? "文案过长，已自动省略。" : "已生成关注卡片预览。",
        preview.captionTruncated ? "warn" : "ok",
      );
    } catch (error) {
      if (seq !== requestSeq) return;
      set({ loading: false });
      setStatus(errorText(error), "error");
    }
  },

  async save() {
    const state = get();
    if (state.payload.trim().length === 0) {
      setStatus("请先填写二维码内容。", "error");
      return;
    }
    set({ saving: true });
    try {
      const data = await call<StudioFollowCardSaveResponse>(
        "studio:follow-card-save",
        optionsOf(state),
      );
      set({ saving: false, savedAsset: data.asset });
      setStatus(data.deduped ? "已保存到素材库（相同图片已去重）。" : "已保存到素材库。", "ok");
      useMediaStore.getState().openDrawer();
    } catch (error) {
      set({ saving: false });
      setStatus(errorText(error), "error");
    }
  },

  insert() {
    const asset = get().savedAsset;
    if (!asset) {
      setStatus("请先保存到素材库，再插入草稿。", "error");
      return;
    }
    const node = document.getElementById("draft-editor") as HTMLTextAreaElement | null;
    const start = node ? node.selectionStart : 0;
    const end = node ? node.selectionEnd : start;
    const inserted = useMediaStore.getState().insertAsset(asset, { start, end });
    if (inserted && node) {
      node.focus();
      node.setSelectionRange(inserted.caret, inserted.caret);
    }
  },
}));
