import { create } from "zustand";
import {
  EMPTY_VIRAL_FORM,
  type ViralCoverSizeKey,
  type ViralPlatformKey,
  type ViralTopicForm,
} from "../../../../../packages/core/src/viral-topics/index.ts";
import type {
  ViralCheckBalanceResponse,
  ViralCollectResponse,
  ViralGenerateCoverResponse,
  ViralLoadDemoResponse,
  ViralSetKeyResponse,
  ViralSynthesizeResponse,
  ViralTopicsStateView,
} from "../../shared/ipc-contract.ts";
import type { DraftCreateResponse } from "../../shared/ipc-workspace-types.ts";
import { call, errorText } from "../ipc.ts";
import { topicDraftMarkdown, viralTotalItems } from "../domain/viral-topics.ts";
import { useShellStore } from "../app-state.ts";
import { useIdeasStore } from "./ideas-store.ts";
import { useWorkshopStore } from "./workshop-store.ts";
import { useWorkspaceStore } from "./workspace-store.ts";

export type ViralBusy =
  | "load"
  | "key"
  | "balance"
  | "demo"
  | "collect"
  | "synthesize"
  | "cover"
  | "draft"
  | null;

export interface ViralCoverPreview {
  topicIndex: number;
  assetId: string;
  fileUrl: string;
  size: ViralCoverSizeKey;
}

interface ViralTopicsStore {
  state: ViralTopicsStateView | null;
  loading: boolean;
  busy: ViralBusy;
  formDraft: ViralTopicForm;
  keyInput: string;
  activePlatform: ViralPlatformKey;
  coverPreview: ViralCoverPreview | null;
  load(): Promise<void>;
  setFormField<K extends keyof ViralTopicForm>(key: K, value: ViralTopicForm[K]): void;
  setKeyInput(value: string): void;
  setActivePlatform(key: ViralPlatformKey): void;
  saveKey(): Promise<void>;
  checkBalance(): Promise<void>;
  loadDemo(): Promise<void>;
  collect(): Promise<void>;
  synthesize(): Promise<void>;
  generateCover(topicIndex: number, size: ViralCoverSizeKey): Promise<void>;
  sendToIdea(topicIndex: number): Promise<void>;
  createDraft(topicIndex: number): Promise<void>;
}

function setStatus(key: string, text: string, tone = ""): void {
  useWorkspaceStore.getState().setStatus(key, text, tone);
}

function withState(
  next: ViralTopicsStateView,
): Pick<ViralTopicsStore, "state" | "formDraft"> {
  return { state: next, formDraft: { ...next.form } };
}

export const useViralTopicsStore = create<ViralTopicsStore>((set, get) => ({
  state: null,
  loading: false,
  busy: null,
  formDraft: { ...EMPTY_VIRAL_FORM },
  keyInput: "",
  activePlatform: "ch",
  coverPreview: null,

  async load() {
    if (get().loading) return;
    set({ loading: true, busy: "load" });
    try {
      const data = await call<ViralTopicsStateView>("viral:get-state");
      set({ ...withState(data), loading: false, busy: null });
    } catch (error) {
      set({ loading: false, busy: null });
      setStatus("viral-status", errorText(error), "error");
    }
  },

  setFormField(key, value) {
    set((state) => ({ formDraft: { ...state.formDraft, [key]: value } as ViralTopicForm }));
  },

  setKeyInput(value) {
    set({ keyInput: value });
  },

  setActivePlatform(key) {
    set({ activePlatform: key });
  },

  async saveKey() {
    const apiKey = get().keyInput.trim();
    if (apiKey.length === 0) {
      setStatus("viral-status", "请先粘贴 Monid API Key。", "warn");
      return;
    }
    set({ busy: "key" });
    try {
      const data = await call<ViralSetKeyResponse>("viral:set-key", { apiKey });
      set((state) => ({
        busy: null,
        keyInput: "",
        state: state.state
          ? { ...state.state, keyConfigured: true, keyPreview: data.keyPreview }
          : state.state,
      }));
      setStatus("viral-status", `Monid API Key 已存入加密 Vault（${data.keyPreview}）。`, "ok");
    } catch (error) {
      set({ busy: null });
      setStatus("viral-status", errorText(error), "error");
    }
  },

  async checkBalance() {
    const apiKey = get().keyInput.trim();
    set({ busy: "balance" });
    try {
      const data = await call<ViralCheckBalanceResponse>(
        "viral:check-balance",
        apiKey.length > 0 ? { apiKey } : {},
      );
      set((state) => ({
        busy: null,
        state: state.state ? { ...state.state, balanceUsd: data.balanceUsd } : state.state,
      }));
      setStatus("viral-status", `Monid 可用余额 $${data.balanceUsd.toFixed(2)}。`, "ok");
    } catch (error) {
      set({ busy: null });
      setStatus("viral-status", errorText(error), "error");
    }
  },

  async loadDemo() {
    set({ busy: "demo" });
    try {
      const data = await call<ViralLoadDemoResponse>("viral:load-demo");
      set({ ...withState(data.state), busy: null, activePlatform: "ch", coverPreview: null });
      setStatus("viral-status", "已载入离线演示数据，不消耗任何 API 额度。", "ok");
    } catch (error) {
      set({ busy: null });
      setStatus("viral-status", errorText(error), "error");
    }
  },

  async collect() {
    set({ busy: "collect" });
    try {
      const data = await call<ViralCollectResponse>("viral:collect", {
        form: get().formDraft,
      });
      set({ ...withState(data.state), busy: null, coverPreview: null });
      const failed = data.state.runs.filter((run) => !run.ok).length;
      const items = viralTotalItems(data.state.dataset);
      setStatus(
        "viral-status",
        failed === 0
          ? `采集完成，共 ${items} 条素材。`
          : `采集完成，共 ${items} 条素材；${failed} 个接口失败，详见账单日志。`,
        failed === 0 ? "ok" : "warn",
      );
    } catch (error) {
      set({ busy: null });
      setStatus("viral-status", errorText(error), "error");
    }
  },

  async synthesize() {
    set({ busy: "synthesize" });
    try {
      const data = await call<ViralSynthesizeResponse>("viral:synthesize", {
        me: get().formDraft.me,
      });
      set({ ...withState(data.state), busy: null });
      setStatus("viral-status", `已生成 ${data.state.topics.length} 个选题（${data.provider}）。`, "ok");
    } catch (error) {
      set({ busy: null });
      setStatus("viral-status", errorText(error), "error");
    }
  },

  async generateCover(topicIndex, size) {
    set({ busy: "cover" });
    try {
      const data = await call<ViralGenerateCoverResponse>("viral:generate-cover", {
        topicIndex,
        size,
      });
      set({
        busy: null,
        coverPreview: {
          topicIndex,
          assetId: data.assetId,
          fileUrl: data.fileUrl,
          size: data.size,
        },
      });
      setStatus("viral-status", `封面已保存到本地媒体库（${data.size}）。`, "ok");
    } catch (error) {
      set({ busy: null });
      setStatus("viral-status", errorText(error), "error");
    }
  },

  async sendToIdea(topicIndex) {
    const topic = get().state?.topics[topicIndex];
    if (!topic) return;
    const note = [topic.why, topic.format].filter((part) => part.length > 0).join("\n");
    const created = await useIdeasStore.getState().create({
      title: topic.title,
      note,
      tags: ["爆款选题"],
    });
    setStatus(
      "viral-status",
      created ? `已收入灵感：${topic.title}` : "收入灵感失败，请重试。",
      created ? "ok" : "error",
    );
  },

  async createDraft(topicIndex) {
    const current = get().state;
    const topic = current?.topics[topicIndex];
    if (!current || !topic) return;
    set({ busy: "draft" });
    try {
      const data = await call<DraftCreateResponse>("drafts:create", {
        title: topic.title,
        markdown: topicDraftMarkdown(topic, current.dataset),
      });
      await useWorkspaceStore.getState().refreshSnapshot();
      if (data?.draft) useWorkshopStore.getState().chooseDraft(data.draft);
      useShellStore.getState().setActiveTab("workshop");
      set({ busy: null });
      setStatus("viral-status", `已新建草稿：${topic.title}`, "ok");
      setStatus("draft-status-line", `已从选题新建草稿：${topic.title}`, "ok");
    } catch (error) {
      set({ busy: null });
      setStatus("viral-status", errorText(error), "error");
    }
  },
}));
