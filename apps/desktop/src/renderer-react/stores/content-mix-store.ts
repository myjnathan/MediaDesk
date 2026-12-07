import { create } from "zustand";
import type {
  ContentMixFillResponse,
  ContentMixResponse,
  ContentMixSuggestResponse,
  DraftTargetPlatform,
  MixSuggestion,
  MixTarget,
  UpcomingSlot,
} from "../../shared/ipc-contract.ts";
import { call, errorText } from "../ipc.ts";
import { useWorkspaceStore } from "./workspace-store.ts";
import { useScheduleStore } from "./schedule-store.ts";

const CONTENT_MIX_STATUS_KEY = "content-mix-status-line";

export function defaultMixTargets(): MixTarget[] {
  return [
    { categoryId: "howto", label: "干货", share: 40 },
    { categoryId: "product", label: "产品", share: 30 },
    { categoryId: "daily", label: "日常", share: 20 },
    { categoryId: "engagement", label: "互动", share: 10 },
  ];
}

interface ContentMixState {
  platform: DraftTargetPlatform;
  windowDays: number;
  plan: MixTarget[];
  assignments: Record<string, string>;
  report: ContentMixResponse["report"] | null;
  suggestion: MixSuggestion | null;
  eligibleDraftIds: string[];
  openSlots: UpcomingSlot[];
  setPlatform(platform: DraftTargetPlatform): void;
  setWindowDays(windowDays: number): void;
  loadMix(): Promise<void>;
  saveTargets(targets: MixTarget[]): Promise<boolean>;
  assignCategory(draftId: string, categoryId: string | null): Promise<boolean>;
  requestSuggestion(): Promise<void>;
  fillGap(): Promise<boolean>;
}

function setStatus(text: string, tone = ""): void {
  useWorkspaceStore.getState().setStatus(CONTENT_MIX_STATUS_KEY, text, tone);
}

export const useContentMixStore = create<ContentMixState>((set, get) => ({
  platform: "xiaohongshu",
  windowDays: 7,
  plan: [],
  assignments: {},
  report: null,
  suggestion: null,
  eligibleDraftIds: [],
  openSlots: [],

  setPlatform(platform) {
    set({ platform, suggestion: null, eligibleDraftIds: [], openSlots: [] });
    void get().loadMix();
  },

  setWindowDays(windowDays) {
    set({ windowDays, suggestion: null, eligibleDraftIds: [], openSlots: [] });
    void get().loadMix();
  },

  async loadMix() {
    const { platform, windowDays } = get();
    try {
      const data = await call<ContentMixResponse>("schedule:content-mix-get", { platform, windowDays });
      set({
        plan: data.state.categories,
        assignments: data.state.assignments,
        report: data.report,
      });
    } catch (error) {
      setStatus(errorText(error), "error");
    }
  },

  async saveTargets(targets) {
    const { platform, windowDays } = get();
    try {
      const data = await call<ContentMixResponse>("schedule:content-mix-save", { platform, targets, windowDays });
      set({ plan: data.state.categories, assignments: data.state.assignments, report: data.report });
      setStatus("已保存内容配比目标。", "ok");
      return true;
    } catch (error) {
      setStatus(errorText(error), "error");
      return false;
    }
  },

  async assignCategory(draftId, categoryId) {
    const { platform, windowDays } = get();
    try {
      const data = await call<ContentMixResponse>("schedule:content-mix-assign", {
        platform,
        draftId,
        categoryId,
        windowDays,
      });
      set({ plan: data.state.categories, assignments: data.state.assignments, report: data.report });
      setStatus(categoryId ? "已标记草稿分类。" : "已清除草稿分类。", "ok");
      return true;
    } catch (error) {
      setStatus(errorText(error), "error");
      return false;
    }
  },

  async requestSuggestion() {
    const { platform, windowDays } = get();
    try {
      const data = await call<ContentMixSuggestResponse>("schedule:content-mix-suggest", {
        platform,
        windowDays,
      });
      set({
        plan: data.state.categories,
        assignments: data.state.assignments,
        report: data.report,
        suggestion: data.suggestion,
        eligibleDraftIds: data.eligibleDraftIds,
        openSlots: data.openSlots,
      });
      if (!data.suggestion) {
        setStatus("当前配比已接近目标，无需补位。", "ok");
      } else {
        setStatus(`建议补充「${data.suggestion.label}」，缺口 ${data.suggestion.gap}%。`, "ok");
      }
    } catch (error) {
      setStatus(errorText(error), "error");
    }
  },

  async fillGap() {
    const { platform, windowDays, suggestion } = get();
    if (!suggestion) {
      setStatus("请先生成补充建议。", "error");
      return false;
    }
    try {
      const data = await call<ContentMixFillResponse>("schedule:content-mix-fill", {
        platform,
        categoryId: suggestion.categoryId,
        windowDays,
      });
      set({
        plan: data.state.categories,
        assignments: data.state.assignments,
        report: data.report,
        suggestion: null,
        eligibleDraftIds: [],
        openSlots: [],
      });
      setStatus(
        `已为 ${data.queued.length} 篇草稿加入开放时段（仅写入排期，仍需人工 Draft-First 推送）。`,
        "ok",
      );
      await useScheduleStore.getState().loadSchedule();
      return true;
    } catch (error) {
      setStatus(errorText(error), "error");
      return false;
    }
  },
}));
