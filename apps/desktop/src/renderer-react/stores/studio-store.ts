import { sendBatch } from "./studio-batch.ts";
import {
  copyStudioTweet,
  exportStudioCards,
  pushStudioDraft,
  revealStudioExport,
  runStudioGuardrail,
} from "./studio-delivery.ts";
import { create } from "zustand";
import { useShellStore } from "../app-state.ts";
import type {
  DraftTargetPlatform,
  LayoutPresetId,
  LayoutSettings,
  MarkdownBlock,
  StudioTheme,
} from "../../shared/ipc-contract.ts";
import { DEFAULT_LAYOUT_SETTINGS, DEFAULT_PRESET_ID } from "../../shared/ipc-contract.ts";
import type {
  DraftBatchStatus,
  LinkFootnote,
  StudioCardPageView,
  StudioCardRenderResponse,
  StudioCopyWechatResponse,
  StudioGuardrailResponse,
  StudioWechatRenderResponse,
} from "../../shared/ipc-studio-types.ts";
import type { IpcErrorCode } from "../../shared/ipc-channels.ts";
import { call, errorText } from "../ipc.ts";
import {
  cardRenderStatus,
  wechatCopyStatus,
  wechatSourceStatus,
} from "../domain/studio.ts";
import { useWorkspaceStore } from "./workspace-store.ts";
import { useWorkshopStore } from "./workshop-store.ts";

export interface BatchResultView {
  platform: DraftTargetPlatform;
  status: DraftBatchStatus;
  errorCode?: IpcErrorCode;
  warningCount: number;
}

export interface DraftLayoutSelection {
  presetId: LayoutPresetId;
  layout: LayoutSettings;
}

export type PublicationViewMode = "edit" | "preview";

interface StudioState {
  artwork: "auto" | "illustration" | "plain";
  setArtwork(value: StudioState["artwork"]): void;
  theme: StudioTheme;
  scale: 1 | 2;
  viewMode: PublicationViewMode;
  cardPages: StudioCardPageView[];
  cardDraftId: string | null;
  cardLoading: boolean;
  cardError: string | null;
  wechatHtml: string;
  wechatBlocks: MarkdownBlock[];
  wechatFootnotes: LinkFootnote[];
  wechatDraftId: string | null;
  wechatLoading: boolean;
  wechatError: string | null;
  presetId: LayoutPresetId;
  layout: LayoutSettings;
  layoutByDraft: Record<string, DraftLayoutSelection>;
  footnotes: boolean;
  footnotesByDraft: Record<string, boolean>;
  guardrail: StudioGuardrailResponse | null;
  batchBusy: boolean;
  batchResults: BatchResultView[];
  exportPath: string | null;
  setTheme(theme: StudioTheme): void;
  setScale(scale: 1 | 2): void;
  setViewMode(mode: PublicationViewMode): void;
  openPublicationPreview(draftId: string): void;
  setPreset(presetId: LayoutPresetId): void;
  setLayout(patch: Partial<LayoutSettings>): void;
  setFootnotes(value: boolean): void;
  syncLayoutForDraft(draftId: string | null): void;
  renderCard(): Promise<void>;
  renderWechat(): Promise<void>;
  renderActivePreview(): Promise<void>;
  copyWechatSource(): Promise<void>;
  copyWechatRich(): Promise<void>;
  exportCards(format: "png" | "zip"): Promise<void>;
  revealExport(): Promise<void>;
  runGuardrail(platform: DraftTargetPlatform): Promise<void>;
  pushToDrafts(platform: DraftTargetPlatform): Promise<void>;
  pushBatch(platforms: DraftTargetPlatform[]): Promise<void>;
  copyCompliantTweet(): Promise<void>;
}

function setStatus(key: string, text: string, tone = ""): void {
  useWorkspaceStore.getState().setStatus(key, text, tone);
}

function editorValues(): { title: string; markdown: string } {
  const workshop = useWorkshopStore.getState();
  return { title: workshop.editorTitle, markdown: workshop.editorContent };
}

function wechatInput({ theme, presetId, layout, footnotes }: StudioState) {
  return { ...editorValues(), theme, presetId, layout, footnotes };
}

let cardRenderSeq = 0;
let wechatRenderSeq = 0;
let previewActive = false;
let refresh: ReturnType<typeof setTimeout> | undefined;
let cardRefresh: ReturnType<typeof setTimeout> | undefined;
const emptyWechat = () => ({
  wechatHtml: "", wechatBlocks: [], wechatFootnotes: [], wechatDraftId: null as string | null,
  wechatLoading: false, wechatError: null as string | null,
});
const emptyCard = () => ({
  cardPages: [] as StudioCardPageView[], cardDraftId: null as string | null,
  cardLoading: false, cardError: null as string | null,
});

function invalidatePreview(switched: boolean): void {
  ++wechatRenderSeq;
  ++cardRenderSeq;
  clearTimeout(refresh);
  clearTimeout(cardRefresh);
  const wasPreview = useStudioStore.getState().viewMode === "preview";
  if (switched) {
    previewActive = false;
    useStudioStore.setState({ viewMode: wasPreview && editorValues().markdown.trim() ? "preview" : "edit", exportPath: null, batchResults: [], ...emptyWechat(), ...emptyCard() });
    setStatus("push-batch-status", "");
  } else {
    useStudioStore.setState({ exportPath: null, ...emptyWechat(), ...emptyCard() });
  }
  setStatus("export-status", "");
  setStatus("card-status", "");
  const hasContent = editorValues().markdown.trim().length > 0;
  const platform = useShellStore.getState().activePlatform;
  const updateWechat = !switched && hasContent && (previewActive || (wasPreview && platform === "wechat-mp"));
  setStatus("wechat-status", updateWechat ? "正在更新排版…" : "");
  if (updateWechat) refresh = setTimeout(() => void useStudioStore.getState().renderWechat(), 300);
  if (!switched && wasPreview && hasContent && platform !== "wechat-mp") {
    cardRefresh = setTimeout(() => void useStudioStore.getState().renderCard(), 350);
  }
}

function persistDraftLayout(
  set: (partial: Partial<StudioState>) => void,
  presetId: LayoutPresetId,
  layout: LayoutSettings,
): void {
  const draftId = useWorkshopStore.getState().selectedDraftId;
  if (!draftId) return;
  const current = useStudioStore.getState().layoutByDraft;
  set({ layoutByDraft: { ...current, [draftId]: { presetId, layout } } });
}

function persistDraftFootnotes(
  set: (partial: Partial<StudioState>) => void,
  value: boolean,
): void {
  const draftId = useWorkshopStore.getState().selectedDraftId;
  if (!draftId) return;
  const current = useStudioStore.getState().footnotesByDraft;
  set({ footnotesByDraft: { ...current, [draftId]: value } });
}

export const useStudioStore = create<StudioState>((set, get) => ({
  artwork: "auto",
  setArtwork(artwork) {
    set({ artwork });
    invalidatePreview(false);
  },
  theme: "apple",
  scale: 1,
  viewMode: "edit",
  ...emptyCard(),
  ...emptyWechat(),
  presetId: DEFAULT_PRESET_ID,
  layout: { ...DEFAULT_LAYOUT_SETTINGS },
  layoutByDraft: {},
  footnotes: false,
  footnotesByDraft: {},
  guardrail: null,
  batchBusy: false,
  batchResults: [],
  exportPath: null,

  setTheme(theme) {
    if (theme !== get().theme) {
      set({ theme });
      invalidatePreview(false);
    }
  },
  setScale(scale) {
    set({ scale });
  },
  setViewMode(viewMode) {
    set({ viewMode });
    if (viewMode === "preview") void get().renderActivePreview();
  },
  openPublicationPreview(draftId) {
    if (useWorkshopStore.getState().selectedDraftId !== draftId) return;
    set({ viewMode: "preview" });
    void get().renderActivePreview();
  },
  setPreset(presetId) {
    set({ presetId });
    persistDraftLayout(set, presetId, get().layout);
    void get().renderWechat();
  },
  setLayout(patch) {
    const layout = { ...get().layout, ...patch };
    set({ layout });
    persistDraftLayout(set, get().presetId, layout);
    void get().renderWechat();
  },
  setFootnotes(value) {
    set({ footnotes: value });
    persistDraftFootnotes(set, value);
    void get().renderWechat();
  },
  syncLayoutForDraft(draftId) {
    const saved = draftId === null ? undefined : get().layoutByDraft[draftId];
    const presetId = saved?.presetId ?? DEFAULT_PRESET_ID;
    const layout = saved === undefined ? { ...DEFAULT_LAYOUT_SETTINGS } : { ...saved.layout };
    const footnotes = draftId === null ? false : (get().footnotesByDraft[draftId] ?? false);
    set({ presetId, layout, footnotes });
  },

  async renderActivePreview() {
    const draftId = useWorkshopStore.getState().selectedDraftId;
    if (!draftId || editorValues().markdown.trim().length === 0) return;
    if (useShellStore.getState().activePlatform === "wechat-mp") {
      if (get().wechatDraftId !== draftId || !get().wechatHtml) await get().renderWechat();
      return;
    }
    if (get().cardDraftId !== draftId || get().cardPages.length === 0) await get().renderCard();
  },

  async renderCard() {
    clearTimeout(cardRefresh);
    const seq = ++cardRenderSeq;
    const draftId = useWorkshopStore.getState().selectedDraftId;
    const values = editorValues();
    if (values.markdown.trim().length === 0) {
      set({ ...emptyCard(), cardError: "请先选择草稿或输入正文。" });
      setStatus("card-status", "请先选择草稿或输入正文。", "error");
      return;
    }
    set({ ...emptyCard(), cardLoading: true });
    try {
      const result = await call<StudioCardRenderResponse>("studio:render-card", {
        markdown: values.markdown,
        title: values.title,
        theme: get().theme,
        autoMedia: get().artwork === "auto",
        autoIllustration: get().artwork !== "plain",
      });
      if (seq !== cardRenderSeq || draftId !== useWorkshopStore.getState().selectedDraftId) return;
      const status = cardRenderStatus(result);
      set({ cardPages: result.pages, cardDraftId: draftId, cardLoading: false, cardError: null });
      setStatus("card-status", status.text, status.tone);
    } catch (error) {
      if (seq !== cardRenderSeq || draftId !== useWorkshopStore.getState().selectedDraftId) return;
      const message = errorText(error);
      set({ ...emptyCard(), cardError: message });
      setStatus("card-status", message, "error");
    }
  },

  async renderWechat() {
    clearTimeout(refresh);
    const seq = ++wechatRenderSeq;
    const draftId = useWorkshopStore.getState().selectedDraftId;
    const values = editorValues();
    if (values.markdown.trim().length === 0) {
      set({ ...emptyWechat(), wechatError: "请先选择草稿或输入正文。" });
      setStatus("wechat-status", "请先选择草稿或输入正文。", "error");
      return;
    }
    previewActive = true;
    set({ ...emptyWechat(), wechatLoading: true });
    try {
      const result = await call<StudioWechatRenderResponse>("studio:wechat-theme", wechatInput(get()));
      if (seq !== wechatRenderSeq || draftId !== useWorkshopStore.getState().selectedDraftId) return;
      const status = wechatSourceStatus(result);
      set({
        wechatHtml: result.html,
        wechatBlocks: result.blocks,
        wechatFootnotes: Array.isArray(result.footnotes) ? result.footnotes : [],
        wechatDraftId: draftId,
        wechatLoading: false,
        wechatError: null,
        presetId: result.presetId,
        layout: result.layout,
      });
      setStatus("wechat-status", status.text, status.tone);
    } catch (error) {
      if (seq !== wechatRenderSeq || draftId !== useWorkshopStore.getState().selectedDraftId) return;
      const message = errorText(error);
      set({ ...emptyWechat(), wechatError: message });
      setStatus("wechat-status", message, "error");
    }
  },

  async copyWechatSource() {
    if (!get().wechatHtml) await get().renderWechat();
    if (!get().wechatHtml) return;
    try {
      await navigator.clipboard.writeText(get().wechatHtml);
      setStatus("wechat-status", "已复制到剪贴板。", "ok");
    } catch {
      setStatus("wechat-status", "复制失败，请手动选择源码复制。", "error");
    }
  },

  async copyWechatRich() {
    if (!get().wechatHtml) await get().renderWechat();
    if (!get().wechatHtml) return;
    const revision = wechatRenderSeq;
    try {
      const result = await call<StudioCopyWechatResponse>("studio:copy-wechat", wechatInput(get()));
      if (revision !== wechatRenderSeq) return;
      const status = wechatCopyStatus(result.warnings);
      setStatus("wechat-status", status.text, status.tone);
    } catch (error) {
      setStatus("wechat-status", errorText(error), "error");
    }
  },

  exportCards(format) {
    return exportStudioCards(format, get().theme, get().scale, get().artwork, (exportPath) => set({ exportPath }));
  },
  revealExport() {
    return revealStudioExport(get().exportPath);
  },
  runGuardrail(platform) {
    return runStudioGuardrail(platform, (guardrail) => set({ guardrail }));
  },
  pushToDrafts(platform) {
    return pushStudioDraft(platform);
  },
  async pushBatch(platforms) {
    if (get().batchBusy) return;
    set({ batchBusy: true, batchResults: [] });
    try {
      await sendBatch(platforms, (batchResults) => set({ batchResults }));
    } finally {
      set({ batchBusy: false });
    }
  },
  copyCompliantTweet() {
    return copyStudioTweet();
  },
}));

useWorkshopStore.subscribe((next, prev) => {
  const switched = next.selectedDraftId !== prev.selectedDraftId;
  if (switched || next.editorContent !== prev.editorContent || next.editorTitle !== prev.editorTitle) {
    invalidatePreview(switched);
  }
});
