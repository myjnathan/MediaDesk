import type {
  StudioHistoryListRequest,
  StudioHistoryListResponse,
  StudioHistoryPreviewRequest,
  StudioHistoryPreviewResponse,
  StudioHistoryRestoreRequest,
  StudioHistoryRestoreResponse,
  StudioHistoryVersionView,
} from "../../shared/ipc-studio-types.ts";
import { call, errorText } from "../ipc.ts";
import { useWorkspaceStore } from "./workspace-store.ts";

export interface HistoryState {
  historyOpen: boolean;
  historyVersions: StudioHistoryVersionView[];
  historySelectedId: string | null;
  historyPreview: StudioHistoryPreviewResponse | null;
  historyLoading: boolean;
}

export interface HistoryActions {
  toggleHistory(): void;
  refreshHistory(): Promise<void>;
  selectHistoryVersion(snapshotId: string): Promise<void>;
  restoreHistoryVersion(): Promise<void>;
}

interface HistoryHostState extends HistoryState, HistoryActions {
  selectedDraftId: string | null;
  editorContent: string;
  editorTitle: string;
  editorDirty: boolean;
}

type HistorySet = (
  partial: Partial<HistoryHostState> | ((state: HistoryHostState) => Partial<HistoryHostState>),
) => void;

function setHistoryStatus(text: string, tone = ""): void {
  useWorkspaceStore.getState().setStatus("history-status", text, tone);
}

export function createHistoryActions<S extends HistoryHostState>(
  set: HistorySet,
  get: () => S,
): HistoryActions {
  return {
    toggleHistory() {
      const open = !get().historyOpen;
      set({
        historyOpen: open,
        historySelectedId: null,
        historyPreview: null,
        ...(open ? {} : { historyVersions: [] }),
      });
      if (open) void get().refreshHistory();
    },

    async refreshHistory() {
      const draftId = get().selectedDraftId;
      if (!draftId) return;
      const payload: StudioHistoryListRequest = { draftId };
      set({ historyLoading: true });
      try {
        const data = await call<StudioHistoryListResponse>("studio:history-list", payload);
        if (get().selectedDraftId !== draftId) return;
        set({
          historyVersions: data.versions,
          historySelectedId: null,
          historyPreview: null,
          historyLoading: false,
        });
      } catch (error) {
        set({ historyLoading: false });
        setHistoryStatus(errorText(error), "error");
      }
    },

    async selectHistoryVersion(snapshotId) {
      const draftId = get().selectedDraftId;
      if (!draftId) return;
      const payload: StudioHistoryPreviewRequest = { draftId, snapshotId };
      set({ historySelectedId: snapshotId });
      try {
        const preview = await call<StudioHistoryPreviewResponse>(
          "studio:history-preview",
          payload,
        );
        if (get().historySelectedId === snapshotId) {
          set({ historyPreview: preview });
          setHistoryStatus("已生成版本差异。", "ok");
        }
      } catch (error) {
        set({ historyPreview: null });
        setHistoryStatus(errorText(error), "error");
      }
    },

    async restoreHistoryVersion() {
      const { selectedDraftId, historySelectedId } = get();
      if (!selectedDraftId || !historySelectedId) return;
      const payload: StudioHistoryRestoreRequest = {
        draftId: selectedDraftId,
        snapshotId: historySelectedId,
      };
      set({ historyLoading: true });
      try {
        const data = await call<StudioHistoryRestoreResponse>(
          "studio:history-restore",
          payload,
        );
        if (get().selectedDraftId !== selectedDraftId) return;
        set({
          editorContent: data.content,
          editorTitle: data.title,
          editorDirty: false,
          historyVersions: data.versions,
          historySelectedId: null,
          historyPreview: null,
          historyLoading: false,
        });
        const message = data.status === "no-change" ? "当前草稿与该版本一致。" : "已恢复该版本。";
        setHistoryStatus(message, "ok");
        useWorkspaceStore.getState().setStatus("editor-status", message, "ok");
        await useWorkspaceStore.getState().refreshSnapshot();
      } catch (error) {
        set({ historyLoading: false });
        setHistoryStatus(errorText(error), "error");
        useWorkspaceStore.getState().setStatus("editor-status", errorText(error), "error");
      }
    },
  };
}
