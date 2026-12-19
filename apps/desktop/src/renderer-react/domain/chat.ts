import type { AgentAttachment, AgentToolTrace } from "../../shared/ipc-agent-types.ts";

export interface ChatMessage {
  role: "user" | "assistant";
  text: string;
  reasoning?: string;
  statusOnly?: boolean;
  tone?: "error";
  trace?: AgentToolTrace[];
  action?: { label: string; kind: "open-ai-config" };
  attachments?: AgentAttachment[];
}

export interface SubagentRecord {
  id?: string;
  type?: string;
  state?: string;
  createdAt?: string;
  progress?: string[];
  result?: unknown;
}

export interface SubagentLabel {
  typeText: string;
  stateText: string;
  tone: string;
}

export const MAX_CHAT_MESSAGES = 200;

const TYPE_TEXT: Record<string, string> = {
  "chat-reply": "对话",
  guardrail: "合规预检",
  echo: "回声",
};

const STATE_TEXT: Record<string, string> = {
  queued: "排队中",
  running: "运行中",
  succeeded: "已完成",
  failed: "失败",
  cancelled: "已取消",
};

const STATE_TONE: Record<string, string> = {
  queued: "muted",
  running: "running",
  succeeded: "ok",
  failed: "error",
  cancelled: "muted",
};

export function appendChatMessage(messages: ChatMessage[], message: ChatMessage): ChatMessage[] {
  const next = [...messages, message];
  return next.length > MAX_CHAT_MESSAGES ? next.slice(next.length - MAX_CHAT_MESSAGES) : next;
}

export function subagentLabel(record: SubagentRecord): SubagentLabel {
  const type = typeof record.type === "string" ? record.type : "";
  const state = typeof record.state === "string" ? record.state : "";
  return {
    typeText: TYPE_TEXT[type] ?? (type.length > 0 ? type : "未知"),
    stateText: STATE_TEXT[state] ?? "未知",
    tone: STATE_TONE[state] ?? "muted",
  };
}

export function chatReplyFrom(record: SubagentRecord): string | null {
  if (!record || record.state !== "succeeded") return null;
  const result = record.result;
  if (result && typeof result === "object" && typeof (result as { reply?: unknown }).reply === "string") {
    return (result as { reply: string }).reply;
  }
  return null;
}

const ERROR_REPLY_PREFIX = /^【[A-Z][A-Z0-9_]*】/;

export function replyTone(reply: string): "error" | undefined {
  return ERROR_REPLY_PREFIX.test(reply) ? "error" : undefined;
}

export function replyIdentity(record: SubagentRecord): string {
  if (!record || typeof record !== "object") return "";
  const id = typeof record.id === "string" ? record.id : "";
  const createdAt = typeof record.createdAt === "string" ? record.createdAt : "";
  return `${createdAt}|${id}`;
}

export interface PollerTimers {
  setInterval(callback: () => void, intervalMs: number): number;
  clearInterval(handle: number): void;
}

export interface Poller {
  start(): void;
  stop(): void;
  isRunning(): boolean;
}

export function createPoller(
  fetchSnapshot: () => Promise<unknown>,
  onSnapshot: (snapshot: unknown) => void,
  timers: PollerTimers,
  intervalMs = 1000,
  onError: ((error: unknown) => void) | null = null,
): Poller {
  let handle: number | null = null;
  let running = false;
  let inflight = false;

  const tick = async () => {
    if (inflight) return;
    inflight = true;
    try {
      const snapshot = await fetchSnapshot();
      if (running) onSnapshot(snapshot);
    } catch (error) {
      if (running && typeof onError === "function") onError(error);
    } finally {
      inflight = false;
    }
  };

  return {
    start() {
      if (running) return;
      running = true;
      handle = timers.setInterval(() => {
        void tick();
      }, intervalMs);
    },
    stop() {
      running = false;
      if (handle !== null) {
        timers.clearInterval(handle);
        handle = null;
      }
    },
    isRunning() {
      return running;
    },
  };
}
