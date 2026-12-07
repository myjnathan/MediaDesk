import { create } from "zustand";
import type {
  AnalyticsOverview,
  DraftTargetPlatform,
  WeeklySlot,
} from "../../shared/ipc-contract.ts";
import type {
  AnalyticsApplyBucketResponse,
  AnalyticsRecordPerformanceResponse,
} from "../../shared/ipc-analytics-types.ts";
import { call, errorText } from "../ipc.ts";
import { useWorkspaceStore } from "./workspace-store.ts";
import { useScheduleStore } from "./schedule-store.ts";

export interface RecordPerformanceArgs {
  itemId: string;
  views: number;
  likes: number;
  comments: number;
  saves: number;
}

export interface ApplyBucketArgs {
  platform: DraftTargetPlatform;
  timezone: string;
  slot: WeeklySlot;
}

interface AnalyticsState {
  overview: AnalyticsOverview | null;
  loading: boolean;
  loadOverview(): Promise<void>;
  recordPerformance(input: RecordPerformanceArgs): Promise<boolean>;
  applyBucket(input: ApplyBucketArgs): Promise<boolean>;
}

function setStatus(key: string, text: string, tone = ""): void {
  useWorkspaceStore.getState().setStatus(key, text, tone);
}

export const useAnalyticsStore = create<AnalyticsState>((set) => ({
  overview: null,
  loading: false,

  async loadOverview() {
    set({ loading: true });
    try {
      const overview = await call<AnalyticsOverview>("analytics:overview");
      set({ overview, loading: false });
    } catch (error) {
      set({ loading: false });
      setStatus("analytics-log-status", errorText(error), "error");
    }
  },

  async recordPerformance(input) {
    try {
      const data = await call<AnalyticsRecordPerformanceResponse>(
        "analytics:record-performance",
        input,
      );
      set({ overview: data.overview });
      setStatus("analytics-log-status", "已记录表现，本周复盘已更新。", "ok");
      return true;
    } catch (error) {
      setStatus("analytics-log-status", errorText(error), "error");
      return false;
    }
  },

  async applyBucket(input) {
    try {
      const data = await call<AnalyticsApplyBucketResponse>(
        "analytics:apply-bucket",
        input,
      );
      set({ overview: data.overview });
      await useScheduleStore.getState().loadQueueState();
      setStatus(
        "takeaway-status",
        "已采纳时段：仅更新队列配置，未创建或推送排期。",
        "ok",
      );
      return true;
    } catch (error) {
      setStatus("takeaway-status", errorText(error), "error");
      return false;
    }
  },
}));
