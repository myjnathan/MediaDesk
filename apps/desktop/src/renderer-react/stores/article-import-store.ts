import { create } from "zustand";
import type {
  ArticleImportCreateResponse,
  ArticleImportPreviewResponse,
  MediaImportResponse,
} from "../../shared/ipc-contract.ts";
import { call, errorText } from "../ipc.ts";
import { useMediaStore } from "./media-store.ts";
import { useWorkspaceStore } from "./workspace-store.ts";
import { useWorkshopStore } from "./workshop-store.ts";

const STATUS_KEY = "article-import-status";

function setStatus(text: string, tone = ""): void {
  useWorkspaceStore.getState().setStatus(STATUS_KEY, text, tone);
}

function parseDataUri(src: string): { mime: string; base64: string } | null {
  if (!src.startsWith("data:")) return null;
  const comma = src.indexOf(",");
  if (comma < 0) return null;
  const header = src.slice(5, comma);
  if (!/;base64(;|$)/i.test(header)) return null;
  const base64 = src.slice(comma + 1);
  if (base64.length === 0) return null;
  return { mime: header.split(";")[0] || "application/octet-stream", base64 };
}

const EXT_BY_MIME: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/gif": "gif",
  "image/webp": "webp",
  "image/svg+xml": "svg",
};

interface ArticleImportState {
  open: boolean;
  html: string;
  fileName: string;
  preview: ArticleImportPreviewResponse | null;
  importedHashes: string[];
  busy: boolean;
  setOpen(open: boolean): void;
  setHtml(value: string): void;
  loadFile(file: File): Promise<void>;
  previewArticle(): Promise<void>;
  importImage(index: number): Promise<void>;
  createDraftFromPreview(): Promise<void>;
}

export const useArticleImportStore = create<ArticleImportState>((set, get) => ({
  open: false,
  html: "",
  fileName: "",
  preview: null,
  importedHashes: [],
  busy: false,

  setOpen(open) {
    set({ open });
  },

  setHtml(value) {
    set({ html: value, preview: null });
  },

  async loadFile(file) {
    try {
      const text = await file.text();
      set({ html: text, fileName: file.name, preview: null });
      setStatus(`已读取 ${file.name}。`, "ok");
    } catch (error) {
      setStatus(errorText(error), "error");
    }
  },

  async previewArticle() {
    if (get().html.trim().length === 0) {
      setStatus("请先粘贴或选择文章 HTML。", "error");
      return;
    }
    set({ busy: true });
    try {
      const preview = await call<ArticleImportPreviewResponse>(
        "studio:article-import-preview",
        { html: get().html },
      );
      set({ preview });
      setStatus(
        `预览完成：标题 ${preview.counts.headings} · 段落 ${preview.counts.paragraphs} · 图片 ${preview.counts.images} · 提示 ${preview.warnings.length}。`,
        "ok",
      );
    } catch (error) {
      set({ preview: null });
      setStatus(errorText(error), "error");
    } finally {
      set({ busy: false });
    }
  },

  async importImage(index) {
    const candidate = get().preview?.images[index];
    if (!candidate || candidate.kind !== "data" || !candidate.importable) return;
    if (get().importedHashes.includes(candidate.contentHash)) return;
    const parsed = parseDataUri(candidate.src);
    if (!parsed) {
      setStatus("无法解析内嵌图片数据。", "error");
      return;
    }
    try {
      const ext = EXT_BY_MIME[parsed.mime] ?? "bin";
      await call<MediaImportResponse>("media:import", {
        fileName: `article-image-${index + 1}.${ext}`,
        base64: parsed.base64,
        alt: candidate.alt || `导入图片 ${index + 1}`,
      });
      set((state) => ({ importedHashes: [...state.importedHashes, candidate.contentHash] }));
      setStatus("已导入素材库（按内容哈希去重）。", "ok");
      await useMediaStore.getState().refresh();
    } catch (error) {
      setStatus(errorText(error), "error");
    }
  },

  async createDraftFromPreview() {
    if (!get().preview) {
      setStatus("请先预览文章，再新建草稿。", "error");
      return;
    }
    set({ busy: true });
    try {
      const data = await call<ArticleImportCreateResponse>("studio:article-import-create", {
        html: get().html,
      });
      await useWorkspaceStore.getState().refreshSnapshot();
      useWorkshopStore.getState().chooseDraft(data.draft);
      set({ open: false, preview: null, html: "", fileName: "", importedHashes: [] });
      setStatus("已从文章导入新建草稿。", "ok");
    } catch (error) {
      setStatus(errorText(error), "error");
    } finally {
      set({ busy: false });
    }
  },
}));
