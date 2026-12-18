import { create } from "zustand";
import type { WorkspaceSnapshot } from "../../shared/ipc-workspace-types.ts";
import type { RemoteSubagent } from "../../shared/ipc-contract.ts";
import { call } from "../ipc.ts";
import {
  appendChatMessage,
  chatReplyFrom,
  createPoller,
  replyIdentity,
  replyTone,
  type ChatMessage,
  type Poller,
} from "../domain/chat.ts";
import { INTERRUPTED_TEXT } from "../domain/labels.ts";
import { useMuseStore } from "./muse-store.ts";

export interface StatusEntry {
  text: string;
  tone: string;
}

interface WorkspaceState {
  snapshot: WorkspaceSnapshot | null;
  connectionInterrupted: boolean;
  statuses: Record<string, StatusEntry>;
  messages: ChatMessage[];
  setStatus(key: string, text: string, tone?: string): void;
  setConnection(interrupted: boolean): void;
  appendChat(message: ChatMessage): void;
  clearChat(): void;
  applySnapshot(snapshot: WorkspaceSnapshot, seedReplies?: boolean): void;
  loadSnapshot(): Promise<void>;
  refreshSnapshot(): Promise<void>;
  startPolling(): void;
  stopPolling(): void;
}

const replied = new Set<string>();
let poller: Poller | null = null;
let chatStatusTimer: ReturnType<typeof setTimeout> | null = null;

function clearChatStatusTimer(): void {
  if (chatStatusTimer !== null) {
    clearTimeout(chatStatusTimer);
    chatStatusTimer = null;
  }
}

function seedFinishedReplies(records: RemoteSubagent[]): void {
  for (const record of records) {
    if (!record || record.type !== "chat-reply") continue;
    if (record.state === "succeeded" || record.state === "failed" || record.state === "cancelled") {
      replied.add(replyIdentity(record));
    }
  }
}

export const useWorkspaceStore = create<WorkspaceState>((set, get) => ({
  snapshot: null,
  connectionInterrupted: false,
  statuses: {},
  messages: [],

  setStatus(key, text, tone = "") {
    set((state) => ({ statuses: { ...state.statuses, [key]: { text, tone } } }));
    if (tone === "error") {
      useMuseStore.getState().dispatch({ type: "alert", reason: text });
    }
    if (key === "chat-status") {
      clearChatStatusTimer();
      if (text.length > 0 && tone !== "error") {
        chatStatusTimer = setTimeout(() => {
          chatStatusTimer = null;
          set((state) => ({
            statuses: { ...state.statuses, "chat-status": { text: "", tone: "" } },
          }));
        }, 3200);
      }
    }
  },

  setConnection(interrupted) {
    set((state) => {
      if (interrupted) return { connectionInterrupted: true };
      if (state.statuses["status-line"]?.text !== INTERRUPTED_TEXT) {
        return { connectionInterrupted: false };
      }
      return {
        connectionInterrupted: false,
        statuses: { ...state.statuses, "status-line": { text: "", tone: "" } },
      };
    });
  },

  appendChat(message) {
    set((state) => ({ messages: appendChatMessage(state.messages, message) }));
  },

  clearChat() {
    replied.clear();
    set({ messages: [] });
  },

  applySnapshot(snapshot, seedReplies = false) {
    const records = Array.isArray(snapshot.subagents) ? snapshot.subagents : [];
    if (seedReplies) seedFinishedReplies(records);
    set({ snapshot });
    for (const record of records) {
      if (!record || record.type !== "chat-reply") continue;
      const identity = replyIdentity(record);
      if (replied.has(identity)) continue;
      const reply = chatReplyFrom(record);
      if (reply !== null) {
        replied.add(identity);
        get().appendChat({ role: "assistant", text: reply, tone: replyTone(reply) });
        continue;
      }
      if (record.state === "failed" || record.state === "cancelled") {
        replied.add(identity);
        get().appendChat({ role: "assistant", text: "对话处理失败，请稍后重试。", tone: "error" });
      }
    }
  },

  async loadSnapshot() {
    try {
      const snapshot = await call<WorkspaceSnapshot>("workspace:snapshot");
      get().setConnection(false);
      get().applySnapshot(snapshot, true);
    } catch {
      get().setConnection(true);
      get().setStatus("status-line", INTERRUPTED_TEXT, "error");
    }
  },

  async refreshSnapshot() {
    try {
      const snapshot = await call<WorkspaceSnapshot>("workspace:snapshot");
      get().setConnection(false);
      get().applySnapshot(snapshot);
    } catch {
      get().setConnection(true);
      get().setStatus("status-line", INTERRUPTED_TEXT, "error");
    }
  },

  startPolling() {
    if (poller) return;
    poller = createPoller(
      () => call<WorkspaceSnapshot>("workspace:snapshot"),
      (snapshot) => {
        get().setConnection(false);
        get().applySnapshot(snapshot as WorkspaceSnapshot);
      },
      {
        setInterval: (callback, intervalMs) => window.setInterval(callback, intervalMs),
        clearInterval: (handle) => window.clearInterval(handle),
      },
      1000,
      () => get().setConnection(true),
    );
    poller.start();
  },

  stopPolling() {
    if (poller) {
      poller.stop();
      poller = null;
    }
  },
}));
