import { create } from "zustand";
import type {
  DraftTargetPlatform,
  PlatformSlotConfig,
  ScheduleItem,
  UpcomingSlot,
  WeeklySlot,
} from "../../shared/ipc-contract.ts";
import type {
  ScheduleListResponse,
  ScheduleQueueNextResponse,
  ScheduleQueueSaveResponse,
  ScheduleQueueStateResponse,
} from "../../shared/ipc-schedule-types.ts";
import { call, errorText } from "../ipc.ts";
import { useWorkspaceStore } from "./workspace-store.ts";

export type ScheduleView = "week" | "list";

const CATCH_UP_POLL_MS = 5_000;
let catchUpTimer: ReturnType<typeof setInterval> | null = null;

interface ScheduleState {
  items: ScheduleItem[];
  scan: ScheduleListResponse["scan"] | null;
  view: ScheduleView;
  anchor: string;
  queueConfigs: PlatformSlotConfig[];
  queuePreviews: Record<string, UpcomingSlot[]>;
  setView(view: ScheduleView): void;
  shiftWeek(days: number): void;
  loadSchedule(): Promise<void>;
  startPolling(): void;
  stopPolling(): void;
  createSchedule(input: {
    draftId: string;
    platform: DraftTargetPlatform;
    plannedAt: string | null;
  }): Promise<void>;
  reschedule(id: string, plannedAt: string): Promise<void>;
  complete(id: string): Promise<void>;
  loadQueueState(): Promise<void>;
  saveQueueConfig(input: {
    platform: DraftTargetPlatform;
    timezone: string;
    slots: WeeklySlot[];
  }): Promise<boolean>;
  queueNextSlot(input: { draftId: string; platform: DraftTargetPlatform }): Promise<boolean>;
}

function setStatus(key: string, text: string, tone = ""): void {
  useWorkspaceStore.getState().setStatus(key, text, tone);
}

function upsertConfig(
  configs: PlatformSlotConfig[],
  config: PlatformSlotConfig,
): PlatformSlotConfig[] {
  const index = configs.findIndex((entry) => entry.platform === config.platform);
  if (index < 0) return [...configs, config];
  const next = configs.slice();
  next[index] = config;
  return next;
}

function previewMap(data: ScheduleQueueStateResponse | null): Record<string, UpcomingSlot[]> {
  if (!data || typeof data.previews !== "object" || data.previews === null) return {};
  return data.previews;
}

export const useScheduleStore = create<ScheduleState>((set, get) => ({
  items: [],
  scan: null,
  view: "week",
  anchor: new Date().toISOString(),
  queueConfigs: [],
  queuePreviews: {},

  setView(view) {
    set({ view });
  },

  shiftWeek(days) {
    const parsed = new Date(get().anchor);
    const base = Number.isNaN(parsed.getTime()) ? new Date() : parsed;
    set({ anchor: new Date(base.getFullYear(), base.getMonth(), base.getDate() + days).toISOString() });
  },

  async loadSchedule() {
    try {
      const data = await call<ScheduleListResponse>("schedule:list");
      set({
        items: data && Array.isArray(data.items) ? data.items : [],
        scan: data && data.scan && typeof data.scan === "object" ? data.scan : null,
      });
    } catch (error) {
      setStatus("schedule-status-line", errorText(error), "error");
    }
  },

  startPolling() {
    if (catchUpTimer !== null) return;
    catchUpTimer = setInterval(() => {
      void get().loadSchedule();
    }, CATCH_UP_POLL_MS);
  },

  stopPolling() {
    if (catchUpTimer === null) return;
    clearInterval(catchUpTimer);
    catchUpTimer = null;
  },

  async createSchedule(input) {
    try {
      await call("schedule:create", input);
      setStatus(
        "schedule-status-line",
        input.plannedAt ? "已创建定时排期（仅提醒，不自动发布）。" : "已保存为排期草稿。",
        "ok",
      );
      await get().loadSchedule();
    } catch (error) {
      setStatus("schedule-status-line", errorText(error), "error");
    }
  },

  async reschedule(id, plannedAt) {
    try {
      await call("schedule:reschedule", { id, plannedAt });
      setStatus("schedule-status-line", "已更新计划时间。", "ok");
      await get().loadSchedule();
    } catch (error) {
      setStatus("schedule-status-line", errorText(error), "error");
    }
  },

  async complete(id) {
    try {
      await call("schedule:complete", { id });
      setStatus("schedule-status-line", "已标记完成。", "ok");
      await get().loadSchedule();
    } catch (error) {
      setStatus("schedule-status-line", errorText(error), "error");
    }
  },

  async loadQueueState() {
    try {
      const data = await call<ScheduleQueueStateResponse>("schedule:queue-state");
      set({
        queueConfigs: data && Array.isArray(data.configs) ? data.configs : [],
        queuePreviews: previewMap(data),
      });
    } catch (error) {
      setStatus("queue-status-line", errorText(error), "error");
    }
  },

  async saveQueueConfig(input) {
    try {
      const data = await call<ScheduleQueueSaveResponse>("schedule:queue-save", input);
      set((state) => ({
        queueConfigs: upsertConfig(state.queueConfigs, data.config),
        queuePreviews: {
          ...state.queuePreviews,
          [input.platform]: Array.isArray(data.preview) ? data.preview : [],
        },
      }));
      setStatus("queue-status-line", "已保存该平台的每周时段。", "ok");
      return true;
    } catch (error) {
      setStatus("queue-status-line", errorText(error), "error");
      return false;
    }
  },

  async queueNextSlot(input) {
    try {
      const data = await call<ScheduleQueueNextResponse>("schedule:queue-next-slot", input);
      set((state) => ({
        queuePreviews: {
          ...state.queuePreviews,
          [input.platform]: Array.isArray(data.preview) ? data.preview : [],
        },
      }));
      setStatus(
        "queue-status-line",
        "已加入队列（仅写入排期，仍需人工 Draft-First 推送）。",
        "ok",
      );
      await get().loadSchedule();
      return true;
    } catch (error) {
      setStatus("queue-status-line", errorText(error), "error");
      return false;
    }
  },
}));
