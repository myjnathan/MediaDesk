import { create } from "zustand";
import type { DraftTargetPlatform } from "../../shared/ipc-contract.ts";
import type {
  FeedPlanView,
  ScheduleFeedPlanResponse,
  ScheduleFeedReorderResponse,
} from "../../shared/ipc-schedule-types.ts";
import { call, errorText } from "../ipc.ts";
import { useScheduleStore } from "./schedule-store.ts";
import { useWorkspaceStore } from "./workspace-store.ts";

export const FEED_PLATFORM_OPTIONS: readonly DraftTargetPlatform[] = [
  "xiaohongshu",
  "x",
  "douyin",
  "wechat-mp",
];

interface FeedPlanState {
  platform: DraftTargetPlatform;
  plan: FeedPlanView | null;
  loading: boolean;
  coverPickerFor: string | null;
  setPlatform(platform: DraftTargetPlatform): void;
  load(): Promise<void>;
  reorder(orderedIds: string[]): Promise<boolean>;
  setCover(scheduleId: string, assetId: string | null): Promise<boolean>;
  toggleCoverPicker(scheduleId: string | null): void;
}

function setStatus(key: string, text: string, tone = ""): void {
  useWorkspaceStore.getState().setStatus(key, text, tone);
}

export const useFeedPlanStore = create<FeedPlanState>((set, get) => ({
  platform: "xiaohongshu",
  plan: null,
  loading: false,
  coverPickerFor: null,

  setPlatform(platform) {
    set({ platform, coverPickerFor: null });
    void get().load();
  },

  async load() {
    const { platform, loading } = get();
    if (loading) return;
    set({ loading: true });
    try {
      const data = await call<ScheduleFeedPlanResponse>("schedule:feed-plan", { platform });
      if (get().platform === platform) set({ plan: data.plan });
    } catch (error) {
      setStatus("feed-status-line", errorText(error), "error");
    } finally {
      set({ loading: false });
      if (get().platform !== platform) void get().load();
    }
  },

  async reorder(orderedIds) {
    const { platform } = get();
    try {
      const data = await call<ScheduleFeedReorderResponse>("schedule:feed-reorder", {
        platform,
        orderedIds,
      });
      set({ plan: data.plan });
      await useScheduleStore.getState().loadSchedule();
      setStatus("feed-status-line", "已交换排期顺序（仅调整本地计划时间）。", "ok");
      return true;
    } catch (error) {
      setStatus("feed-status-line", errorText(error), "error");
      return false;
    }
  },

  async setCover(scheduleId, assetId) {
    try {
      await call("schedule:feed-cover", { scheduleId, assetId });
      await get().load();
      setStatus(
        "feed-status-line",
        assetId === null ? "已恢复默认封面。" : "已更新封面。",
        "ok",
      );
      return true;
    } catch (error) {
      setStatus("feed-status-line", errorText(error), "error");
      return false;
    }
  },

  toggleCoverPicker(scheduleId) {
    set((state) => ({
      coverPickerFor: state.coverPickerFor === scheduleId ? null : scheduleId,
    }));
  },
}));
