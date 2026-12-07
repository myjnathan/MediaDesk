import { create } from "zustand";
import {
  moveSection,
  type OutlineDocument,
  type StudioOutlineRequest,
  type StudioOutlineResponse,
} from "../../shared/ipc-studio-types.ts";
import { call, errorText } from "../ipc.ts";
import { useWorkspaceStore } from "./workspace-store.ts";
import { useWorkshopStore } from "./workshop-store.ts";

interface OutlineState {
  open: boolean;
  outline: OutlineDocument | null;
  loading: boolean;
  toggle(): void;
  close(): void;
  refresh(markdown: string): Promise<void>;
  move(from: number, to: number): void;
}

function setStatus(text: string, tone = ""): void {
  useWorkspaceStore.getState().setStatus("outline-status", text, tone);
}

let refreshSequence = 0;

export const useOutlineStore = create<OutlineState>((set, get) => ({
  open: false,
  outline: null,
  loading: false,

  toggle() {
    if (get().open) {
      set({ open: false, outline: null });
      return;
    }
    set({ open: true, outline: null });
  },

  close() {
    set({ open: false, outline: null });
  },

  async refresh(markdown) {
    const sequence = (refreshSequence += 1);
    set({ loading: true });
    try {
      const request: StudioOutlineRequest = { markdown };
      const outline = await call<StudioOutlineResponse>("studio:outline", request);
      if (sequence !== refreshSequence) return;
      set({ outline, loading: false });
    } catch (error) {
      if (sequence !== refreshSequence) return;
      set({ loading: false });
      setStatus(errorText(error), "error");
    }
  },

  // Reordering rewrites only the in-editor markdown through the same pure
  // moveSection the parser exposes, so the panel and the textarea cannot drift.
  move(from, to) {
    const markdown = useWorkshopStore.getState().editorContent;
    const result = moveSection(markdown, from, to);
    if (!result.ok) {
      setStatus(result.message, "error");
      return;
    }
    useWorkshopStore.getState().updateEditor(result.markdown);
    set({ outline: result.outline });
    setStatus("已重排章节。", "ok");
  },
}));
