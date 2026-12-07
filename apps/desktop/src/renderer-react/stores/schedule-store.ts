import { create } from "zustand";
import type {
  DraftTargetPlatform,
  EvergreenEntry,
  PlatformSlotConfig,
  ScheduleItem,
  UpcomingSlot,
  WeeklySlot,
} from "../../shared/ipc-contract.ts";
import type {
  ScheduleEvergreenListResponse,
  ScheduleEvergreenRecycleResponse,
  ScheduleEvergreenRemoveResponse,
  ScheduleEvergreenSaveResponse,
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
  evergreenEntries: EvergreenEntry[];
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
  loadEvergreen(): Promise<void>;
  saveEvergreen(input: {
    draftId: string;
    platform: DraftTargetPlatform;
    intervalDays: number;
    enabled?: boolean;
  }): Promise<boolean>;
  removeEvergreen(input: { draftId: string; platform: DraftTargetPlatform }): Promise<boolean>;
  recycleEvergreen(platform: DraftTargetPlatform): Promise<boolean>;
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

function upsertEvergreen(entries: EvergreenEntry[], entry: EvergreenEntry): EvergreenEntry[] {
  const index = entries.findIndex(
    (candidate) => candidate.draftId === entry.draftId && candidate.platform === entry.platform,
  );
  if (index < 0) return [...entries, entry];
  const next = entries.slice();
  next[index] = entry;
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
  evergreenEntries: [],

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

  async loadEvergreen() {
    try {
      const data = await call<ScheduleEvergreenListResponse>("schedule:evergreen-list");
      set({
        evergreenEntries: data && Array.isArray(data.entries) ? data.entries : [],
      });
    } catch (error) {
      setStatus("evergreen-status-line", errorText(error), "error");
    }
  },

  async saveEvergreen(input) {
    try {
      const data = await call<ScheduleEvergreenSaveResponse>("schedule:evergreen-save", input);
      set((state) => ({
        evergreenEntries: upsertEvergreen(state.evergreenEntries, data.entry),
      }));
      setStatus("evergreen-status-line", "已加入常青库。", "ok");
      return true;
    } catch (error) {
      setStatus("evergreen-status-line", errorText(error), "error");
      return false;
    }
  },

  async removeEvergreen(input) {
    try {
      const data = await call<ScheduleEvergreenRemoveResponse>(
        "schedule:evergreen-remove",
        input,
      );
      set({ evergreenEntries: data && Array.isArray(data.entries) ? data.entries : [] });
      setStatus("evergreen-status-line", "已移出常青库。", "ok");
      return true;
    } catch (error) {
      setStatus("evergreen-status-line", errorText(error), "error");
      return false;
    }
  },

  async recycleEvergreen(platform) {
    try {
      const data = await call<ScheduleEvergreenRecycleResponse>("schedule:evergreen-recycle", {
        platform,
      });
      set({ evergreenEntries: data && Array.isArray(data.entries) ? data.entries : [] });
      const queued = data && Array.isArray(data.queued) ? data.queued.length : 0;
      if (queued === 0) {
        setStatus("evergreen-status-line", "暂无到期的常青草稿可补位。", "warn");
      } else {
        const tail = data.unfilled > 0 ? `，还有 ${data.unfilled} 篇待补位` : "";
        setStatus(
          "evergreen-status-line",
          `已回收 ${queued} 篇到开放时段${tail}（仅写入排期，仍需人工 Draft-First）。`,
          "ok",
        );
      }
      await get().loadSchedule();
      return true;
    } catch (error) {
      setStatus("evergreen-status-line", errorText(error), "error");
      return false;
    }
  },
}));
