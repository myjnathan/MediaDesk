import { create } from "zustand";
import type {
  HashtagAuditReport,
  HashtagDeleteResponse,
  HashtagListView,
  HashtagPlatformProfile,
  HashtagPlatformProfileId,
  HashtagSaveResponse,
  HashtagSet,
  HashtagInsertResponse,
  HashtagAuditResponse,
} from "../../shared/ipc-studio-types.ts";
import { call, errorText } from "../ipc.ts";
import { useWorkshopStore } from "./workshop-store.ts";
import { useWorkspaceStore } from "./workspace-store.ts";

interface HashtagState {
  open: boolean;
  loading: boolean;
  saving: boolean;
  sets: HashtagSet[];
  profiles: HashtagPlatformProfile[];
  activeSetId: string | null;
  name: string;
  platform: HashtagPlatformProfileId;
  tagsText: string;
  rotationCount: number;
  audit: HashtagAuditReport | null;
  toggle(): void;
  close(): void;
  refresh(): Promise<void>;
  startNew(): void;
  selectSet(id: string): void;
  setName(value: string): void;
  setPlatform(value: HashtagPlatformProfileId): void;
  setTagsText(value: string): void;
  setRotationCount(value: number): void;
  saveSet(): Promise<void>;
  deleteSet(id: string): Promise<void>;
  runAudit(): Promise<void>;
  insert(remove: boolean): Promise<void>;
}

let requestSeq = 0;

function setStatus(text: string, tone = ""): void {
  useWorkspaceStore.getState().setStatus("hashtag-status", text, tone);
}

function parseTagsText(value: string): string[] {
  return value
    .split(/[\s,，、]+/u)
    .map((token) => token.trim())
    .filter((token) => token.length > 0);
}

export const useHashtagStore = create<HashtagState>((set, get) => ({
  open: false,
  loading: false,
  saving: false,
  sets: [],
  profiles: [],
  activeSetId: null,
  name: "",
  platform: "xiaohongshu",
  tagsText: "",
  rotationCount: 5,
  audit: null,

  toggle() {
    if (get().open) {
      set({ open: false });
      setStatus("", "");
      return;
    }
    set({ open: true });
    void get().refresh();
    void get().runAudit();
  },

  close() {
    set({ open: false });
    setStatus("", "");
  },

  async refresh() {
    set({ loading: true });
    try {
      const list = await call<HashtagListView>("studio:hashtag-list");
      set({ sets: list.sets, profiles: list.profiles, loading: false });
      const active = list.sets.find((item) => item.id === get().activeSetId) ?? list.sets[0] ?? null;
      if (active) get().selectSet(active.id);
    } catch (error) {
      set({ loading: false });
      setStatus(errorText(error), "error");
    }
  },

  startNew() {
    set({ activeSetId: null, name: "", tagsText: "", audit: null });
    setStatus("填写名称与标签后保存新的标签集。", "");
  },

  selectSet(id) {
    const set_ = get().sets.find((item) => item.id === id);
    if (!set_) return;
    set({
      activeSetId: id,
      name: set_.name,
      platform: set_.platform,
      tagsText: set_.tags.join(" "),
      rotationCount: Math.min(get().rotationCount, set_.tags.length) || set_.tags.length,
    });
  },

  setName(value) {
    set({ name: value });
  },

  setPlatform(value) {
    set({ platform: value });
  },

  setTagsText(value) {
    set({ tagsText: value });
  },

  setRotationCount(value) {
    set({ rotationCount: Math.max(1, Math.floor(Number.isFinite(value) ? value : 1)) });
  },

  async saveSet() {
    const state = get();
    const tags = parseTagsText(state.tagsText);
    if (state.name.trim().length === 0) {
      setStatus("请填写标签集名称。", "error");
      return;
    }
    if (tags.length === 0) {
      setStatus("请至少填写一个标签。", "error");
      return;
    }
    set({ saving: true });
    const payload: Record<string, unknown> = {
      name: state.name.trim(),
      platform: state.platform,
      tags,
    };
    if (state.activeSetId) payload.id = state.activeSetId;
    try {
      const result = await call<HashtagSaveResponse>("studio:hashtag-save", payload);
      set({ saving: false, activeSetId: result.set.id });
      await get().refresh();
      setStatus(`已保存标签集「${result.set.name}」。`, "ok");
      await get().runAudit();
    } catch (error) {
      set({ saving: false });
      setStatus(errorText(error), "error");
    }
  },

  async deleteSet(id) {
    try {
      await call<HashtagDeleteResponse>("studio:hashtag-delete", { id });
      if (get().activeSetId === id) set({ activeSetId: null, name: "", tagsText: "" });
      await get().refresh();
      setStatus("标签集已删除。", "ok");
      await get().runAudit();
    } catch (error) {
      setStatus(errorText(error), "error");
    }
  },

  async runAudit() {
    const content = useWorkshopStore.getState().editorContent;
    if (content.trim().length === 0) {
      set({ audit: null });
      return;
    }
    const seq = ++requestSeq;
    try {
      const report = await call<HashtagAuditResponse>("studio:hashtag-audit", {
        markdown: content,
        platform: get().platform,
      });
      if (seq !== requestSeq) return;
      set({ audit: report });
    } catch (error) {
      if (seq !== requestSeq) return;
      setStatus(errorText(error), "error");
    }
  },

  async insert(remove) {
    const state = get();
    const workshop = useWorkshopStore.getState();
    if (!workshop.selectedDraftId) {
      setStatus("请先打开一篇草稿。", "error");
      return;
    }
    if (!state.activeSetId) {
      setStatus("请先选择一个标签集。", "error");
      return;
    }
    set({ saving: true });
    try {
      const result = await call<HashtagInsertResponse>("studio:hashtag-insert", {
        draftId: workshop.selectedDraftId,
        setId: state.activeSetId,
        count: state.rotationCount,
        remove,
      });
      set({ saving: false, audit: result.audit });
      useWorkshopStore.setState({
        editorContent: result.content,
        editorTitle: result.title,
        editorDirty: false,
        canUndo: true,
      });
      await useWorkspaceStore.getState().refreshSnapshot();
      useWorkshopStore.setState((prev) => ({ saveEpoch: prev.saveEpoch + 1 }));
      setStatus(
        remove
          ? "已从正文移除该标签集的标签。"
          : result.inserted > 0
            ? `已插入 ${result.inserted} 个标签。`
            : "这些标签已在正文中，无需重复插入。",
        "ok",
      );
    } catch (error) {
      set({ saving: false });
      setStatus(errorText(error), "error");
    }
  },
}));
