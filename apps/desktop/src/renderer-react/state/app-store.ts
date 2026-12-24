import { create } from "zustand";
import type {
  BilingualSummary,
} from "../../shared/bilingual.ts";
import type { CreatorAccountState } from "../../shared/creator-account.ts";
import type { LlmConfigView, LlmProvidersListResponse } from "../../shared/ipc-contract.ts";
import { call, errorText } from "../ipc.ts";
import type { LlmStatus } from "../domain/model-status.ts";
import {
  activeProviderId,
  createWorkOperations,
  labelFromConfig,
} from "./app-operations.ts";
import { resetSourceMemory } from "./sources-memory.ts";
import { hideWorkbenchBeforeOverlay } from "../domain/workbench-overlay-guard.ts";
import { storyRefFolderScope } from "./ref-scope.ts";
import type { AppState } from "./app-types.ts";

export type {
  Area,
  AttachedRef,
  ChatMessage,
  Drawer,
  PartnerSkin,
  ViewTab,
  WorkspaceMode,
} from "./app-types.ts";

let toastTimer: ReturnType<typeof setTimeout> | undefined;

function dependsOnRevokedFolder(ref: { id: string; folderIds?: string[] }, folderId: string): boolean {
  const scope = storyRefFolderScope(ref);
  return scope.unscoped || scope.folders.includes(folderId);
}

function clearToastTimer(): void {
  if (toastTimer) {
    clearTimeout(toastTimer);
    toastTimer = undefined;
  }
}

export const useAppStore = create<AppState>((set, get) => ({
  area: "home",
  mode: "A",
  viewTab: "xhs",
  cardIndex: 0,
  conversationWidth: 32,
  drawer: null,
  drawerStack: [],
  activeWorkId: null,
  activeWorkEdition: null,
  accountEpoch: 0,
  fullscreen: false,
  doc: null,
  bilingualList: [],
  bilingualListError: "",
  account: null,
  llmLabel: "",
  llmActiveId: null,
  llmStatus: "loading" as LlmStatus,
  chatMessages: [],
  attachedRefs: [],
  busy: false,
  statusText: "",
  toast: "",
  error: "",
  storyRetry: null,
  storyRetryConfirmed: false,
  attachmentRevocationEpoch: 0,
  revokedFolderEpochs: {},
  partnerName: "Muse",
  partnerSkin: "red-panda",
  partnerSize: 1,

  ...createWorkOperations(get, set),

  setArea: (area) => {
    const state = get();
    if (area === state.area) {
      if (state.drawer) set({ drawer: null, drawerStack: [] });
      return;
    }
    if (area !== "home") hideWorkbenchBeforeOverlay();
    clearToastTimer();
    set({ area, toast: "", drawer: null, drawerStack: [] });
  },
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
  setDrawer: (drawer) => {
    if (!drawer) {
      set({ drawer: null, drawerStack: [] });
      return;
    }
    hideWorkbenchBeforeOverlay();
    clearToastTimer();
    set({ drawer, drawerStack: [drawer], toast: "" });
  },
  pushDrawer: (drawer) => {
    hideWorkbenchBeforeOverlay();
    clearToastTimer();
    set((state) => {
      const base = state.drawer
        ? state.drawerStack[state.drawerStack.length - 1] === state.drawer
          ? state.drawerStack
          : [state.drawer]
        : state.drawerStack;
      const stack = base[base.length - 1] === drawer ? base : [...base, drawer];
      return { drawer, drawerStack: stack, toast: "" };
    });
  },
  popDrawer: () =>
    set((state) => {
      const base = state.drawer
        ? state.drawerStack[state.drawerStack.length - 1] === state.drawer
          ? state.drawerStack
          : [state.drawer]
        : state.drawerStack;
      const stack = base.slice(0, -1);
      return { drawer: stack[stack.length - 1] ?? null, drawerStack: stack };
    }),
  setActiveWorkId: (activeWorkId) => set({ activeWorkId }),
  setActiveWorkEdition: (activeWorkEdition) => set({ activeWorkEdition }),
  setFullscreen: (fullscreen) => set({ fullscreen }),
  toggleFullscreen: () => set((state) => ({ fullscreen: !state.fullscreen })),
  addAttachedRef: (ref) =>
    set((state) => (state.attachedRefs.some((item) => item.id === ref.id)
      ? state
      : { attachedRefs: [...state.attachedRefs, ref] })),
  removeAttachedRef: (id) =>
    set((state) => ({ attachedRefs: state.attachedRefs.filter((item) => item.id !== id) })),
  removeAttachedRefsForFolder: (folderId) =>
    set((state) => {
      const attachedRefs = state.attachedRefs.filter((item) => !dependsOnRevokedFolder(item, folderId));
      const attachmentRevocationEpoch = state.attachmentRevocationEpoch + 1;
      const revokedFolderEpochs = { ...state.revokedFolderEpochs, [folderId]: attachmentRevocationEpoch };
      const pending = state.storyRetry;
      if (!pending) return { attachedRefs, attachmentRevocationEpoch, revokedFolderEpochs };
      const refs = pending.refs.filter((ref) => !dependsOnRevokedFolder(ref, folderId));
      if (refs.length === pending.refs.length) return { attachedRefs, attachmentRevocationEpoch, revokedFolderEpochs };
      if (refs.length === 0) {
        const message = "引用资料授权已变更，原待确认目标已失效；请重新选择资料后再提交。";
        const matches = state.error === pending.message;
        const chatMessages = matches
          ? state.chatMessages.map((item, index, items) =>
              index === items.length - 1 && item.role === "assistant" && item.text === pending.message
                ? { ...item, text: message } : item)
          : state.chatMessages;
        return {
          attachedRefs, attachmentRevocationEpoch, revokedFolderEpochs, storyRetry: null, storyRetryConfirmed: false,
          ...(matches ? { error: message, chatMessages } : {}),
        };
      }
      const localText = refs.map((ref) => ref.text).join("\n\n").slice(0, 16000);
      return {
        attachedRefs, attachmentRevocationEpoch, revokedFolderEpochs, storyRetryConfirmed: false,
        storyRetry: { goal: pending.goal, message: pending.message, ...(localText ? { localText } : {}), refs },
      };
    }),
  clearAttachedRefs: () => set({ attachedRefs: [] }),
  setPartner: (patch) =>
    set((state) => ({
      partnerName: patch.name?.trim() ? patch.name.trim() : state.partnerName,
      partnerSkin: patch.skin ?? state.partnerSkin,
      partnerSize: patch.size === undefined ? state.partnerSize : Math.min(1.6, Math.max(0.7, patch.size)),
    })),
  startNewChat: () => {
    clearToastTimer();
    set((state) => ({
      doc: null,
      chatMessages: [],
      attachedRefs: [],
      cardIndex: 0,
      viewTab: "xhs",
      mode: "A",
      activeWorkId: null,
      activeWorkEdition: null,
      drawer: null,
      drawerStack: [],
      error: "",
      storyRetry: null,
      storyRetryConfirmed: false,
      statusText: "",
      toast: "",
      busy: false,
      accountEpoch: state.accountEpoch + 1,
      attachmentRevocationEpoch: 0,
      revokedFolderEpochs: {},
    }));
  },
  resetForIdentity: (account) => {
    clearToastTimer();
    resetSourceMemory();
    set((state) => ({
      account,
      accountEpoch: state.accountEpoch + 1,
      attachmentRevocationEpoch: 0,
      revokedFolderEpochs: {},
      doc: null,
      chatMessages: [],
      attachedRefs: [],
      cardIndex: 0,
      viewTab: "xhs",
      mode: "A",
      activeWorkId: null,
      activeWorkEdition: null,
      fullscreen: false,
      bilingualList: [],
      bilingualListError: "",
      error: "",
      storyRetry: null,
      storyRetryConfirmed: false,
      statusText: "",
      busy: false,
      toast: "",
    }));
  },
  showToast: (message) => {
    clearToastTimer();
    set({ toast: message });
    toastTimer = setTimeout(() => set({ toast: "" }), 2700);
  },

  bootstrap: async () => {
    set({ statusText: "正在读取本地状态…" });
    const [config, account, list, providers] = await Promise.allSettled([
      call<LlmConfigView>("llm:get-config"),
      call<CreatorAccountState>("creator:accounts", { op: "state" }),
      call<BilingualSummary[]>("studio:works", { op: "bilingual-list" }),
      call<LlmProvidersListResponse>("llm:providers-list"),
    ]);
    let failure = "";
    const patch: Partial<AppState> = { statusText: "" };
    if (config.status === "fulfilled") {
      const providerList = providers.status === "fulfilled" ? providers.value : null;
      patch.llmLabel = labelFromConfig(config.value);
      patch.llmActiveId = activeProviderId(config.value, providerList);
      patch.llmStatus = "ready";
    } else {
      failure = errorText(config.reason);
      if (get().llmStatus === "loading") patch.llmStatus = "error";
    }
    if (account.status === "fulfilled") patch.account = account.value;
    else if (!failure) failure = errorText(account.reason);
    if (list.status === "fulfilled") {
      patch.bilingualList = Array.isArray(list.value) ? list.value : [];
      patch.bilingualListError = "";
    } else {
      patch.bilingualListError = errorText(list.reason);
      if (!failure) failure = patch.bilingualListError;
    }
    if (failure) patch.error = failure;
    set(patch);
  },

  refreshLlmLabel: async () => {
    const [config, providers] = await Promise.allSettled([
      call<LlmConfigView>("llm:get-config"),
      call<LlmProvidersListResponse>("llm:providers-list"),
    ]);
    if (config.status === "rejected") {
      set({ error: errorText(config.reason), ...(get().llmStatus === "ready" ? {} : { llmStatus: "error" as LlmStatus }) });
      return false;
    }
    const providerList = providers.status === "fulfilled" ? providers.value : null;
    set({
      llmLabel: labelFromConfig(config.value),
      llmActiveId: activeProviderId(config.value, providerList),
      llmStatus: "ready",
    });
    return true;
  },

  refreshBilingualList: async () => {
    const epoch = get().accountEpoch;
    try {
      const list = await call<BilingualSummary[]>("studio:works", { op: "bilingual-list" });
      if (get().accountEpoch !== epoch) return;
      set({
        bilingualList: Array.isArray(list) ? list : [],
        bilingualListError: "",
      });
    } catch (error) {
      if (get().accountEpoch !== epoch) return;
      const message = errorText(error);
      set({ error: message, bilingualListError: message });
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
}));
