import { create } from "zustand";
import type {
  DraftGroupField,
  DraftRow,
  DraftRowStatus,
  DraftSortField,
  DraftSortRule,
  DraftViewDefinition,
  DraftViewFilter,
  DraftViewGroup,
  LibraryQueueSelectionResponse,
  LibraryRowsResponse,
  LibraryViewDeleteResponse,
  LibraryViewListResponse,
  LibraryViewSaveResponse,
} from "../../shared/ipc-contract.ts";
import { call, errorText } from "../ipc.ts";
import { useScheduleStore } from "./schedule-store.ts";
import { useWorkspaceStore } from "./workspace-store.ts";

const STATUS_KEY = "draft-library-status-line";

const SKIP_LABELS: Record<string, string> = {
  unknown_draft: "草稿不存在",
  already_scheduled: "已在排期",
  already_pushed: "已推送",
  no_platform: "缺少目标平台",
  config_missing: "该平台未配置时段",
  queue_full: "队列已满",
  invalid_selection: "无法加入队列",
};

const FALLBACK_VIEW: DraftViewDefinition = {
  id: "builtin:all",
  name: "全部草稿",
  filter: {},
  sort: [{ field: "updatedAt", direction: "desc" }],
  groupBy: null,
};

function setStatus(text: string, tone = ""): void {
  useWorkspaceStore.getState().setStatus(STATUS_KEY, text, tone);
}

function pruneFilter(patch: Partial<DraftViewFilter>, base: DraftViewFilter): DraftViewFilter {
  const next: Record<string, unknown> = { ...base };
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined || value === null || value === "") delete next[key];
    else next[key] = value;
  }
  return next as DraftViewFilter;
}

interface DraftLibraryState {
  open: boolean;
  initialized: boolean;
  busy: boolean;
  activeViewId: string;
  filter: DraftViewFilter;
  sort: DraftSortRule[];
  groupBy: DraftGroupField | null;
  builtIns: DraftViewDefinition[];
  views: DraftViewDefinition[];
  rows: DraftRow[];
  groups: DraftViewGroup[];
  total: number;
  selected: string[];
  setOpen(open: boolean): void;
  ensureLoaded(): Promise<void>;
  loadViews(): Promise<void>;
  loadRows(): Promise<void>;
  applyView(view: DraftViewDefinition): Promise<void>;
  setFilter(patch: Partial<DraftViewFilter>): void;
  toggleSort(field: DraftSortField): void;
  setGroupBy(field: DraftGroupField | null): void;
  toggleSelected(draftId: string): void;
  selectAll(): void;
  clearSelected(): void;
  saveView(name: string): Promise<void>;
  deleteView(id: string): Promise<void>;
  queueSelection(): Promise<void>;
}

export const useDraftLibraryStore = create<DraftLibraryState>((set, get) => ({
  open: false,
  initialized: false,
  busy: false,
  activeViewId: FALLBACK_VIEW.id,
  filter: {},
  sort: [...FALLBACK_VIEW.sort],
  groupBy: null,
  builtIns: [],
  views: [],
  rows: [],
  groups: [],
  total: 0,
  selected: [],

  setOpen(open) {
    set({ open });
  },

  async ensureLoaded() {
    await get().loadViews();
    if (!get().initialized) {
      set({ initialized: true });
      const all = get().builtIns.find((view) => view.id === "builtin:all") ?? FALLBACK_VIEW;
      await get().applyView(all);
      return;
    }
    await get().loadRows();
  },

  async loadViews() {
    try {
      const data = await call<LibraryViewListResponse>("library:view-list");
      set({
        builtIns: Array.isArray(data.builtIns) ? data.builtIns : [],
        views: Array.isArray(data.views) ? data.views : [],
      });
    } catch (error) {
      setStatus(errorText(error), "error");
    }
  },

  async loadRows() {
    set({ busy: true });
    try {
      const data = await call<LibraryRowsResponse>("library:rows", {
        viewId: get().activeViewId,
        filter: get().filter,
        sort: get().sort,
        groupBy: get().groupBy,
      });
      const rows = Array.isArray(data.rows) ? data.rows : [];
      const visible = new Set(rows.map((row) => row.draftId));
      set((state) => ({
        rows,
        groups: Array.isArray(data.groups) ? data.groups : [],
        total: typeof data.total === "number" ? data.total : rows.length,
        selected: state.selected.filter((id) => visible.has(id)),
        busy: false,
      }));
    } catch (error) {
      set({ busy: false });
      setStatus(errorText(error), "error");
    }
  },

  async applyView(view) {
    set({
      activeViewId: view.id,
      filter: { ...view.filter },
      sort: view.sort.map((rule) => ({ ...rule })),
      groupBy: view.groupBy,
      selected: [],
    });
    await get().loadRows();
  },

  setFilter(patch) {
    set({ filter: pruneFilter(patch, get().filter) });
    void get().loadRows();
  },

  toggleSort(field) {
    const head = get().sort[0];
    const direction: DraftSortRule["direction"] =
      head && head.field === field
        ? head.direction === "asc"
          ? "desc"
          : "asc"
        : field === "title"
          ? "asc"
          : "desc";
    set({ sort: [{ field, direction }] });
    void get().loadRows();
  },

  setGroupBy(field) {
    set({ groupBy: field });
    void get().loadRows();
  },

  toggleSelected(draftId) {
    set((state) => ({
      selected: state.selected.includes(draftId)
        ? state.selected.filter((id) => id !== draftId)
        : [...state.selected, draftId],
    }));
  },

  selectAll() {
    set({ selected: get().rows.map((row) => row.draftId) });
  },

  clearSelected() {
    set({ selected: [] });
  },

  async saveView(name) {
    const trimmed = name.trim();
    if (trimmed.length === 0) {
      setStatus("请输入视图名称。", "error");
      return;
    }
    try {
      const data = await call<LibraryViewSaveResponse>("library:view-save", {
        name: trimmed,
        filter: get().filter,
        sort: get().sort,
        groupBy: get().groupBy,
      });
      set({
        views: Array.isArray(data.views) ? data.views : [],
        activeViewId: data.view.id,
      });
      setStatus(`已保存视图「${data.view.name}」。`, "ok");
    } catch (error) {
      setStatus(errorText(error), "error");
    }
  },

  async deleteView(id) {
    try {
      const data = await call<LibraryViewDeleteResponse>("library:view-delete", { id });
      set({ views: Array.isArray(data.views) ? data.views : [] });
      if (get().activeViewId === id) {
        const all = get().builtIns.find((view) => view.id === "builtin:all") ?? FALLBACK_VIEW;
        await get().applyView(all);
      }
      setStatus("已删除视图。", "ok");
    } catch (error) {
      setStatus(errorText(error), "error");
    }
  },

  async queueSelection() {
    const ids = get().selected;
    if (ids.length === 0) {
      setStatus("请先选择要加入队列的草稿。", "error");
      return;
    }
    set({ busy: true });
    try {
      const data = await call<LibraryQueueSelectionResponse>("library:queue-selection", {
        draftIds: ids,
      });
      set({ selected: [] });
      if (data.scheduled > 0) {
        const tail = data.skipped > 0 ? `，跳过 ${data.skipped} 篇` : "";
        setStatus(
          `已加入排期队列 ${data.scheduled} 篇${tail}（仅写入排期，仍需人工 Draft-First 推送）。`,
          data.skipped > 0 ? "warn" : "ok",
        );
      } else {
        const first = data.entries.find((entry) => !entry.queued);
        const reason = first?.skipReason ? (SKIP_LABELS[first.skipReason] ?? first.skipReason) : "无可排期草稿";
        setStatus(`没有草稿加入队列：${reason}。`, "warn");
      }
      await Promise.all([get().loadRows(), useScheduleStore.getState().loadSchedule()]);
    } catch (error) {
      set({ busy: false });
      setStatus(errorText(error), "error");
    }
  },
}));

export function libraryStatusLabel(status: DraftRowStatus): string {
  if (status === "scheduled") return "已排期";
  if (status === "pushed") return "已推送";
  return "待排期";
}
