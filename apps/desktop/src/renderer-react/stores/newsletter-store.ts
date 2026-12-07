import { create } from "zustand";
import type {
  StudioNewsletterExportResponse,
  StudioNewsletterPreviewResponse,
} from "../../shared/ipc-studio-types.ts";
import { call, errorText } from "../ipc.ts";
import { useWorkshopStore } from "./workshop-store.ts";
import { useWorkspaceStore } from "./workspace-store.ts";

export type NewsletterLayout = "desktop" | "mobile";

interface NewsletterState {
  open: boolean;
  subject: string;
  preheader: string;
  dark: boolean;
  layout: NewsletterLayout;
  preview: StudioNewsletterPreviewResponse | null;
  loading: boolean;
  exporting: boolean;
  exportedFiles: string[];
  openPanel(): void;
  close(): void;
  setSubject(value: string): void;
  setPreheader(value: string): void;
  setDark(value: boolean): void;
  setLayout(value: NewsletterLayout): void;
  refresh(): Promise<void>;
  exportEdition(): Promise<void>;
}

let requestSeq = 0;

function setStatus(text: string, tone = ""): void {
  useWorkspaceStore.getState().setStatus("newsletter-status", text, tone);
}

function themeOf(state: NewsletterState): "apple" | "ink" {
  return state.dark ? "ink" : "apple";
}

function payloadOf(state: NewsletterState, draftId: string): Record<string, unknown> {
  return {
    draftId,
    subject: state.subject,
    preheader: state.preheader,
    theme: themeOf(state),
  };
}

export const useNewsletterStore = create<NewsletterState>((set, get) => ({
  open: false,
  subject: "",
  preheader: "",
  dark: false,
  layout: "desktop",
  preview: null,
  loading: false,
  exporting: false,
  exportedFiles: [],

  openPanel() {
    set({ open: true });
    void get().refresh();
  },

  close() {
    set({ open: false });
  },

  setSubject(value) {
    set({ subject: value });
    void get().refresh();
  },

  setPreheader(value) {
    set({ preheader: value });
    void get().refresh();
  },

  setDark(value) {
    set({ dark: value });
    void get().refresh();
  },

  setLayout(value) {
    set({ layout: value });
  },

  async refresh() {
    const state = get();
    const draftId = useWorkshopStore.getState().selectedDraftId;
    if (!draftId) {
      setStatus("请先选择一篇草稿。", "error");
      return;
    }
    if (state.subject.trim().length === 0) {
      setStatus("请填写邮件主题。", "warn");
      return;
    }
    const seq = ++requestSeq;
    set({ loading: true });
    try {
      const preview = await call<StudioNewsletterPreviewResponse>(
        "studio:newsletter-preview",
        payloadOf(state, draftId),
      );
      if (seq !== requestSeq) return;
      set({ preview, loading: false });
      setStatus("已生成邮件通讯预览。", "ok");
    } catch (error) {
      if (seq !== requestSeq) return;
      set({ loading: false });
      setStatus(errorText(error), "error");
    }
  },

  async exportEdition() {
    const state = get();
    const draftId = useWorkshopStore.getState().selectedDraftId;
    if (!draftId) {
      setStatus("请先选择一篇草稿。", "error");
      return;
    }
    if (state.subject.trim().length === 0) {
      setStatus("请填写邮件主题。", "warn");
      return;
    }
    set({ exporting: true });
    try {
      const result = await call<StudioNewsletterExportResponse>(
        "studio:newsletter-export",
        payloadOf(state, draftId),
      );
      set({ exporting: false });
      if (result.cancelled) {
        setStatus("已取消导出。");
        return;
      }
      set({ exportedFiles: result.files });
      setStatus(`已导出 ${result.files.length} 个文件。`, "ok");
    } catch (error) {
      set({ exporting: false });
      setStatus(errorText(error), "error");
    }
  },
}));
