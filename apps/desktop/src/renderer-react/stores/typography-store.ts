import { create } from "zustand";
import type {
  StudioTypographyApplyResponse,
  StudioTypographyCheckResponse,
  TypographyRuleId,
} from "../../shared/ipc-studio-types.ts";
import { call, errorText } from "../ipc.ts";
import { useWorkspaceStore } from "./workspace-store.ts";
import { useWorkshopStore } from "./workshop-store.ts";

type EnabledRules = Partial<Record<TypographyRuleId, boolean>>;

interface TypographyState {
  open: boolean;
  loading: boolean;
  report: StudioTypographyCheckResponse | null;
  enabled: EnabledRules;
  accepted: Record<string, boolean>;
  toggle(): void;
  setRule(id: TypographyRuleId, value: boolean): Promise<void>;
  runCheck(): Promise<void>;
  toggleHunk(id: string): void;
  applySelected(): Promise<void>;
}

let requestSeq = 0;

function setStatus(text: string, tone = ""): void {
  useWorkspaceStore.getState().setStatus("typography-status", text, tone);
}

export const useTypographyStore = create<TypographyState>((set, get) => ({
  open: false,
  loading: false,
  report: null,
  enabled: {},
  accepted: {},

  toggle() {
    if (get().open) {
      set({ open: false });
      setStatus("", "");
      return;
    }
    set({ open: true });
    void get().runCheck();
  },

  async setRule(id, value) {
    set((state) => ({ enabled: { ...state.enabled, [id]: value } }));
    if (get().open) await get().runCheck();
  },

  async runCheck() {
    const content = useWorkshopStore.getState().editorContent;
    if (content.trim().length === 0) {
      setStatus("请先输入草稿正文。", "error");
      return;
    }
    const seq = ++requestSeq;
    set({ loading: true });
    try {
      const report = await call<StudioTypographyCheckResponse>("studio:typography-check", {
        markdown: content,
        enabled: get().enabled,
      });
      if (seq !== requestSeq) return;
      const accepted: Record<string, boolean> = {};
      for (const hunk of report.hunks) accepted[hunk.id] = true;
      set({ report, accepted, loading: false });
      const count = report.hunks.length;
      setStatus(
        count === 0 ? "未发现需要规范的排版。" : `发现 ${count} 处排版建议。`,
        count === 0 ? "ok" : "warn",
      );
    } catch (error) {
      if (seq !== requestSeq) return;
      set({ loading: false });
      setStatus(errorText(error), "error");
    }
  },

  toggleHunk(id) {
    set((state) => ({ accepted: { ...state.accepted, [id]: state.accepted[id] === false } }));
  },

  async applySelected() {
    const { report, accepted, enabled } = get();
    const workshop = useWorkshopStore.getState();
    if (!report || !workshop.selectedDraftId) return;
    if (report.before !== workshop.editorContent) {
      setStatus("正文已变化，请重新检查后再应用。", "warn");
      return;
    }
    const acceptedHunkIds = report.hunks
      .filter((hunk) => accepted[hunk.id] !== false)
      .map((hunk) => hunk.id);
    if (acceptedHunkIds.length === 0) {
      setStatus("请至少选择一处修改。", "warn");
      return;
    }
    try {
      const result = await call<StudioTypographyApplyResponse>("studio:typography-apply", {
        draftId: workshop.selectedDraftId,
        markdown: report.before,
        acceptedHunkIds,
        enabled,
        title: workshop.editorTitle,
      });
      set({ report: null, accepted: {}, open: false });
      useWorkshopStore.setState({
        editorContent: result.content,
        editorTitle: result.title,
        editorDirty: false,
        canUndo: true,
      });
      setStatus(`已应用 ${result.applied} 处排版修改。`, "ok");
      await useWorkspaceStore.getState().refreshSnapshot();
      useWorkshopStore.setState((state) => ({ saveEpoch: state.saveEpoch + 1 }));
    } catch (error) {
      setStatus(errorText(error), "error");
    }
  },
}));
