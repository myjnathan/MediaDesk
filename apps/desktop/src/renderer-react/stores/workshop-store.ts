import { create } from "zustand";
import type { DraftCreateResponse } from "../../shared/ipc-workspace-types.ts";
import type {
  StudioApplyDiffRequest,
  StudioChatTurn,
  StudioDiffProposal,
  StudioEditResponse,
  StudioStyleCheckResponse,
  StyleFinding,
  StyleStats,
  OpeningHookReport,
} from "../../shared/ipc-studio-types.ts";
import { call, errorText } from "../ipc.ts";
import { clearDraftSelection, markEditorSaved, selectDraft, setEditorContent, type DraftLike } from "../domain/editor.ts";
import { draftsOf, styleOf } from "../domain/snapshot.ts";
import { createHistoryActions, type HistoryActions, type HistoryState } from "./workshop-history-slice.ts";
import { createAgentActions, errorChatMessage, isCliPrompt, type AgentChatActions, type AgentChatState, type ChatSubmitOptions } from "./workshop-agent-slice.ts";
import { useShellStore } from "../app-state.ts";
import { useGoalsStore } from "./goals-store.ts";
import { useWorkspaceStore } from "./workspace-store.ts";
import { useMuseStore } from "./muse-store.ts";

interface WorkshopState extends HistoryState, HistoryActions, AgentChatState, AgentChatActions {
  selectedDraftId: string | null;
  editorContent: string;
  editorTitle: string;
  editorDirty: boolean;
  canUndo: boolean;
  canRedo: boolean;
  subagentsCollapsed: boolean;
  styleOpen: boolean;
  styleDraft: string | null;
  pendingDiff: StudioDiffProposal | null;
  acceptedHunks: Record<string, boolean>;
  styleCheckOpen: boolean;
  styleFindings: StyleFinding[];
  styleStats: StyleStats | null;
  hookSummary: OpeningHookReport | null;
  saveEpoch: number;
  chooseDraft(draft: DraftLike): void;
  updateEditor(content: string, title?: string): void;
  closeEditor(): void;
  syncEditor(): void;
  submitEditorAction(action: "save" | "undo" | "redo"): Promise<void>;
  createDraft(): Promise<void>;
  toggleSubagents(): void;
  toggleStyle(): void;
  setStyleDraft(value: string): void;
  saveStyle(): Promise<void>;
  submitChat(text: string, options?: ChatSubmitOptions): Promise<void>;
  acceptHunk(id: string): void;
  rejectHunk(id: string): void;
  applyPendingDiff(): Promise<void>;
  discardPendingDiff(): void;
  runStyleCheck(): Promise<void>;
  cancelSubagent(id: string): Promise<void>;
}

function setStatus(key: string, text: string, tone = ""): void {
  useWorkspaceStore.getState().setStatus(key, text, tone);
}

function applyEditResult(response: StudioEditResponse): void {
  const current = useWorkshopStore.getState();
  const next = markEditorSaved(
    {
      selectedDraftId: current.selectedDraftId,
      editorContent: current.editorContent,
      editorTitle: current.editorTitle,
      editorDirty: current.editorDirty,
    },
    response,
  );
  useWorkshopStore.setState({
    editorContent: next.editorContent,
    editorTitle: next.editorTitle,
    editorDirty: next.editorDirty,
    canUndo: Boolean(response.canUndo),
    canRedo: Boolean(response.canRedo),
  });
}

export const useWorkshopStore = create<WorkshopState>((set, get) => ({
  selectedDraftId: null,
  editorContent: "",
  editorTitle: "",
  editorDirty: false,
  canUndo: false,
  canRedo: false,
  subagentsCollapsed: true,
  styleOpen: false,
  styleDraft: null,
  pendingDiff: null,
  acceptedHunks: {},
  styleCheckOpen: false,
  styleFindings: [],
  styleStats: null,
  hookSummary: null,
  saveEpoch: 0,
  historyOpen: false,
  historyVersions: [],
  historySelectedId: null,
  historyPreview: null,
  historyLoading: false,
  chatBusy: false,
  streamingText: "",
  activeToolName: null,

  chooseDraft(draft) {
    const next = selectDraft(
      {
        selectedDraftId: get().selectedDraftId,
        editorContent: get().editorContent,
        editorTitle: get().editorTitle,
        editorDirty: get().editorDirty,
      },
      draft,
    );
    set({
      selectedDraftId: next.selectedDraftId,
      editorContent: next.editorContent,
      editorTitle: next.editorTitle,
      editorDirty: next.editorDirty,
      canUndo: false,
      canRedo: false,
      pendingDiff: null,
      acceptedHunks: {},
      styleCheckOpen: false,
      styleFindings: [],
      styleStats: null,
      hookSummary: null,
      historySelectedId: null,
      historyPreview: null,
      historyVersions: [],
    });
    setStatus("editor-status", "", "");
    setStatus("push-status", "", "");
  },

  updateEditor(content, title) {
    const next = setEditorContent(
      {
        selectedDraftId: get().selectedDraftId,
        editorContent: get().editorContent,
        editorTitle: get().editorTitle,
        editorDirty: get().editorDirty,
      },
      content,
      title,
    );
    set({ editorContent: next.editorContent, editorTitle: next.editorTitle, editorDirty: next.editorDirty });
    setStatus("editor-status", "未保存", "warn");
    useMuseStore.getState().dispatch({ type: "editor-typing" });
  },

  closeEditor() {
    const next = clearDraftSelection({
      selectedDraftId: get().selectedDraftId,
      editorContent: get().editorContent,
      editorTitle: get().editorTitle,
      editorDirty: get().editorDirty,
    });
    set({
      selectedDraftId: next.selectedDraftId,
      editorContent: next.editorContent,
      editorTitle: next.editorTitle,
      editorDirty: next.editorDirty,
      canUndo: false,
      canRedo: false,
      pendingDiff: null,
      acceptedHunks: {},
      styleCheckOpen: false,
      styleFindings: [],
      styleStats: null,
      hookSummary: null,
      historySelectedId: null,
      historyPreview: null,
      historyVersions: [],
    });
    setStatus("editor-status", "", "");
  },

  syncEditor() {
    const selectedDraftId = get().selectedDraftId;
    if (!selectedDraftId || get().editorDirty) return;
    const draft = draftsOf(useWorkspaceStore.getState().snapshot).find((item) => item.id === selectedDraftId);
    if (!draft) {
      get().closeEditor();
      return;
    }
    set({
      editorContent: typeof draft.markdown === "string" ? draft.markdown : "",
      editorTitle: typeof draft.title === "string" ? draft.title : "",
    });
  },

  async submitEditorAction(action) {
    const { selectedDraftId, editorTitle, editorContent } = get();
    if (!selectedDraftId) return;
    const payload: Record<string, unknown> = { draftId: selectedDraftId, action };
    if (action === "save") {
      payload.title = editorTitle;
      payload.markdown = editorContent;
    }
    try {
      const result = await call<StudioEditResponse>("studio:edit", payload);
      applyEditResult(result);
      setStatus("editor-status", "已保存。", "ok");
      await useWorkspaceStore.getState().refreshSnapshot();
      set((state) => ({ saveEpoch: state.saveEpoch + 1 }));
      await useGoalsStore.getState().loadSummary();
    } catch (error) {
      setStatus("editor-status", errorText(error), "error");
    }
  },

  async createDraft() {
    try {
      const data = await call<DraftCreateResponse>("drafts:create", {});
      await useWorkspaceStore.getState().refreshSnapshot();
      if (data && data.draft) get().chooseDraft(data.draft);
      setStatus("draft-status-line", "已新建草稿。", "ok");
    } catch (error) {
      setStatus("draft-status-line", errorText(error), "error");
    }
  },

  toggleSubagents() {
    set((state) => ({ subagentsCollapsed: !state.subagentsCollapsed }));
  },

  toggleStyle() {
    set((state) => {
      if (state.styleOpen) return { styleOpen: false };
      const content = state.styleDraft ?? styleOf(useWorkspaceStore.getState().snapshot).content;
      return { styleOpen: true, styleDraft: content };
    });
  },

  setStyleDraft(value) {
    set({ styleDraft: value });
  },

  async saveStyle() {
    const content = get().styleDraft ?? styleOf(useWorkspaceStore.getState().snapshot).content;
    try {
      await call("style:save", { content });
      set({ styleDraft: null });
      setStatus("style-status", "已保存 STYLE.md。", "ok");
      await useWorkspaceStore.getState().refreshSnapshot();
    } catch (error) {
      setStatus("style-status", errorText(error), "error");
    }
  },

  async submitChat(text, options) {
    const trimmed = text.trim();
    if (trimmed.length === 0) return;
    const workspace = useWorkspaceStore.getState();
    const history: StudioChatTurn[] = workspace.messages
      .filter((message) => message.tone !== "error")
      .slice(-12)
      .map((message) => ({ role: message.role, content: message.text }));
    workspace.appendChat({ role: "user", text: options?.displayText ?? trimmed });
    const { selectedDraftId } = get();
    const activeTab = useShellStore.getState().activeTab;
    const allowStudio =
      Boolean(selectedDraftId) &&
      activeTab === "workshop" &&
      !isCliPrompt(trimmed) &&
      options?.forceAgent !== true;
    if (allowStudio && selectedDraftId) {
      set({ chatBusy: true });
      try {
        const result = await call<StudioEditResponse>("studio:edit", {
          draftId: selectedDraftId,
          action: "rewrite",
          message: trimmed,
          history,
        });
        const hunks = result.diff?.hunks ?? [];
        if (result.diff && hunks.length > 0) {
          const accepted: Record<string, boolean> = {};
          for (const hunk of hunks) accepted[hunk.id] = true;
          set({ pendingDiff: result.diff, acceptedHunks: accepted });
          const reply = result.reply ?? `已生成 ${hunks.length} 处段落修改建议。`;
          setStatus("editor-status", reply, "warn");
          workspace.appendChat({ role: "assistant", text: reply });
          return;
        }
        if (result.diff) {
          workspace.appendChat({
            role: "assistant",
            text: result.reply ?? "AI 未给出段落级修改，草稿保持不变。",
          });
          return;
        }
        applyEditResult(result);
        setStatus("editor-status", "改稿已应用并保存。", "ok");
        workspace.appendChat({ role: "assistant", text: result.reply ?? "已根据你的要求改写草稿。" });
        await workspace.refreshSnapshot();
      } catch (error) {
        workspace.appendChat(errorChatMessage(error));
      } finally {
        set({ chatBusy: false });
      }
      return;
    }
    await get().sendAgentChat(trimmed);
  },

  acceptHunk(id) {
    set((state) => ({ acceptedHunks: { ...state.acceptedHunks, [id]: true } }));
  },

  rejectHunk(id) {
    set((state) => ({ acceptedHunks: { ...state.acceptedHunks, [id]: false } }));
  },

  async applyPendingDiff() {
    const { pendingDiff, acceptedHunks, selectedDraftId } = get();
    const draftId = pendingDiff?.draftId ?? selectedDraftId;
    if (!pendingDiff || !draftId) return;
    const acceptedHunkIds = pendingDiff.hunks
      .filter((hunk) => acceptedHunks[hunk.id])
      .map((hunk) => hunk.id);
    if (acceptedHunkIds.length === 0) {
      setStatus("editor-status", "请至少接受一处修改。", "warn");
      return;
    }
    try {
      const payload: StudioApplyDiffRequest = {
        draftId,
        baseContent: pendingDiff.base,
        proposedContent: pendingDiff.proposed,
        acceptedHunkIds,
      };
      const result = await call<StudioEditResponse>("studio:apply-diff", payload);
      if (draftId === get().selectedDraftId) applyEditResult(result);
      set({ pendingDiff: null, acceptedHunks: {} });
      const reply = result.reply ?? "已应用段落修改。";
      setStatus("editor-status", reply, "ok");
      useMuseStore.getState().dispatch({ type: "diff-applied" });
      useWorkspaceStore.getState().appendChat({ role: "assistant", text: reply });
      await useWorkspaceStore.getState().refreshSnapshot();
    } catch (error) {
      setStatus("editor-status", errorText(error), "error");
      useWorkspaceStore.getState().appendChat({
        role: "assistant",
        text: errorText(error),
        tone: "error",
      });
    }
  },

  discardPendingDiff() {
    if (!get().pendingDiff) return;
    set({ pendingDiff: null, acceptedHunks: {} });
    setStatus("editor-status", "已放弃本次修改建议。", "");
    useWorkspaceStore.getState().appendChat({ role: "assistant", text: "已放弃本次修改建议。" });
  },

  async runStyleCheck() {
    const { editorContent } = get();
    if (editorContent.trim().length === 0) {
      setStatus("style-check-status", "请先输入草稿正文。", "error");
      return;
    }
    try {
      const result = await call<StudioStyleCheckResponse>("studio:style-check", {
        markdown: editorContent,
      });
      const count = result.findings.length;
      set({
        styleCheckOpen: true,
        styleFindings: result.findings,
        styleStats: result.stats, hookSummary: result.hookSummary ?? null,
      });
      setStatus(
        "style-check-status",
        count === 0 ? "未发现文风问题。" : `发现 ${count} 处文风提示。`,
        count === 0 ? "ok" : "warn",
      );
    } catch (error) {
      setStatus("style-check-status", errorText(error), "error");
    }
  },

  async cancelSubagent(id) {
    try {
      await call("subagents:cancel", { id });
      await useWorkspaceStore.getState().refreshSnapshot();
    } catch (error) {
      setStatus("status-line", errorText(error), "error");
    }
  },

  ...createHistoryActions<WorkshopState>(set, get),
  ...createAgentActions<WorkshopState>(set, get),
}));
