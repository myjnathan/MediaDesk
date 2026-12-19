import { sendBatch } from "./studio-batch.ts";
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
  StudioExportCardsResponse,
  StudioGuardrailResponse,
  StudioPushResponse,
  StudioWechatRenderResponse,
  XCopyCompliantTweetResponse,
} from "../../shared/ipc-studio-types.ts";
import type { IpcErrorCode } from "../../shared/ipc-channels.ts";
import { call, errorText } from "../ipc.ts";
import {
  cardRenderStatus,
  exportStatus,
  guardrailSummary,
  wechatCopyStatus,
  wechatSourceStatus,
} from "../domain/studio.ts";
import { useWorkspaceStore } from "./workspace-store.ts";
import { useWorkshopStore } from "./workshop-store.ts";
import { useMuseStore } from "./muse-store.ts";
import { platformLabel } from "../domain/labels.ts";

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

interface StudioState {
  theme: StudioTheme;
  scale: 1 | 2;
  cardPages: StudioCardPageView[];
  wechatHtml: string;
  wechatBlocks: MarkdownBlock[];
  wechatFootnotes: LinkFootnote[];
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
  setPreset(presetId: LayoutPresetId): void;
  setLayout(patch: Partial<LayoutSettings>): void;
  setFootnotes(value: boolean): void;
  syncLayoutForDraft(draftId: string | null): void;
  renderCard(): Promise<void>;
  renderWechat(): Promise<void>;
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
const emptyWechat = () => ({ wechatHtml: "", wechatBlocks: [], wechatFootnotes: [] });

function invalidatePreview(switched: boolean): void {
  ++wechatRenderSeq;
  clearTimeout(refresh);
  if (switched) {
    previewActive = false;
    useStudioStore.setState({ batchResults: [] });
    setStatus("push-batch-status", "");
  }
  ++cardRenderSeq;
  useStudioStore.setState({ ...emptyWechat(), cardPages: [] });
  setStatus("card-status", "");
  const update = previewActive && editorValues().markdown.trim().length > 0;
  setStatus("wechat-status", update ? "正在更新排版…" : "");
  if (update) refresh = setTimeout(() => void useStudioStore.getState().renderWechat(), 300);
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
  theme: "apple",
  scale: 1,
  cardPages: [],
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
  setPreset(presetId) {
    set({ presetId });
    persistDraftLayout(set, presetId, get().layout);
    void get().renderWechat();
  },
  setLayout(patch) {
    const current = get().layout;
    const layout = { ...current, ...patch };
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

  async renderCard() {
    const seq = ++cardRenderSeq;
    set({ cardPages: [] });
    const values = editorValues();
    if (values.markdown.trim().length === 0) {
      setStatus("card-status", "请先选择草稿或输入正文。", "error");
      return;
    }
    try {
      const result = await call<StudioCardRenderResponse>("studio:render-card", {
        markdown: values.markdown,
        title: values.title,
        theme: get().theme,
      });
      if (seq !== cardRenderSeq) return;
      const status = cardRenderStatus(result);
      set({ cardPages: result.pages });
      setStatus("card-status", status.text, status.tone);
    } catch (error) {
      if (seq !== cardRenderSeq) return;
      setStatus("card-status", errorText(error), "error");
    }
  },

  async renderWechat() {
    clearTimeout(refresh);
    const seq = ++wechatRenderSeq;
    set(emptyWechat());
    const values = editorValues();
    if (values.markdown.trim().length === 0) {
      setStatus("wechat-status", "请先选择草稿或输入正文。", "error");
      return;
    }
    previewActive = true;
    try {
      const result = await call<StudioWechatRenderResponse>("studio:wechat-theme", wechatInput(get()));
      if (seq !== wechatRenderSeq) return;
      const status = wechatSourceStatus(result);
      set({
        wechatHtml: result.html,
        wechatBlocks: result.blocks,
        wechatFootnotes: Array.isArray(result.footnotes) ? result.footnotes : [],
        presetId: result.presetId,
        layout: result.layout,
      });
      setStatus("wechat-status", status.text, status.tone);
    } catch (error) {
      if (seq !== wechatRenderSeq) return;
      setStatus("wechat-status", errorText(error), "error");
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

  async exportCards(format) {
    const values = editorValues();
    if (values.markdown.trim().length === 0) {
      setStatus("export-status", "请先选择草稿或输入正文。", "error");
      return;
    }
    try {
      setStatus("export-status", "正在导出…", "");
      const result = await call<StudioExportCardsResponse>("studio:export-cards", {
        markdown: values.markdown,
        title: values.title,
        theme: get().theme,
        scale: get().scale,
        format,
      });
      const status = exportStatus(result);
      if (!result.cancelled) set({ exportPath: status.path });
      setStatus("export-status", status.text, status.tone);
      if (result.cancelled) return;
      useMuseStore.getState().dispatch({
        type: "editor-export",
        kind: format === "zip" ? "zip" : "card",
      });
    } catch (error) {
      setStatus("export-status", errorText(error), "error");
    }
  },

  async revealExport() {
    const path = get().exportPath;
    if (!path) return;
    try {
      await call("studio:reveal-export", { path });
    } catch (error) {
      setStatus("export-status", errorText(error), "error");
    }
  },

  async runGuardrail(platform) {
    const values = editorValues();
    try {
      const report = await call<StudioGuardrailResponse>("studio:guardrail", {
        markdown: values.markdown,
        title: values.title,
        platform,
      });
      const summary = guardrailSummary(report);
      set({ guardrail: report });
      setStatus("guardrail-summary", summary.text, summary.tone);
    } catch (error) {
      setStatus("guardrail-summary", errorText(error), "error");
    }
  },

  async pushToDrafts(platform) {
    const { selectedDraftId, editorDirty } = useWorkshopStore.getState();
    if (!selectedDraftId) {
      setStatus("push-status", "请先选择草稿。", "error");
      return;
    }
    if (editorDirty) {
      setStatus("push-status", "请先保存草稿。", "error");
      return;
    }
    try {
      const response = await call<StudioPushResponse>("studio:push-drafts", { draftId: selectedDraftId, platform });
      if (selectedDraftId !== useWorkshopStore.getState().selectedDraftId || platform !== useShellStore.getState().activePlatform) return;
      if (response.status === "copy_required") {
        setStatus("push-status", "请使用「复制 X 文本」，再到 X 确认。", "warn");
        return;
      }
      if (response.status !== "pushed" || !response.remoteDraftId?.trim()) {
        setStatus("push-status", `${platformLabel(platform)} 送达未确认，请先核对草稿箱，勿重复提交。`, "warn");
        return;
      }
      setStatus("push-status", `已推入草稿箱（未发布）：${platformLabel(platform)}。`, "ok");
      await useWorkspaceStore.getState().refreshSnapshot();
    } catch (error) {
      if (selectedDraftId === useWorkshopStore.getState().selectedDraftId && platform === useShellStore.getState().activePlatform) {
        setStatus("push-status", errorText(error), "error");
      }
    }
  },

  async pushBatch(platforms) {
    if (get().batchBusy) return;
    set({ batchBusy: true, batchResults: [] });
    try {
      await sendBatch(platforms, batchResults => set({ batchResults }));
    } finally {
      set({ batchBusy: false });
    }
  },

  async copyCompliantTweet() {
    const { selectedDraftId, editorDirty } = useWorkshopStore.getState();
    if (!selectedDraftId) {
      setStatus("tweet-status", "请先选择草稿。", "error");
      return;
    }
    if (editorDirty) {
      setStatus("tweet-status", "请先保存草稿。", "error");
      return;
    }
    try {
      const data = await call<XCopyCompliantTweetResponse>("x:copy-compliant-tweet", {
        draftId: selectedDraftId,
      });
      const warnings = Array.isArray(data.warnings) ? data.warnings : [];
      const suffix = warnings.length > 0 ? `（已处理 ${warnings.length} 条提醒）` : "";
      setStatus("tweet-status", `已复制合规文本并打开 X 发帖页（未发布）${suffix}。`, "ok");
    } catch (error) {
      setStatus("tweet-status", errorText(error), "error");
    }
  },
}));

useWorkshopStore.subscribe((next, prev) => {
  const switched = next.selectedDraftId !== prev.selectedDraftId;
  if (switched || next.editorContent !== prev.editorContent || next.editorTitle !== prev.editorTitle) {
    invalidatePreview(switched);
  }
});
