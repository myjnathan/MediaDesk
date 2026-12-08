import { create } from "zustand";
import type {
  BulkImportColumnKey,
  BulkImportColumnMap,
  BulkImportPlan,
} from "../../shared/ipc-contract.ts";
import type {
  ScheduleBulkImportApplyResponse,
  ScheduleBulkImportPreviewResponse,
} from "../../shared/ipc-schedule-types.ts";
import { call, errorText } from "../ipc.ts";
import { useScheduleStore } from "./schedule-store.ts";
import { useWorkspaceStore } from "./workspace-store.ts";

const STATUS_KEY = "bulk-import-status-line";

type ColumnOverrides = Partial<Record<BulkImportColumnKey, string>>;

interface BulkImportState {
  text: string;
  timezone: string;
  autoQueue: boolean;
  updateExisting: boolean;
  overrides: ColumnOverrides;
  columns: BulkImportColumnMap | null;
  plan: BulkImportPlan | null;
  busy: boolean;
  setText(value: string): void;
  setTimezone(value: string): void;
  setAutoQueue(value: boolean): void;
  setUpdateExisting(value: boolean): void;
  setColumn(key: BulkImportColumnKey, header: string): void;
  preview(): Promise<void>;
  apply(): Promise<void>;
}

function setStatus(text: string, tone: string): void {
  useWorkspaceStore.getState().setStatus(STATUS_KEY, text, tone);
}

function overrideMap(overrides: ColumnOverrides): Partial<BulkImportColumnMap> | null {
  const entries = Object.entries(overrides).filter(
    ([, value]) => typeof value === "string" && value.trim().length > 0,
  );
  if (entries.length === 0) return null;
  return Object.fromEntries(entries) as Partial<BulkImportColumnMap>;
}

function summaryText(plan: BulkImportPlan): string {
  const summary = plan.summary;
  const parts = [`共 ${summary.total} 行`, `可导入 ${summary.importable}`];
  if (summary.duplicate > 0) parts.push(`重复 ${summary.duplicate}`);
  if (summary.queueFull > 0) parts.push(`队列已满 ${summary.queueFull}`);
  if (summary.error > 0) parts.push(`错误 ${summary.error}`);
  return `预览完成：${parts.join(" · ")}`;
}

function payloadOf(state: BulkImportState): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    text: state.text,
    timezone: state.timezone,
    autoQueue: state.autoQueue,
    updateExisting: state.updateExisting,
  };
  const columnMap = overrideMap(state.overrides);
  if (columnMap) payload.columnMap = columnMap;
  return payload;
}

export const useBulkImportStore = create<BulkImportState>((set, get) => ({
  text: "",
  timezone: "Asia/Shanghai",
  autoQueue: true,
  updateExisting: false,
  overrides: {},
  columns: null,
  plan: null,
  busy: false,

  setText(value) {
    set({ text: value });
  },
  setTimezone(value) {
    set({ timezone: value });
  },
  setAutoQueue(value) {
    set({ autoQueue: value });
  },
  setUpdateExisting(value) {
    set({ updateExisting: value });
  },
  setColumn(key, header) {
    set((state) => ({ overrides: { ...state.overrides, [key]: header } }));
  },

  async preview() {
    set({ busy: true });
    try {
      const data = await call<ScheduleBulkImportPreviewResponse>(
        "schedule:bulk-import-preview",
        payloadOf(get()),
      );
      set({ plan: data.plan ?? null, columns: data.columns ?? null });
      setStatus(data.plan ? summaryText(data.plan) : "没有可预览的行。", "ok");
    } catch (error) {
      set({ plan: null });
      setStatus(errorText(error), "error");
    } finally {
      set({ busy: false });
    }
  },

  async apply() {
    set({ busy: true });
    try {
      const data = await call<ScheduleBulkImportApplyResponse>(
        "schedule:bulk-import-apply",
        payloadOf(get()),
      );
      set({ plan: data.plan ?? null, columns: data.columns ?? null });
      const created = data.result?.created.length ?? 0;
      const updated = data.result?.updated.length ?? 0;
      const skipped = data.result?.skipped.length ?? 0;
      setStatus(
        `已导入 ${created} 条，更新 ${updated} 条，跳过 ${skipped} 条（仅写入本地排期，需人工 Draft-First）。`,
        "ok",
      );
      await Promise.all([
        useWorkspaceStore.getState().refreshSnapshot(),
        useScheduleStore.getState().loadSchedule(),
        useScheduleStore.getState().loadQueueState(),
      ]);
    } catch (error) {
      setStatus(errorText(error), "error");
    } finally {
      set({ busy: false });
    }
  },
}));
