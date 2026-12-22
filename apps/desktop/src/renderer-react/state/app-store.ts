import { create } from "zustand";
import type {
  BilingualDocument,
  BilingualEdit,
  BilingualSummary,
  BilingualVideoMeta,
} from "../../shared/bilingual.ts";
import type { CreatorAccountState } from "../../shared/creator-account.ts";
import type { LlmConfigView, LlmProvidersListResponse } from "../../shared/ipc-contract.ts";
import { call, errorText } from "../ipc.ts";
import { renderCardFrames } from "../ui/card-svg.ts";
import type {
  AppState,
  ChatMessage,
  DeliveryResponse,
  LegacyWork,
  StoryBilingualResponse,
} from "./app-types.ts";

export type {
  Area,
  AttachedRef,
  ChatMessage,
  Drawer,
  LegacyWork,
  PartnerSkin,
  ViewTab,
  WorkspaceMode,
} from "./app-types.ts";

let toastTimer: ReturnType<typeof setTimeout> | undefined;
let messageSeq = 0;

function uid(prefix: string): string {
  messageSeq += 1;
  return `${prefix}-${Date.now()}-${messageSeq}`;
}

function labelFromConfig(config: LlmConfigView | null): string {
  return config?.configured && config.model.trim() ? config.model : "演示模式";
}

function activeProviderId(config: LlmConfigView | null, list: LlmProvidersListResponse | null): string | null {
  if (!config?.configured || !config.model.trim() || !list) return null;
  const active = list.providers.find((item) => item.id === list.activeId);
  if (active && active.model === config.model && active.hasApiKey) return active.id;
  return list.providers.find((item) => item.model === config.model && item.hasApiKey)?.id ?? null;
}

export const useAppStore = create<AppState>((set, get) => {
  async function runEdit(payload: Record<string, unknown>, successToast: string): Promise<BilingualDocument | null> {
    const doc = get().doc;
    if (!doc || get().busy) return null;
    set({ busy: true, statusText: "正在保存修改…", error: "" });
    try {
      const next = await call<BilingualDocument>("studio:works", { id: doc.id, ...payload });
      set({ doc: next, busy: false, statusText: "", error: "" });
      if (successToast) get().showToast(successToast);
      return next;
    } catch (error) {
      const message = errorText(error);
      set({ busy: false, statusText: "", error: message });
      get().showToast(message);
      return null;
    }
  }

  return {
    area: "home",
    mode: "A",
    viewTab: "xhs",
    cardIndex: 0,
    conversationWidth: 32,
    drawer: null,
    activeWorkId: null,
    fullscreen: false,
    doc: null,
    bilingualList: [],
    legacyWork: null,
    account: null,
    llmLabel: "演示模式",
    llmActiveId: null,
    chatMessages: [],
    attachedRefs: [],
    busy: false,
    statusText: "",
    toast: "",
    error: "",
    partnerName: "Muse",
    partnerSkin: "red-panda",
    partnerSize: 1,

    setArea: (area) => set({ area }),
    setMode: (mode) => set({ mode }),
    setViewTab: (viewTab) => set({ viewTab }),
    setCardIndex: (index) => {
      const doc = get().doc;
      const max = doc ? Math.max(0, doc.xhs.cards.length - 1) : 0;
      set({ cardIndex: Math.min(max, Math.max(0, Math.round(index))) });
    },
    setConversationWidth: (width) => {
      const clamped = Math.min(48, Math.max(24, Math.round(width * 10) / 10));
      set({ conversationWidth: clamped });
    },
    setDrawer: (drawer) => set({ drawer }),
    setActiveWorkId: (activeWorkId) => set({ activeWorkId }),
    setFullscreen: (fullscreen) => set({ fullscreen }),
    toggleFullscreen: () => set((state) => ({ fullscreen: !state.fullscreen })),
    addAttachedRef: (ref) =>
      set((state) => (state.attachedRefs.some((item) => item.id === ref.id)
        ? state
        : { attachedRefs: [...state.attachedRefs, ref] })),
    removeAttachedRef: (id) =>
      set((state) => ({ attachedRefs: state.attachedRefs.filter((item) => item.id !== id) })),
    clearAttachedRefs: () => set({ attachedRefs: [] }),
    setPartner: (patch) =>
      set((state) => ({
        partnerName: patch.name?.trim() ? patch.name.trim() : state.partnerName,
        partnerSkin: patch.skin ?? state.partnerSkin,
        partnerSize: patch.size === undefined ? state.partnerSize : Math.min(1.6, Math.max(0.7, patch.size)),
      })),
    startNewChat: () =>
      set({
        doc: null,
        chatMessages: [],
        attachedRefs: [],
        cardIndex: 0,
        viewTab: "xhs",
        mode: "A",
        activeWorkId: null,
        drawer: null,
        error: "",
        statusText: "",
        busy: false,
      }),
    showToast: (message) => {
      if (toastTimer) clearTimeout(toastTimer);
      set({ toast: message });
      toastTimer = setTimeout(() => set({ toast: "" }), 2700);
    },

    bootstrap: async () => {
      set({ statusText: "正在读取本地状态…" });
      const [config, account, list, legacy, providers] = await Promise.allSettled([
        call<LlmConfigView>("llm:get-config"),
        call<CreatorAccountState>("creator:accounts", { op: "state" }),
        call<BilingualSummary[]>("studio:works", { op: "bilingual-list" }),
        call<LegacyWork[]>("studio:works", { op: "list" }),
        call<LlmProvidersListResponse>("llm:providers-list"),
      ]);
      let failure = "";
      const patch: Partial<AppState> = { statusText: "" };
      if (config.status === "fulfilled") {
        const providerList = providers.status === "fulfilled" ? providers.value : null;
        patch.llmLabel = labelFromConfig(config.value);
        patch.llmActiveId = activeProviderId(config.value, providerList);
      } else if (!failure) failure = errorText(config.reason);
      if (account.status === "fulfilled") patch.account = account.value;
      else if (!failure) failure = errorText(account.reason);
      if (list.status === "fulfilled") patch.bilingualList = Array.isArray(list.value) ? list.value : [];
      else if (!failure) failure = errorText(list.reason);
      if (legacy.status === "fulfilled") patch.legacyWork = Array.isArray(legacy.value) ? legacy.value[0] ?? null : null;
      else if (!failure) failure = errorText(legacy.reason);
      if (failure) patch.error = failure;
      set(patch);
    },

    refreshLlmLabel: async () => {
      const [config, providers] = await Promise.allSettled([
        call<LlmConfigView>("llm:get-config"),
        call<LlmProvidersListResponse>("llm:providers-list"),
      ]);
      if (config.status === "rejected") {
        set({ error: errorText(config.reason) });
        return;
      }
      const providerList = providers.status === "fulfilled" ? providers.value : null;
      set({
        llmLabel: labelFromConfig(config.value),
        llmActiveId: activeProviderId(config.value, providerList),
      });
    },

    refreshBilingualList: async () => {
      try {
        const list = await call<BilingualSummary[]>("studio:works", { op: "bilingual-list" });
        set({ bilingualList: Array.isArray(list) ? list : [] });
      } catch (error) {
        set({ error: errorText(error) });
      }
    },

    refreshAccount: async () => {
      try {
        const account = await call<CreatorAccountState>("creator:accounts", { op: "state" });
        set({ account });
      } catch (error) {
        set({ error: errorText(error) });
      }
    },

    openBilingual: async (id) => {
      if (get().busy) return;
      set({ busy: true, statusText: "正在打开双语作品…", error: "" });
      try {
        const doc = await call<BilingualDocument>("studio:works", { op: "bilingual-load", id });
        set({
          doc, cardIndex: 0, viewTab: "xhs", area: "home", drawer: null,
          busy: false, statusText: "", error: "",
        });
        get().showToast("已打开本机保存的双语作品。");
      } catch (error) {
        const message = errorText(error);
        set({ busy: false, statusText: "", error: message });
        get().showToast(message);
      }
    },

    generateBilingual: async (input) => {
      const goal = input.trim();
      if (!goal || get().busy) return;
      const localText = get().attachedRefs.map((ref) => ref.text).join("\n\n").slice(0, 16000);
      const userMessage: ChatMessage = { id: uid("u"), role: "user", text: goal };
      set((state) => ({
        chatMessages: [...state.chatMessages, userMessage],
        busy: true,
        statusText: "正在生成双语版本…",
        error: "",
      }));
      try {
        const story = await call<StoryBilingualResponse>("studio:works", {
          op: "story-bilingual",
          goal,
          ...(localText ? { attachment: { localText } } : {}),
        });
        const saved = await call<BilingualDocument>("studio:works", {
          op: "bilingual-save",
          goal,
          edition: story.edition,
          notice: story.notice ?? "",
          sources: story.sources ?? [],
        });
        const trace: string[] = [];
        if (Array.isArray(story.toolCalls)) {
          for (const step of story.toolCalls) {
            if (step && typeof step.name === "string") {
              trace.push(`工具 · ${step.name}${step.arguments ? "：" + step.arguments : ""}`.slice(0, 140));
            }
          }
        }
        if (Array.isArray(story.sources) && story.sources.length > 0) {
          trace.push(`已核对 ${story.sources.length} 条公开来源`);
        }
        if (story.notice) trace.push(story.notice.slice(0, 140));
        const assistant: ChatMessage = {
          id: uid("a"),
          role: "assistant",
          text: "已完成小红书四页图文与英文 X 版本，并保存到本机。可以分别查看、编辑与核对。",
          ...(trace.length > 0 ? { trace } : {}),
          workId: saved.id,
          workTitle: saved.xhs.title || goal,
        };
        set((state) => ({
          doc: saved,
          viewTab: "xhs",
          cardIndex: 0,
          area: "home",
          chatMessages: [...state.chatMessages, assistant],
          attachedRefs: [],
          busy: false,
          statusText: "",
          error: "",
        }));
        await get().refreshBilingualList();
      } catch (error) {
        const message = errorText(error);
        const assistant: ChatMessage = { id: uid("a"), role: "assistant", text: message };
        set((state) => ({
          chatMessages: [...state.chatMessages, assistant],
          busy: false,
          statusText: "",
          error: message,
        }));
      }
    },

    editXhsCard: (cardId, patch) => {
      const edit: BilingualEdit = { source: "manual", cardId, ...patch };
      return runEdit({ op: "bilingual-edit", edition: "xhs", edit }, "已保存卡片修改，旧回执不会沿用。");
    },

    editXhsCopy: (patch) => {
      const edit: BilingualEdit = { source: "manual", ...patch };
      return runEdit({ op: "bilingual-edit", edition: "xhs", edit }, "已保存发布文案。");
    },

    editXText: (patch) => {
      const edit: BilingualEdit = { source: "manual", ...patch };
      return runEdit({ op: "bilingual-edit", edition: "x", edit }, "已保存 X 英文版本。");
    },

    lockCard: (cardId, locked) =>
      runEdit(
        { op: "bilingual-lock", edition: "xhs", cardId, locked },
        locked ? "已锁定该页标题，对话改写不会覆盖。" : "已解锁该页标题。",
      ),

    reorderCard: (cardId, delta) =>
      runEdit({ op: "bilingual-reorder", edition: "xhs", cardId, delta }, "页序已更新，画面与标题一起移动。"),

    restoreRevision: (edition, revision) =>
      runEdit({ op: "bilingual-restore", edition, revision }, "旧稿已恢复为新版本，需重新核对该平台。"),

    approveEdition: (edition, revision) =>
      runEdit({ op: "bilingual-approve", edition, revision }, "已核对该平台当前版本，未发布。"),

    deliverBatch: async (targets, confirmRetry) => {
      const doc = get().doc;
      if (!doc || get().busy) return null;
      set({ busy: true, statusText: "正在核对本地交付…", error: "" });
      try {
        const result = await call<DeliveryResponse>("studio:works", {
          op: "bilingual-deliver",
          id: doc.id,
          action: "handoff",
          targets,
          ...(confirmRetry ? { confirmRetry: true } : {}),
        });
        const results = Array.isArray(result.results) ? result.results : [];
        const summary = results.length > 0
          ? results.map((row) => `${row.target === "xiaohongshu-cn" ? "小红书" : "X"}：${row.message}`).join("；")
          : "未提交任何平台。";
        set({ busy: false, statusText: "", error: "" });
        get().showToast(summary);
        return results;
      } catch (error) {
        const message = errorText(error);
        set({ busy: false, statusText: "", error: message });
        get().showToast(message);
        return null;
      }
    },

    renderVideo: async (seconds = 3) => {
      const doc = get().doc;
      if (!doc || get().busy) return null;
      set({ busy: true, statusText: "正在生成 3:4 视频…", error: "" });
      try {
        const frames = await renderCardFrames(doc.xhs.cards);
        const result = await call<{ video: Uint8Array; meta: BilingualVideoMeta }>("studio:works", {
          op: "bilingual-video-render",
          id: doc.id,
          revision: doc.xhs.revision,
          frames,
          seconds,
        });
        set({ busy: false, statusText: "", error: "" });
        get().showToast("本地 3:4 视频已生成并逐帧核对。");
        return result;
      } catch (error) {
        const message = errorText(error);
        set({ busy: false, statusText: "", error: message });
        get().showToast(message);
        return null;
      }
    },

    saveBilingual: async () => {
      const doc = get().doc;
      if (!doc || get().busy) return;
      set({ busy: true, statusText: "正在核对保存…", error: "" });
      try {
        const saved = await call<BilingualDocument>("studio:works", { op: "bilingual-load", id: doc.id });
        set({ doc: saved, busy: false, statusText: "" });
        get().showToast("已核对本机保存版本。");
        await get().refreshBilingualList();
      } catch (error) {
        const message = errorText(error);
        set({ busy: false, statusText: "", error: message });
        get().showToast(message);
      }
    },
  };
});
