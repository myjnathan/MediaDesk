import type { BilingualDocument, BilingualEdit } from "../../shared/bilingual.ts";
import type { LlmConfigView, LlmProvidersListResponse } from "../../shared/ipc-contract.ts";
import { call, errorText } from "../ipc.ts";
import { renderCardFrames } from "../ui/card-svg.ts";
import type {
  AppState,
  ChatMessage,
  DeliveryResponse,
  StoryBilingualResponse,
} from "./app-types.ts";

export type SetApp = (partial: Partial<AppState> | ((state: AppState) => Partial<AppState>)) => void;
export type GetApp = () => AppState;

let messageSeq = 0;

function uid(prefix: string): string {
  messageSeq += 1;
  return `${prefix}-${Date.now()}-${messageSeq}`;
}

export function labelFromConfig(config: LlmConfigView | null): string {
  return config?.configured && config.model.trim() ? config.model : "演示模式";
}

export function activeProviderId(
  config: LlmConfigView | null,
  list: LlmProvidersListResponse | null,
): string | null {
  if (!config?.configured || !config.model.trim() || !list) return null;
  const active = list.providers.find((item) => item.id === list.activeId);
  if (active && active.model === config.model && active.hasApiKey) return active.id;
  return list.providers.find((item) => item.model === config.model && item.hasApiKey)?.id ?? null;
}

type WorkOperationKeys =
  | "openBilingual"
  | "generateBilingual"
  | "editXhsCard"
  | "editXhsCopy"
  | "editXText"
  | "lockCard"
  | "reorderCard"
  | "restoreRevision"
  | "approveEdition"
  | "deliverBatch"
  | "renderVideo"
  | "saveBilingual";

export function createWorkOperations(get: GetApp, set: SetApp): Pick<AppState, WorkOperationKeys> {
  function stale(epoch: number): boolean {
    return get().accountEpoch !== epoch;
  }

  async function runEdit(
    payload: Record<string, unknown>,
    successToast: string,
  ): Promise<BilingualDocument | null> {
    const state = get();
    const doc = state.doc;
    if (!doc || state.busy) return null;
    const epoch = state.accountEpoch;
    set({ busy: true, statusText: "正在保存修改…", error: "" });
    try {
      const next = await call<BilingualDocument>("studio:works", { id: doc.id, ...payload });
      if (stale(epoch)) return null;
      set({ doc: next, busy: false, statusText: "", error: "" });
      if (successToast) get().showToast(successToast);
      return next;
    } catch (error) {
      if (stale(epoch)) return null;
      const message = errorText(error);
      set({ busy: false, statusText: "", error: message });
      get().showToast(message);
      return null;
    }
  }

  return {
    openBilingual: async (id, edition) => {
      if (get().busy) return;
      const epoch = get().accountEpoch;
      set({ busy: true, statusText: "正在打开双语作品…", error: "" });
      try {
        const doc = await call<BilingualDocument>("studio:works", { op: "bilingual-load", id });
        if (stale(epoch)) return;
        set({
          doc,
          cardIndex: 0,
          viewTab: edition === "x" ? "x" : "xhs",
          mode: "A",
          area: "home",
          drawer: null,
          drawerStack: [],
          activeWorkId: null,
          activeWorkEdition: null,
          busy: false,
          statusText: "",
          error: "",
        });
        get().showToast("已打开本机保存的双语作品。");
      } catch (error) {
        if (stale(epoch)) return;
        const message = errorText(error);
        set({ busy: false, statusText: "", error: message });
        get().showToast(message);
      }
    },

    generateBilingual: async (input) => {
      const goal = input.trim();
      const state = get();
      if (!goal || state.busy) return;
      const epoch = state.accountEpoch;
      const localText = state.attachedRefs.map((ref) => ref.text).join("\n\n").slice(0, 16000);
      const userMessage: ChatMessage = { id: uid("u"), role: "user", text: goal };
      set((latest) => ({
        chatMessages: [...latest.chatMessages, userMessage],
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
        if (stale(epoch)) return;
        const saved = await call<BilingualDocument>("studio:works", {
          op: "bilingual-save",
          goal,
          edition: story.edition,
          notice: story.notice ?? "",
          sources: story.sources ?? [],
        });
        if (stale(epoch)) return;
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
        set((latest) => ({
          doc: saved,
          viewTab: "xhs",
          mode: "A",
          cardIndex: 0,
          area: "home",
          chatMessages: [...latest.chatMessages, assistant],
          attachedRefs: [],
          busy: false,
          statusText: "",
          error: "",
          toast: "",
        }));
        await get().refreshBilingualList();
      } catch (error) {
        if (stale(epoch)) return;
        const message = errorText(error);
        const assistant: ChatMessage = { id: uid("a"), role: "assistant", text: message };
        set((latest) => ({
          chatMessages: [...latest.chatMessages, assistant],
          busy: false,
          statusText: "",
          error: message,
          toast: "",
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

    approveEdition: async (edition, revision) => {
      const next = await runEdit(
        { op: "bilingual-approve", edition, revision },
        "已核对该平台当前版本，未发布。",
      );
      if (next) await get().refreshBilingualList();
      return next;
    },

    deliverBatch: async (targets, confirmRetry) => {
      const state = get();
      const doc = state.doc;
      if (!doc || state.busy) return null;
      const epoch = state.accountEpoch;
      set({ busy: true, statusText: "正在核对本地交付…", error: "" });
      try {
        const result = await call<DeliveryResponse>("studio:works", {
          op: "bilingual-deliver",
          id: doc.id,
          action: "handoff",
          targets,
          ...(confirmRetry ? { confirmRetry: true } : {}),
        });
        if (stale(epoch)) return null;
        const results = Array.isArray(result.results) ? result.results : [];
        const summary = results.length > 0
          ? results.map((row) => `${row.target === "xiaohongshu-cn" ? "小红书" : "X"}：${row.message}`).join("；")
          : "未提交任何平台。";
        set({ busy: false, statusText: "", error: "" });
        get().showToast(summary);
        await get().refreshBilingualList();
        return results;
      } catch (error) {
        if (stale(epoch)) return null;
        const message = errorText(error);
        set({ busy: false, statusText: "", error: message });
        get().showToast(message);
        return null;
      }
    },

    renderVideo: async (seconds = 3) => {
      const state = get();
      const doc = state.doc;
      if (!doc || state.busy) return null;
      const epoch = state.accountEpoch;
      set({ busy: true, statusText: "正在生成 3:4 视频…", error: "" });
      try {
        const frames = await renderCardFrames(doc.xhs.cards);
        const result = await call<{ video: Uint8Array; meta: import("../../shared/bilingual.ts").BilingualVideoMeta }>(
          "studio:works",
          {
            op: "bilingual-video-render",
            id: doc.id,
            revision: doc.xhs.revision,
            frames,
            seconds,
          },
        );
        if (stale(epoch)) return null;
        set({ busy: false, statusText: "", error: "" });
        get().showToast("本地 3:4 视频已生成并逐帧核对。");
        return result;
      } catch (error) {
        if (stale(epoch)) return null;
        const message = errorText(error);
        set({ busy: false, statusText: "", error: message });
        get().showToast(message);
        return null;
      }
    },

    saveBilingual: async () => {
      const state = get();
      const doc = state.doc;
      if (!doc || state.busy) return;
      const epoch = state.accountEpoch;
      set({ busy: true, statusText: "正在核对保存…", error: "" });
      try {
        const saved = await call<BilingualDocument>("studio:works", { op: "bilingual-load", id: doc.id });
        if (stale(epoch)) return;
        set({ doc: saved, busy: false, statusText: "" });
        get().showToast("已核对本机保存版本。");
        await get().refreshBilingualList();
      } catch (error) {
        if (stale(epoch)) return;
        const message = errorText(error);
        set({ busy: false, statusText: "", error: message });
        get().showToast(message);
      }
    },
  };
}
