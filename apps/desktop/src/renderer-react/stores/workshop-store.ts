import { create } from "zustand";
import type { DraftCreateResponse } from "../../shared/ipc-workspace-types.ts";
import type { StudioEditResponse } from "../../shared/ipc-studio-types.ts";
import { call, errorText } from "../ipc.ts";
import {
  clearDraftSelection,
  markEditorSaved,
  selectDraft,
  setEditorContent,
  type DraftLike,
} from "../domain/editor.ts";
import { draftsOf, styleOf } from "../domain/snapshot.ts";
import { useWorkspaceStore } from "./workspace-store.ts";

interface WorkshopState {
  selectedDraftId: string | null;
  editorContent: string;
  editorTitle: string;
  editorDirty: boolean;
  canUndo: boolean;
  canRedo: boolean;
  subagentsCollapsed: boolean;
  styleOpen: boolean;
  styleDraft: string | null;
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
  submitChat(text: string): Promise<void>;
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

  async submitChat(text) {
    const trimmed = text.trim();
    if (trimmed.length === 0) return;
    const workspace = useWorkspaceStore.getState();
    workspace.appendChat({ role: "user", text: trimmed });
    const { selectedDraftId } = get();
    if (selectedDraftId) {
      try {
        const result = await call<StudioEditResponse>("studio:edit", {
          draftId: selectedDraftId,
          action: "rewrite",
          message: trimmed,
        });
        applyEditResult(result);
        setStatus("editor-status", "改稿已应用并保存。", "ok");
        workspace.appendChat({ role: "assistant", text: "已根据你的要求改写草稿。" });
        await workspace.refreshSnapshot();
      } catch (error) {
        workspace.appendChat({ role: "assistant", text: errorText(error) });
      }
      return;
    }
    try {
      await call("subagents:start", { type: "chat-reply", input: { message: trimmed } });
      await workspace.refreshSnapshot();
    } catch (error) {
      workspace.appendChat({ role: "assistant", text: errorText(error) });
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
}));
