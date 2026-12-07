import { create } from "zustand";
import type { DraftCreateResponse } from "../../shared/ipc-workspace-types.ts";
import type {
  TemplateDeleteRequest,
  TemplateDeleteResponse,
  TemplateRecord,
  TemplateResolveRequest,
  TemplateResolveResponse,
  TemplateSaveRequest,
  TemplateSaveResponse,
  TemplatesListResponse,
} from "../../shared/ipc-templates-types.ts";
import { call, errorText } from "../ipc.ts";
import { useWorkspaceStore } from "./workspace-store.ts";
import { useWorkshopStore } from "./workshop-store.ts";

type TemplateMode = "manage" | "insert";

interface TemplatesState {
  open: boolean;
  mode: TemplateMode;
  templates: TemplateRecord[];
  selectedId: string | null;
  preview: TemplateResolveResponse | null;
  loading: boolean;
  insertCaret: { start: number; end: number } | null;
  caretRequest: { start: number; end: number } | null;
  openManage(): void;
  openInsert(start: number, end: number): void;
  close(): void;
  refresh(): Promise<void>;
  select(id: string): Promise<void>;
  saveFromEditor(): Promise<void>;
  saveTemplate(id: string | null, name: string, body: string): Promise<void>;
  remove(id: string): Promise<void>;
  previewTemplate(id: string): Promise<void>;
  createDraftFromTemplate(id?: string): Promise<void>;
  insertTemplate(id: string): Promise<void>;
  clearCaret(): void;
}

function setStatus(text: string, tone = ""): void {
  useWorkspaceStore.getState().setStatus("template-status", text, tone);
}

function selectedTemplate(state: TemplatesState): TemplateRecord | null {
  const id = state.selectedId;
  return state.templates.find((template) => template.id === id) ?? state.templates[0] ?? null;
}

export const useTemplatesStore = create<TemplatesState>((set, get) => ({
  open: false,
  mode: "manage",
  templates: [],
  selectedId: null,
  preview: null,
  loading: false,
  insertCaret: null,
  caretRequest: null,

  openManage() {
    set({ open: true, mode: "manage", insertCaret: null });
    void get().refresh();
  },

  openInsert(start, end) {
    set({ open: true, mode: "insert", insertCaret: { start, end } });
    void get().refresh();
  },

  close() {
    set({ open: false, insertCaret: null });
  },

  async refresh() {
    set({ loading: true });
    try {
      const data = await call<TemplatesListResponse>("templates:list");
      const templates = Array.isArray(data.templates) ? data.templates : [];
      const current = get().selectedId;
      const keep = templates.some((template) => template.id === current);
      const selectedId = keep ? current : templates[0]?.id ?? null;
      set({ templates, selectedId, loading: false });
      if (selectedId) await get().previewTemplate(selectedId);
      else set({ preview: null });
    } catch (error) {
      set({ loading: false });
      setStatus(errorText(error), "error");
    }
  },

  async select(id) {
    set({ selectedId: id });
    await get().previewTemplate(id);
  },

  async saveFromEditor() {
    const editor = useWorkshopStore.getState();
    const body = editor.editorContent;
    if (body.trim().length === 0) {
      setStatus("请先输入草稿正文。", "error");
      return;
    }
    const title = editor.editorTitle.trim();
    set({ open: true, mode: "manage" });
    await get().saveTemplate(null, title.length > 0 ? title : "未命名模板", body);
  },

  async saveTemplate(id, name, body) {
    try {
      const request: TemplateSaveRequest = { name, body };
      if (id) request.id = id;
      const data = await call<TemplateSaveResponse>("templates:save", request);
      await get().refresh();
      set({ selectedId: data.template.id });
      await get().previewTemplate(data.template.id);
      setStatus(id ? "已保存模板修改。" : "已保存为模板。", "ok");
    } catch (error) {
      setStatus(errorText(error), "error");
    }
  },

  async remove(id) {
    try {
      const request: TemplateDeleteRequest = { id };
      const data = await call<TemplateDeleteResponse>("templates:delete", request);
      setStatus(data.removed ? "已删除模板。" : "模板不存在。", data.removed ? "ok" : "warn");
      await get().refresh();
    } catch (error) {
      setStatus(errorText(error), "error");
    }
  },

  async previewTemplate(id) {
    const template = get().templates.find((item) => item.id === id);
    if (!template) return;
    try {
      const request: TemplateResolveRequest = {
        template: template.body,
        title: template.name,
        platform: "",
      };
      const preview = await call<TemplateResolveResponse>("templates:resolve", request);
      if (get().selectedId === id) set({ preview });
    } catch (error) {
      setStatus(errorText(error), "error");
    }
  },

  async createDraftFromTemplate(id) {
    if (get().templates.length === 0) await get().refresh();
    const chosen = selectedTemplate(get());
    const wanted = id ?? get().selectedId;
    const template = get().templates.find((item) => item.id === wanted) ?? chosen;
    if (!template) {
      set({ open: true, mode: "manage" });
      setStatus("暂无模板，请先在编辑器中保存为模板。", "warn");
      return;
    }
    try {
      const request: TemplateResolveRequest = {
        template: template.body,
        title: template.name,
        platform: "",
      };
      const resolved = await call<TemplateResolveResponse>("templates:resolve", request);
      const created = await call<DraftCreateResponse>("drafts:create", {
        title: template.name,
        markdown: resolved.text,
      });
      await useWorkspaceStore.getState().refreshSnapshot();
      if (created && created.draft) useWorkshopStore.getState().chooseDraft(created.draft);
      set({ selectedId: template.id, preview: resolved });
      if (resolved.cursorOffset !== null) {
        set({ caretRequest: { start: resolved.cursorOffset, end: resolved.cursorOffset } });
      }
      setStatus(`已从模板「${template.name}」新建草稿。`, "ok");
      useWorkspaceStore.getState().setStatus("draft-status-line", "已从模板新建草稿。", "ok");
    } catch (error) {
      setStatus(errorText(error), "error");
    }
  },

  async insertTemplate(id) {
    const template = get().templates.find((item) => item.id === id);
    if (!template) return;
    const editor = useWorkshopStore.getState();
    const caret = get().insertCaret;
    const start = caret ? Math.min(caret.start, editor.editorContent.length) : editor.editorContent.length;
    const end = caret ? Math.min(Math.max(caret.end, start), editor.editorContent.length) : start;
    try {
      const request: TemplateResolveRequest = {
        template: template.body,
        title: editor.editorTitle,
        platform: "",
        selection: editor.editorContent.slice(start, end),
      };
      const resolved = await call<TemplateResolveResponse>("templates:resolve", request);
      const next = editor.editorContent.slice(0, start) + resolved.text + editor.editorContent.slice(end);
      editor.updateEditor(next);
      const caretAt = start + (resolved.cursorOffset ?? resolved.text.length);
      set({
        selectedId: template.id,
        preview: resolved,
        caretRequest: { start: caretAt, end: caretAt },
      });
      setStatus(`已插入模板「${template.name}」。`, "ok");
    } catch (error) {
      setStatus(errorText(error), "error");
    }
  },

  clearCaret() {
    if (get().caretRequest) set({ caretRequest: null });
  },
}));
