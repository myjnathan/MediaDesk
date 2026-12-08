import { create } from "zustand";
import type { DraftTargetPlatform } from "../../shared/ipc-contract.ts";
import type {
  Idea,
  IdeaConvertRequest,
  IdeaConvertResponse,
  IdeaCreateRequest,
  IdeaCreateResponse,
  IdeaDeleteRequest,
  IdeaDeleteResponse,
  IdeaListRequest,
  IdeaListResponse,
  IdeaScheduleRequest,
  IdeaScheduleResponse,
} from "../../shared/ipc-ideas-types.ts";
import { call, errorText } from "../ipc.ts";
import { useShellStore } from "../app-state.ts";
import { useScheduleStore } from "./schedule-store.ts";
import { useWorkshopStore } from "./workshop-store.ts";
import { useWorkspaceStore } from "./workspace-store.ts";

export interface CreateIdeaInput {
  title: string;
  note?: string;
  tags?: string[];
}

interface IdeasState {
  ideas: Idea[];
  loading: boolean;
  tagFilter: string;
  search: string;
  platform: DraftTargetPlatform;
  load(): Promise<void>;
  setTagFilter(tag: string): void;
  setSearch(value: string): void;
  setPlatform(platform: DraftTargetPlatform): void;
  create(input: CreateIdeaInput): Promise<boolean>;
  convert(id: string): Promise<void>;
  schedule(id: string): Promise<void>;
  remove(id: string): Promise<void>;
}

function setStatus(key: string, text: string, tone = ""): void {
  useWorkspaceStore.getState().setStatus(key, text, tone);
}

export const useIdeasStore = create<IdeasState>((set, get) => ({
  ideas: [],
  loading: false,
  tagFilter: "",
  search: "",
  platform: "wechat-mp",

  async load() {
    set({ loading: true });
    try {
      const request: IdeaListRequest = {};
      const data = await call<IdeaListResponse>("ideas:list", request);
      set({ ideas: Array.isArray(data?.ideas) ? data.ideas : [], loading: false });
    } catch (error) {
      set({ loading: false });
      setStatus("idea-inbox-status", errorText(error), "error");
    }
  },

  setTagFilter(tag) {
    set({ tagFilter: tag });
  },

  setSearch(value) {
    set({ search: value });
  },

  setPlatform(platform) {
    set({ platform });
  },

  async create(input) {
    if (input.title.trim().length === 0) {
      setStatus("idea-inbox-status", "写一句灵感再收进来。", "warn");
      return false;
    }
    const request: IdeaCreateRequest = { title: input.title };
    if (input.note !== undefined) request.note = input.note;
    if (input.tags !== undefined) request.tags = input.tags;
    try {
      const data = await call<IdeaCreateResponse>("ideas:create", request);
      await get().load();
      const message = data.duplicateTitle
        ? `已收进灵感；已有同名灵感「${data.idea.title}」。`
        : `已收进灵感：${data.idea.title}`;
      setStatus("idea-inbox-status", message, data.duplicateTitle ? "warn" : "ok");
      return true;
    } catch (error) {
      setStatus("idea-inbox-status", errorText(error), "error");
      return false;
    }
  },

  async convert(id) {
    const request: IdeaConvertRequest = { id };
    try {
      const data = await call<IdeaConvertResponse>("ideas:convert-to-draft", request);
      await useWorkspaceStore.getState().refreshSnapshot();
      useWorkshopStore.getState().chooseDraft(data.draft);
      useShellStore.getState().setActiveTab("workshop");
      await get().load();
      setStatus("idea-inbox-status", `已转为草稿：${data.idea.title}`, "ok");
      setStatus("draft-status-line", `已从灵感转为草稿：${data.idea.title}`, "ok");
    } catch (error) {
      setStatus("idea-inbox-status", errorText(error), "error");
    }
  },

  async schedule(id) {
    const request: IdeaScheduleRequest = { id, platform: get().platform };
    try {
      const data = await call<IdeaScheduleResponse>("ideas:schedule", request);
      await get().load();
      await useScheduleStore.getState().loadSchedule();
      setStatus(
        "idea-inbox-status",
        `已排期，写入队列（不自动推送）：${data.item.plannedAt ?? ""}`,
        "ok",
      );
    } catch (error) {
      setStatus("idea-inbox-status", errorText(error), "error");
    }
  },

  async remove(id) {
    const request: IdeaDeleteRequest = { id };
    try {
      const data = await call<IdeaDeleteResponse>("ideas:delete", request);
      set({ ideas: Array.isArray(data.ideas) ? data.ideas : [] });
      setStatus("idea-inbox-status", "已删除灵感。", "ok");
    } catch (error) {
      setStatus("idea-inbox-status", errorText(error), "error");
    }
  },
}));
