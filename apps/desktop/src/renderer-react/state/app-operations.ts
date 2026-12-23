import type { BilingualDocument, BilingualEdit } from "../../shared/bilingual.ts";
import type { LlmConfigView, LlmProvidersListResponse } from "../../shared/ipc-contract.ts";
import { call, errorText, IpcCallError } from "../ipc.ts";
import { renderCardFrames } from "../ui/card-svg.ts";
import { invalidatedByRevocation, storySubmissionFolderScope } from "./ref-scope.ts";
import type {
  AppState,
  ChatMessage,
  DeliveryResponse,
  StoryBilingualResponse,
  StoryRefSnapshot,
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
  | "stopCurrentOperation"
  | "retryStoryGeneration"
  | "setStoryRetryConfirmed"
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

  let storyPollEpoch = 0;
  async function runStory(input: string, confirmRetry: boolean, appendUser: boolean, original?: { localText: string; refs: StoryRefSnapshot[] }): Promise<void> {
    let pollEpoch: number | undefined;
    let statusTimer: ReturnType<typeof setInterval> | undefined;
    try {
    const goal = input.trim();
    const state = get();
    if (!goal || state.busy) return;
    pollEpoch = ++storyPollEpoch;
    const epoch = state.accountEpoch;
    const attachmentRevocationEpoch = state.attachmentRevocationEpoch;
    const priorMessages = !appendUser && state.chatMessages.at(-1)?.role === "user" && state.chatMessages.at(-1)?.text === goal
      ? state.chatMessages.slice(0, -1) : state.chatMessages;
    const history = priorMessages.map(({ role, text }) => ({ role, text })).slice(-20);
    const localText = original ? original.localText : state.attachedRefs.map((ref) => ref.text).join("\n\n").slice(0, 16000);
    const submittedRefs = (original ? original.refs : state.attachedRefs).map(({ id, text, folderIds }) =>
      ({ id, text, ...(folderIds ? { folderIds: [...folderIds] } : {}) }));
    const attachmentScope = storySubmissionFolderScope(submittedRefs);
    const userMessage: ChatMessage = { id: uid("u"), role: "user", text: goal };
    set((latest) => ({
      ...(appendUser ? { chatMessages: [...latest.chatMessages, userMessage], storyRetry: null } : {}),
      busy: true,
      statusText: confirmRetry ? "正在按确认重试双语生成…" : "正在生成双语版本…",
      error: "",
      storyRetryConfirmed: false,
    }));
    statusTimer = globalThis.setInterval(() => {
      if (pollEpoch !== storyPollEpoch || !get().busy || stale(epoch)) {
        globalThis.clearInterval(statusTimer);
        return;
      }
      void call<{ status: string | null; steps: Array<{ title: string; status: string; unknown?: boolean }> } | null>(
        "studio:works", { op: "story-status" },
      ).then((observed) => {
        if (!observed?.status || pollEpoch !== storyPollEpoch || stale(epoch) || !get().busy) return;
        const statusLabels: Record<string, string> = { running: "运行中", blocked: "阻塞待确认", completed: "已完成", cancelled: "已取消", paused: "已暂停" };
        const stepLabels: Record<string, string> = { running: "执行中", completed: "完成", failed: "已知失败", unknown: "结果未知", queued: "排队" };
        const step = observed.steps.find((item) => item.status === "running") ?? observed.steps.find((item) => item.status !== "completed") ?? observed.steps[0];
        const details = step ? ` · ${step.title} ${stepLabels[step.status] ?? step.status}${step.unknown ? "（未确认付费）" : ""}` : "";
        set({ statusText: `Harness ${statusLabels[observed.status] ?? observed.status}${details}` });
      }).catch(() => undefined);
    }, 400);
    try {
      const routed = await call<{ kind: "reply"; text: string; trace?: string[] } | { kind: "story"; result: StoryBilingualResponse } | StoryBilingualResponse>("studio:works", {
        op: "story-bilingual",
        goal,
        ...(!confirmRetry && history.length > 0 ? { history } : {}),
        ...(confirmRetry ? { confirmRetry: true } : {}),
        ...(localText ? { attachment: { localText } } : {}),
      });
      if (stale(epoch)) return;
      if ("kind" in routed && routed.kind === "reply") {
        set((latest) => ({
          chatMessages: [...latest.chatMessages, { id: uid("a"), role: "assistant", text: routed.text, ...(routed.trace?.length ? { trace: routed.trace } : {}) }],
          busy: false, statusText: "", error: "", toast: "", storyRetry: null, storyRetryConfirmed: false,
        }));
        return;
      }
      const story = "kind" in routed && routed.kind === "story" ? routed.result : routed;
      if (invalidatedByRevocation(get(), attachmentRevocationEpoch, submittedRefs)) {
        const message = "引用资料授权已变更，本次在途结果未保存；请重新选择资料后再提交。";
        set((latest) => ({
          chatMessages: [...latest.chatMessages, { id: uid("a"), role: "assistant", text: message }],
          busy: false, statusText: "", error: message, toast: "",
          storyRetry: null, storyRetryConfirmed: false,
        }));
        return;
      }
      const saved = await call<BilingualDocument>("studio:works", {
        op: "bilingual-save",
        goal,
        edition: story.edition,
        notice: story.notice ?? "",
        sources: story.sources ?? [],
        ...(attachmentScope.folderIds.length > 0 || attachmentScope.unscoped ? { attachmentScope } : {}),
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
        attachedRefs: latest.attachedRefs.filter((current) =>
          !submittedRefs.some((ref) => ref.id === current.id && ref.text === current.text)),
        busy: false,
        statusText: "",
        error: "",
        toast: "",
        storyRetry: null,
        storyRetryConfirmed: false,
      }));
      await get().refreshBilingualList();
    } catch (error) {
      if (stale(epoch)) return;
      const authorizationChanged = error instanceof IpcCallError && error.code === "CONFIRM_RETRY_REQUIRED" &&
        invalidatedByRevocation(get(), attachmentRevocationEpoch, submittedRefs);
      const message = authorizationChanged
        ? "引用资料授权已变更，本次未建立可重试快照；请重新选择资料后再提交。"
        : errorText(error);
      const needsConfirm = error instanceof IpcCallError && error.code === "CONFIRM_RETRY_REQUIRED" && !authorizationChanged;
      const assistant: ChatMessage = { id: uid("a"), role: "assistant", text: message };
      set((latest) => ({
        chatMessages: [...latest.chatMessages, assistant],
        busy: false,
        statusText: "",
        error: message,
        toast: "",
        ...(needsConfirm
          ? { storyRetry: { goal, message, ...(localText ? { localText } : {}), refs: submittedRefs }, storyRetryConfirmed: false }
          : { storyRetry: null, storyRetryConfirmed: false }),
      }));
    }
    } finally {
      if (pollEpoch !== undefined && pollEpoch === storyPollEpoch) storyPollEpoch += 1;
      if (statusTimer !== undefined) globalThis.clearInterval(statusTimer);
    }
  }

  return {
    stopCurrentOperation: async () => {
      if (!get().busy) return;
      try {
        await call("studio:works", { op: "story-stop" });
      } catch (error) {
        get().showToast(errorText(error));
      }
    },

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

    generateBilingual: (input) => runStory(input, false, true),
    retryStoryGeneration: async () => {
      const pending = get().storyRetry;
      if (!pending || !get().storyRetryConfirmed || get().busy) return;
      await runStory(pending.goal, true, false, { localText: pending.localText ?? "", refs: pending.refs ?? [] });
    },
    setStoryRetryConfirmed: (confirmed) =>
      set((latest) => latest.storyRetry ? { storyRetryConfirmed: confirmed } : {}),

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
