import { create } from "zustand";
import type {
  StudioInteractiveBlockView,
  StudioInteractiveKind,
  StudioWechatInteractiveResponse,
} from "../../shared/ipc-studio-types.ts";
import {
  INTERACTIVE_DEFAULT_PADDING,
  INTERACTIVE_DEFAULT_RADIUS,
  INTERACTIVE_MAX_BLOCKS,
  INTERACTIVE_MAX_SLIDES,
  INTERACTIVE_MIN_SLIDES,
} from "../../shared/ipc-studio-interactive-types.ts";
import { call, errorText } from "../ipc.ts";
import { useMediaStore } from "./media-store.ts";
import { useWorkspaceStore } from "./workspace-store.ts";

interface InteractiveState {
  draftId: string | null;
  hydrated: boolean;
  blocks: StudioInteractiveBlockView[];
  selected: string[];
  kind: StudioInteractiveKind;
  title: string;
  body: string;
  loading: boolean;
  saving: boolean;
  load(draftId: string | null): Promise<void>;
  toggleAsset(assetId: string): void;
  setKind(kind: StudioInteractiveKind): void;
  setTitle(value: string): void;
  setBody(value: string): void;
  addBlock(): Promise<void>;
  removeBlock(index: number): Promise<void>;
  persist(blocks: StudioInteractiveBlockView[]): Promise<boolean>;
  draftPayload(): unknown[] | undefined;
}

let requestSeq = 0;

function setStatus(text: string, tone = ""): void {
  useWorkspaceStore.getState().setStatus("interactive-status", text, tone);
}

/** Convert saved view blocks back into the composer payload compileWechatHtml
 *  resolves; gallery slides keep only asset ids so the main process can inline
 *  them as data URLs. */
function interactivePayload(blocks: StudioInteractiveBlockView[]): unknown[] {
  return blocks.map((block) =>
    block.kind === "gallery"
      ? {
          kind: "gallery",
          padding: block.padding,
          radius: block.radius,
          slides: block.slides.map((slide) => ({
            assetId: slide.assetId,
            ...(slide.caption.length > 0 ? { caption: slide.caption } : {}),
          })),
        }
      : { kind: block.kind, title: block.title, body: block.body },
  );
}

export const useWechatInteractiveStore = create<InteractiveState>((set, get) => ({
  draftId: null,
  hydrated: false,
  blocks: [],
  selected: [],
  kind: "gallery",
  title: "",
  body: "",
  loading: false,
  saving: false,

  async load(draftId) {
    const state = get();
    if (state.draftId === draftId && state.hydrated) return;
    const seq = ++requestSeq;
    set({ draftId, hydrated: false, blocks: [], selected: [], loading: draftId !== null });
    if (draftId === null) {
      set({ loading: false });
      return;
    }
    try {
      const data = await call<StudioWechatInteractiveResponse>("studio:wechat-interactive", {
        draftId,
        action: "load",
      });
      if (seq !== requestSeq) return;
      set({ blocks: Array.isArray(data.blocks) ? data.blocks : [], hydrated: true, loading: false });
    } catch (error) {
      if (seq !== requestSeq) return;
      set({ loading: false });
      setStatus(errorText(error), "error");
    }
  },

  toggleAsset(assetId) {
    const selected = get().selected;
    if (selected.includes(assetId)) {
      set({ selected: selected.filter((id) => id !== assetId) });
      return;
    }
    if (selected.length >= INTERACTIVE_MAX_SLIDES) {
      setStatus(`滑动图集最多 ${INTERACTIVE_MAX_SLIDES} 张素材。`, "error");
      return;
    }
    set({ selected: [...selected, assetId] });
  },

  setKind(kind) {
    set({ kind });
  },

  setTitle(value) {
    set({ title: value });
  },

  setBody(value) {
    set({ body: value });
  },

  async addBlock() {
    const state = get();
    if (state.draftId === null) {
      setStatus("请先选择草稿。", "error");
      return;
    }
    if (state.blocks.length >= INTERACTIVE_MAX_BLOCKS) {
      setStatus(`最多添加 ${INTERACTIVE_MAX_BLOCKS} 个互动组件。`, "error");
      return;
    }
    let block: StudioInteractiveBlockView;
    if (state.kind === "gallery") {
      if (state.selected.length < INTERACTIVE_MIN_SLIDES) {
        setStatus(
          `滑动图集需选择 ${INTERACTIVE_MIN_SLIDES}–${INTERACTIVE_MAX_SLIDES} 张素材。`,
          "error",
        );
        return;
      }
      const assets = useMediaStore.getState().assets;
      block = {
        kind: "gallery",
        padding: INTERACTIVE_DEFAULT_PADDING,
        radius: INTERACTIVE_DEFAULT_RADIUS,
        slides: state.selected.map((assetId) => {
          const asset = assets.find((item) => item.id === assetId);
          return {
            assetId,
            caption: asset?.alt ?? "",
            previewDataUrl: asset?.fileUrl ?? "",
          };
        }),
      };
    } else {
      const title = state.title.trim();
      const body = state.body.trim();
      if (title.length === 0 || body.length === 0) {
        setStatus("请填写标题与隐藏内容。", "error");
        return;
      }
      block = { kind: state.kind, title, body };
    }
    const saved = await get().persist([...state.blocks, block]);
    if (saved) {
      set({ selected: [], title: "", body: "" });
      setStatus("已添加互动组件。", "ok");
    }
  },

  async removeBlock(index) {
    const blocks = get().blocks.filter((_, at) => at !== index);
    const saved = await get().persist(blocks);
    if (saved) setStatus("已移除互动组件。", "ok");
  },

  async persist(blocks) {
    const draftId = get().draftId;
    if (draftId === null) return false;
    set({ saving: true });
    try {
      const data = await call<StudioWechatInteractiveResponse>("studio:wechat-interactive", {
        draftId,
        action: "save",
        blocks: interactivePayload(blocks),
      });
      set({ blocks: Array.isArray(data.blocks) ? data.blocks : [], saving: false });
      return true;
    } catch (error) {
      set({ saving: false });
      setStatus(errorText(error), "error");
      return false;
    }
  },

  draftPayload() {
    const blocks = get().blocks;
    return blocks.length > 0 ? interactivePayload(blocks) : undefined;
  },
}));
