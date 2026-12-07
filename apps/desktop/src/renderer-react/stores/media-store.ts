import { create } from "zustand";
import type {
  CaretSelection,
  MediaAssetView,
  MediaImportResponse,
  MediaListResponse,
  MediaSearchFilter,
  MediaSearchResponse,
  MediaUpdateMetaResponse,
} from "../../shared/ipc-contract.ts";
import { escapeAltText, insertImageAt } from "../../shared/ipc-contract.ts";
import { call, errorText } from "../ipc.ts";
import { useWorkshopStore } from "./workshop-store.ts";
import { useWorkspaceStore } from "./workspace-store.ts";

function setStatus(key: string, text: string, tone = ""): void {
  useWorkspaceStore.getState().setStatus(key, text, tone);
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === "string" ? reader.result : "";
      const comma = result.indexOf(",");
      resolve(comma >= 0 ? result.slice(comma + 1) : "");
    };
    reader.onerror = () => reject(reader.error ?? new Error("file read failed"));
    reader.readAsDataURL(file);
  });
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "0 B";
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  return `${(kb / 1024).toFixed(1)} MB`;
}

interface MediaState {
  assets: MediaAssetView[];
  query: string;
  folder: string;
  tag: string;
  selectedId: string | null;
  loading: boolean;
  drawerOpen: boolean;
  refresh(): Promise<void>;
  setQuery(value: string): void;
  setFolder(value: string): void;
  setTag(value: string): void;
  setDrawerOpen(open: boolean): void;
  openDrawer(): void;
  selectAsset(id: string): void;
  importFiles(files: File[]): Promise<void>;
  saveMeta(id: string, alt: string, tagsText: string): Promise<void>;
  deleteAsset(id: string): Promise<void>;
  insertAsset(asset: MediaAssetView, selection: CaretSelection): { caret: number } | null;
}

function activeFilter(state: Pick<MediaState, "query" | "folder" | "tag">): MediaSearchFilter {
  const filter: MediaSearchFilter = {};
  if (state.folder.trim().length > 0) filter.folder = state.folder.trim();
  if (state.tag.trim().length > 0) filter.tag = state.tag.trim();
  if (state.query.trim().length > 0) filter.query = state.query.trim();
  return filter;
}

export const useMediaStore = create<MediaState>((set, get) => ({
  assets: [],
  query: "",
  folder: "",
  tag: "",
  selectedId: null,
  loading: false,
  drawerOpen: false,

  async refresh() {
    const filter = activeFilter(get());
    set({ loading: true });
    try {
      const data =
        Object.keys(filter).length > 0
          ? await call<MediaSearchResponse>("media:search", filter)
          : await call<MediaListResponse>("media:list");
      set({ assets: data.assets });
    } catch (error) {
      setStatus("media-status", errorText(error), "error");
    } finally {
      set({ loading: false });
    }
  },

  setQuery(value) {
    set({ query: value });
    void get().refresh();
  },

  setFolder(value) {
    set({ folder: value });
    void get().refresh();
  },

  setTag(value) {
    set({ tag: value });
    void get().refresh();
  },

  setDrawerOpen(open) {
    set({ drawerOpen: open });
    if (open) void get().refresh();
  },

  openDrawer() {
    set({ drawerOpen: true });
    void get().refresh();
  },

  selectAsset(id) {
    set({ selectedId: id });
  },

  async importFiles(files) {
    if (files.length === 0) return;
    setStatus("media-status", "正在导入素材…", "");
    const folder = get().folder.trim();
    let imported = 0;
    try {
      for (const file of files) {
        const base64 = await fileToBase64(file);
        if (base64.length === 0) continue;
        await call<MediaImportResponse>("media:import", {
          fileName: file.name,
          base64,
          alt: file.name.replace(/\.[^.]+$/, ""),
          ...(folder.length > 0 ? { folder } : {}),
        });
        imported += 1;
      }
      await get().refresh();
      setStatus("media-status", `已导入 ${imported} 张素材。`, "ok");
    } catch (error) {
      setStatus("media-status", errorText(error), "error");
      await get().refresh();
    }
  },

  async saveMeta(id, alt, tagsText) {
    const tags = tagsText
      .split(/[,，]/)
      .map((item) => item.trim())
      .filter((item) => item.length > 0);
    try {
      const data = await call<MediaUpdateMetaResponse>("media:update-meta", { id, alt, tags });
      set((state) => ({
        assets: state.assets.map((asset) => (asset.id === id ? data.asset : asset)),
      }));
      setStatus("media-status", "已保存素材信息。", "ok");
    } catch (error) {
      setStatus("media-status", errorText(error), "error");
    }
  },

  async deleteAsset(id) {
    try {
      await call("media:delete", { id });
      if (get().selectedId === id) set({ selectedId: null });
      setStatus("media-status", "已删除素材。", "ok");
      await get().refresh();
    } catch (error) {
      setStatus("media-status", errorText(error), "error");
    }
  },

  insertAsset(asset, selection) {
    const editor = useWorkshopStore.getState();
    if (!editor.selectedDraftId) {
      setStatus("media-status", "请先选择草稿再插入素材。", "error");
      return null;
    }
    try {
      const next = insertImageAt(editor.editorContent, selection, asset);
      const image = `![${escapeAltText(asset.alt)}](${asset.ref})`;
      editor.updateEditor(next, editor.editorTitle);
      setStatus("media-status", "已插入到草稿光标处。", "ok");
      return { caret: selection.start + image.length };
    } catch (error) {
      setStatus("media-status", errorText(error), "error");
      return null;
    }
  },
}));
