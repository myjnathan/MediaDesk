import { create } from "zustand";
import type {
  BulkColumnMap,
  BulkRatio,
  StudioBulkExportResponse,
  StudioBulkPreviewResponse,
} from "../../shared/ipc-contract.ts";
import { BULK_COLUMN_FIELDS, parseBulkCsv } from "../../shared/ipc-contract.ts";
import type { StudioTheme } from "../../shared/ipc-contract.ts";
import { call, errorText } from "../ipc.ts";
import { useMediaStore } from "./media-store.ts";
import { useWorkspaceStore } from "./workspace-store.ts";

interface BulkCreateState {
  open: boolean;
  csv: string;
  headers: string[];
  map: BulkColumnMap;
  ratio: BulkRatio;
  theme: StudioTheme;
  preview: StudioBulkPreviewResponse | null;
  loading: boolean;
  exporting: boolean;
  lastZipPath: string;
  savedCount: number;
  openPanel(): void;
  close(): void;
  setCsv(csv: string): void;
  setColumn(field: keyof BulkColumnMap, header: string): void;
  setRatio(value: BulkRatio): void;
  setTheme(value: StudioTheme): void;
  runPreview(): Promise<void>;
  exportZip(): Promise<void>;
  saveToLibrary(): Promise<void>;
}

const DEFAULT_MAP = {
  title: "标题",
  body: "正文",
  byline: "署名",
} satisfies Required<BulkColumnMap>;

let requestSeq = 0;

function setStatus(text: string, tone = ""): void {
  useWorkspaceStore.getState().setStatus("bulk-status", text, tone);
}

function defaultMapFor(headers: string[]): BulkColumnMap {
  const at = (index: number): string => headers[index] ?? "";
  const title = headers.includes(DEFAULT_MAP.title) ? DEFAULT_MAP.title : at(0);
  const body = headers.includes(DEFAULT_MAP.body) ? DEFAULT_MAP.body : (at(1) || at(0));
  const byline = headers.includes(DEFAULT_MAP.byline) ? DEFAULT_MAP.byline : at(2);
  const map: BulkColumnMap = { title, body };
  if (byline.length > 0) map.byline = byline;
  return map;
}

function requestFor(state: BulkCreateState): Record<string, unknown> {
  const map: BulkColumnMap = { title: state.map.title, body: state.map.body };
  if (state.map.byline && state.map.byline.length > 0) map.byline = state.map.byline;
  return { csv: state.csv, map, ratio: state.ratio, theme: state.theme };
}

export const useBulkCreateStore = create<BulkCreateState>((set, get) => ({
  open: false,
  csv: "",
  headers: [],
  map: DEFAULT_MAP,
  ratio: "3:4",
  theme: "apple",
  preview: null,
  loading: false,
  exporting: false,
  lastZipPath: "",
  savedCount: 0,

  openPanel() {
    set({ open: true });
  },

  close() {
    set({ open: false });
  },

  setCsv(csv) {
    const parsed = parseBulkCsv(csv);
    if (!parsed.ok) {
      set({ csv, headers: [], preview: null });
      return;
    }
    set((state) => {
      const keep = (value: string | undefined): boolean =>
        typeof value === "string" && parsed.headers.includes(value);
      const map: BulkColumnMap = {
        title: keep(state.map.title) ? state.map.title : defaultMapFor(parsed.headers).title,
        body: keep(state.map.body) ? state.map.body : defaultMapFor(parsed.headers).body,
      };
      const byline = keep(state.map.byline)
        ? state.map.byline
        : defaultMapFor(parsed.headers).byline;
      if (byline && byline.length > 0) map.byline = byline;
      return { csv, headers: parsed.headers, map, preview: null };
    });
  },

  setColumn(field, header) {
    set((state) => {
      const map: BulkColumnMap = { title: state.map.title, body: state.map.body };
      for (const key of BULK_COLUMN_FIELDS) {
        if (key.key === field) continue;
        const value = state.map[key.key];
        if (value && value.length > 0) map[key.key] = value;
      }
      if (header.length > 0) map[field] = header;
      return { map, preview: null };
    });
  },

  setRatio(value) {
    set({ ratio: value, preview: null });
  },

  setTheme(value) {
    set({ theme: value, preview: null });
  },

  async runPreview() {
    const state = get();
    if (state.csv.trim().length === 0) {
      setStatus("请先导入或粘贴 CSV。", "error");
      return;
    }
    const seq = ++requestSeq;
    set({ loading: true });
    try {
      const preview = await call<StudioBulkPreviewResponse>(
        "studio:bulk-preview",
        requestFor(state),
      );
      if (seq !== requestSeq) return;
      set({ preview, loading: false, headers: preview.headers });
      setStatus(`已生成 ${preview.cards.length} 张卡片预览。`, "ok");
    } catch (error) {
      if (seq !== requestSeq) return;
      set({ preview: null, loading: false });
      setStatus(errorText(error), "error");
    }
  },

  async exportZip() {
    const state = get();
    if (state.csv.trim().length === 0) {
      setStatus("请先导入或粘贴 CSV。", "error");
      return;
    }
    set({ exporting: true });
    try {
      const result = await call<StudioBulkExportResponse>("studio:bulk-export", {
        ...requestFor(state),
        target: "zip",
      });
      set({ exporting: false });
      if (result.cancelled) {
        setStatus("已取消导出。", "warn");
        return;
      }
      if (result.target !== "zip") return;
      set({ lastZipPath: result.zipPath });
      setStatus(`已导出 ${result.rowCount} 张卡片（${result.fileCount} 个文件）。`, "ok");
    } catch (error) {
      set({ exporting: false });
      setStatus(errorText(error), "error");
    }
  },

  async saveToLibrary() {
    const state = get();
    if (state.csv.trim().length === 0) {
      setStatus("请先导入或粘贴 CSV。", "error");
      return;
    }
    set({ exporting: true });
    try {
      const result = await call<StudioBulkExportResponse>("studio:bulk-export", {
        ...requestFor(state),
        target: "library",
      });
      set({ exporting: false });
      if (result.cancelled) return;
      if (result.target !== "library") return;
      set({ savedCount: result.assets.length, lastZipPath: "" });
      setStatus(`已保存 ${result.assets.length} 张卡片到素材库。`, "ok");
      useMediaStore.getState().openDrawer();
    } catch (error) {
      set({ exporting: false });
      setStatus(errorText(error), "error");
    }
  },
}));
