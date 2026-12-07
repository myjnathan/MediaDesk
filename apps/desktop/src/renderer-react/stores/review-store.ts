import { create } from "zustand";
import type { DraftCreateResponse } from "../../shared/ipc-workspace-types.ts";
import type {
  ReviewDailyResponse,
  ReviewGrade,
  ReviewGradeResponse,
  ReviewPassage,
  ReviewSavePassageRequest,
  ReviewSavePassageResponse,
} from "../../shared/ipc-review-types.ts";
import { call, errorText } from "../ipc.ts";
import { useShellStore } from "../app-state.ts";
import { useWorkspaceStore } from "./workspace-store.ts";
import { useWorkshopStore } from "./workshop-store.ts";

export interface SavePassageInput {
  draftId: string | null;
  markdown: string;
  start: number;
  end: number;
  title?: string;
}

interface ReviewState {
  daily: ReviewPassage[];
  loading: boolean;
  loadDaily(): Promise<void>;
  savePassage(input: SavePassageInput): Promise<boolean>;
  grade(id: string, action: ReviewGrade): Promise<void>;
  repurpose(passage: ReviewPassage): Promise<void>;
}

function setStatus(key: string, text: string, tone = ""): void {
  useWorkspaceStore.getState().setStatus(key, text, tone);
}

export const useReviewStore = create<ReviewState>((set, get) => ({
  daily: [],
  loading: false,

  async loadDaily() {
    set({ loading: true });
    try {
      const data = await call<ReviewDailyResponse>("review:daily");
      set({ daily: Array.isArray(data?.items) ? data.items : [], loading: false });
    } catch (error) {
      set({ loading: false });
      setStatus("review-status", errorText(error), "error");
    }
  },

  async savePassage(input) {
    if (!input.draftId) {
      setStatus("review-save-status", "请先选择一篇草稿。", "error");
      return false;
    }
    const payload: ReviewSavePassageRequest = {
      draftId: input.draftId,
      markdown: input.markdown,
      start: input.start,
      end: input.end,
    };
    if (typeof input.title === "string") payload.title = input.title;
    try {
      await call<ReviewSavePassageResponse>("review:save-passage", payload);
      await get().loadDaily();
      setStatus(
        "review-save-status",
        `已存为回顾素材，今日回顾 ${get().daily.length} 条。`,
        "ok",
      );
      return true;
    } catch (error) {
      setStatus("review-save-status", errorText(error), "error");
      return false;
    }
  },

  async grade(id, action) {
    try {
      await call<ReviewGradeResponse>("review:grade", { id, action });
      await get().loadDaily();
      const message =
        action === "keep"
          ? "已保留，明天再回顾。"
          : action === "master"
            ? "已掌握，移出每日回顾。"
            : "已丢开，不再出现。";
      setStatus("review-status", message, "ok");
    } catch (error) {
      setStatus("review-status", errorText(error), "error");
    }
  },

  async repurpose(passage) {
    const title = `接着写 · ${passage.draftTitle || "回顾素材"}`;
    try {
      const data = await call<DraftCreateResponse>("drafts:create", {
        title,
        markdown: passage.text,
      });
      await useWorkspaceStore.getState().refreshSnapshot();
      if (data?.draft) useWorkshopStore.getState().chooseDraft(data.draft);
      useShellStore.getState().setActiveTab("workshop");
      setStatus("review-status", "已新建续写草稿。", "ok");
    } catch (error) {
      setStatus("review-status", errorText(error), "error");
    }
  },
}));
