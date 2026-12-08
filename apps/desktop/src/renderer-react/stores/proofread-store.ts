import { create } from "zustand";
import type {
  ProofreadApplyResponse,
  ProofreadFinding,
  ProofreadIgnoreEntry,
  ProofreadIgnoreResponse,
  ProofreadScanResponse,
} from "../../shared/ipc-studio-types.ts";
import { call, errorText } from "../ipc.ts";
import { useWorkshopStore } from "./workshop-store.ts";
import { useWorkspaceStore } from "./workspace-store.ts";

interface ProofreadState {
  open: boolean;
  loading: boolean;
  applying: boolean;
  findings: ProofreadFinding[];
  total: number;
  ignored: ProofreadIgnoreEntry[];
  toggle(): void;
  close(): void;
  scan(): Promise<void>;
  apply(finding: ProofreadFinding): Promise<void>;
  ignore(finding: ProofreadFinding): Promise<void>;
}

let requestSeq = 0;

function setStatus(text: string, tone = ""): void {
  useWorkspaceStore.getState().setStatus("proofread-status", text, tone);
}

function applyScanResponse(set: (partial: Partial<ProofreadState>) => void, report: ProofreadScanResponse): void {
  set({
    findings: report.findings,
    total: report.total,
    ignored: report.ignored,
  });
}

function summaryText(total: number): string {
  return total === 0 ? "未发现错别字或易混词。" : `发现 ${total} 处疑似错别字。`;
}

function summaryTone(total: number): string {
  return total === 0 ? "ok" : "warn";
}

export const useProofreadStore = create<ProofreadState>((set, get) => ({
  open: false,
  loading: false,
  applying: false,
  findings: [],
  total: 0,
  ignored: [],

  toggle() {
    if (get().open) {
      set({ open: false });
      setStatus("", "");
      return;
    }
    set({ open: true });
    void get().scan();
  },

  close() {
    set({ open: false });
    setStatus("", "");
  },

  async scan() {
    const workshop = useWorkshopStore.getState();
    if (workshop.editorContent.trim().length === 0) {
      set({ findings: [], total: 0, ignored: [], loading: false });
      setStatus("请先输入草稿正文。", "error");
      return;
    }
    const seq = ++requestSeq;
    set({ loading: true });
    const draftId = workshop.selectedDraftId ?? undefined;
    try {
      const report = await call<ProofreadScanResponse>("studio:proofread-scan", {
        markdown: workshop.editorContent,
        draftId,
      });
      if (seq !== requestSeq) return;
      set({ loading: false });
      applyScanResponse(set, report);
      setStatus(summaryText(report.total), summaryTone(report.total));
    } catch (error) {
      if (seq !== requestSeq) return;
      set({ loading: false });
      setStatus(errorText(error), "error");
    }
  },

  async apply(finding) {
    const workshop = useWorkshopStore.getState();
    if (!workshop.selectedDraftId) {
      setStatus("请先打开一篇草稿。", "error");
      return;
    }
    set({ applying: true });
    try {
      const result = await call<ProofreadApplyResponse>("studio:proofread-apply", {
        draftId: workshop.selectedDraftId,
        markdown: workshop.editorContent,
        hunks: [
          {
            start: finding.start,
            end: finding.end,
            before: finding.before,
            suggestion: finding.suggestion,
          },
        ],
      });
      set({ applying: false });
      applyScanResponse(set, result.report);
      useWorkshopStore.setState({
        editorContent: result.content,
        editorTitle: result.title,
        editorDirty: false,
        canUndo: true,
      });
      await useWorkspaceStore.getState().refreshSnapshot();
      useWorkshopStore.setState((prev) => ({ saveEpoch: prev.saveEpoch + 1 }));
      setStatus(
        `${finding.before} → ${finding.suggestion}，剩余 ${result.report.total} 处。`,
        result.report.total === 0 ? "ok" : "warn",
      );
    } catch (error) {
      set({ applying: false });
      setStatus(errorText(error), "error");
    }
  },

  async ignore(finding) {
    const workshop = useWorkshopStore.getState();
    if (!workshop.selectedDraftId) {
      setStatus("请先打开一篇草稿。", "error");
      return;
    }
    try {
      const result = await call<ProofreadIgnoreResponse>("studio:proofread-ignore", {
        draftId: workshop.selectedDraftId,
        ruleId: finding.ruleId,
        term: finding.before,
        ignored: true,
      });
      set({ ignored: result.ignored });
      await get().scan();
    } catch (error) {
      setStatus(errorText(error), "error");
    }
  },
}));
