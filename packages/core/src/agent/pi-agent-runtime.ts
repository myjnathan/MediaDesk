// Session-scoped runtime around @mariozechner/pi-agent-core's Agent. It owns
// the multi-step tool loop, persists the transcript per session through the
// StorageDriver, forwards real tool/turn lifecycle events, and supports abort
// and reset. No electron imports; the caller injects the model, tools and
// transport so this module stays portable and unit-testable.

import { Agent } from "@mariozechner/pi-agent-core";
import type { AgentEvent, AgentMessage, AgentTool, StreamFn } from "@mariozechner/pi-agent-core";
import type { Api, AssistantMessage, Model, ToolResultMessage } from "@mariozechner/pi-ai";
import type { StorageDriver } from "../storage/storage-driver.ts";

export const PI_AGENT_SESSION_PREFIX = "agent/sessions";

const SESSION_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
const DEFAULT_SYSTEM_PROMPT =
  "你是 CreatorHub 的创作者运营助手，请用简体中文回复，并优先使用只读工具获取真实上下文。";

export class PiAgentError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(`PiAgentError: ${code}: ${message}`);
    this.name = "PiAgentError";
    this.code = code;
  }
}

export type PiAgentProgressEvent =
  | { type: "agent_start"; sessionId: string }
  | { type: "turn_start"; sessionId: string }
  | { type: "text_delta"; sessionId: string; delta: string }
  | {
      type: "turn_end";
      sessionId: string;
      message: AgentMessage;
      toolResults: ToolResultMessage[];
    }
  | {
      type: "tool_start";
      sessionId: string;
      toolCallId: string;
      toolName: string;
      args: unknown;
    }
  | {
      type: "tool_end";
      sessionId: string;
      toolCallId: string;
      toolName: string;
      isError: boolean;
      result: unknown;
    }
  | { type: "agent_end"; sessionId: string };

export interface PiAgentSessionRecord {
  sessionId: string;
  messages: AgentMessage[];
  updatedAt: string;
}

export interface PiAgentPromptResult {
  sessionId: string;
  reply: string;
  stopReason: AssistantMessage["stopReason"] | "none";
  errorMessage?: string;
  messages: AgentMessage[];
}

export interface PiAgentPromptOptions {
  signal?: AbortSignal;
  onProgress?: (event: PiAgentProgressEvent) => void;
  systemPrompt?: string;
}

export interface PiAgentRuntimeOptions {
  storage: StorageDriver;
  model: Model<Api>;
  tools?: AgentTool<any>[];
  systemPrompt?: string;
  streamFn?: StreamFn;
  getApiKey?: (provider: string) => string | undefined | Promise<string | undefined>;
  now?: () => Date;
  onProgress?: (event: PiAgentProgressEvent) => void;
  sessionKeyPrefix?: string;
}

interface SessionEntry {
  agent: Agent;
  unsubscribe: () => void;
  progress?: (event: PiAgentProgressEvent) => void;
}

type ProgressListener = (event: PiAgentProgressEvent) => void;

function assertSessionId(sessionId: unknown): string {
  if (typeof sessionId !== "string" || !SESSION_ID_PATTERN.test(sessionId)) {
    throw new PiAgentError("invalid_session", "sessionId must match [A-Za-z0-9][A-Za-z0-9._-]*");
  }
  return sessionId;
}

function isAgentMessage(value: unknown): value is AgentMessage {
  if (typeof value !== "object" || value === null) return false;
  const role = (value as { role?: unknown }).role;
  return role === "user" || role === "assistant" || role === "toolResult";
}

function assistantText(message: AssistantMessage): string {
  return message.content
    .filter((block) => block.type === "text")
    .map((block) => block.text)
    .join("");
}

export class PiAgentRuntime {
  readonly #storage: StorageDriver;
  readonly #model: Model<Api>;
  readonly #tools: AgentTool<any>[];
  readonly #systemPrompt: string;
  readonly #streamFn: StreamFn | undefined;
  readonly #getApiKey: PiAgentRuntimeOptions["getApiKey"];
  readonly #now: () => Date;
  readonly #keyPrefix: string;
  readonly #sessions = new Map<string, SessionEntry>();
  readonly #listeners = new Set<ProgressListener>();
  #closed = false;

  constructor(options: PiAgentRuntimeOptions) {
    if (!options || typeof options !== "object") {
      throw new PiAgentError("invalid_options", "PiAgentRuntime needs storage and model");
    }
    if (!options.storage) throw new PiAgentError("invalid_options", "storage is required");
    if (!options.model) throw new PiAgentError("invalid_options", "model is required");
    this.#storage = options.storage;
    this.#model = options.model;
    this.#tools = options.tools ? [...options.tools] : [];
    this.#systemPrompt = options.systemPrompt ?? DEFAULT_SYSTEM_PROMPT;
    this.#streamFn = options.streamFn;
    this.#getApiKey = options.getApiKey;
    this.#now = options.now ?? (() => new Date());
    this.#keyPrefix = (options.sessionKeyPrefix ?? PI_AGENT_SESSION_PREFIX).replace(/\/+$/, "");
    if (options.onProgress) this.#listeners.add(options.onProgress);
  }

  subscribeProgress(listener: ProgressListener): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  async prompt(
    sessionId: string,
    text: string,
    options: PiAgentPromptOptions = {},
  ): Promise<PiAgentPromptResult> {
    this.#assertOpen();
    const id = assertSessionId(sessionId);
    const message = typeof text === "string" ? text.trim() : "";
    if (message.length === 0) {
      throw new PiAgentError("invalid_prompt", "prompt text must not be empty");
    }
    const entry = await this.#getSession(id);
    if (entry.agent.state.isStreaming) {
      throw new PiAgentError("busy", `session ${id} is already processing a prompt`);
    }
    if (options.signal?.aborted) {
      return {
        sessionId: id,
        reply: "",
        stopReason: "aborted",
        errorMessage: "aborted before start",
        messages: entry.agent.state.messages.slice(),
      };
    }

    if (typeof options.systemPrompt === "string" && options.systemPrompt.trim().length > 0) {
      entry.agent.state.systemPrompt = options.systemPrompt;
    }

    const onAbort = () => entry.agent.abort();
    options.signal?.addEventListener("abort", onAbort, { once: true });
    const previous = entry.progress;
    entry.progress = options.onProgress;
    try {
      await entry.agent.prompt(message);
    } catch (error) {
      if (error instanceof PiAgentError) throw error;
      const detail = error instanceof Error ? error.message : String(error);
      throw new PiAgentError("prompt_failed", detail);
    } finally {
      options.signal?.removeEventListener("abort", onAbort);
      entry.progress = previous;
      await this.#persist(id, entry.agent.state.messages);
    }
    return this.#result(id, entry.agent.state.messages);
  }

  async history(sessionId: string): Promise<AgentMessage[]> {
    this.#assertOpen();
    const id = assertSessionId(sessionId);
    const active = this.#sessions.get(id);
    if (active) return active.agent.state.messages.slice();
    return this.#readMessages(id);
  }

  abort(sessionId: string): boolean {
    const entry = this.#sessions.get(sessionId);
    if (!entry) return false;
    entry.agent.abort();
    return true;
  }

  async reset(sessionId: string): Promise<void> {
    this.#assertOpen();
    const id = assertSessionId(sessionId);
    const entry = this.#sessions.get(id);
    if (entry) {
      entry.agent.abort();
      entry.unsubscribe();
      entry.agent.reset();
      this.#sessions.delete(id);
    }
    await this.#persist(id, []);
  }

  async close(): Promise<void> {
    if (this.#closed) return;
    this.#closed = true;
    for (const entry of this.#sessions.values()) {
      entry.agent.abort();
      entry.unsubscribe();
    }
    this.#sessions.clear();
    this.#listeners.clear();
  }

  #assertOpen(): void {
    if (this.#closed) throw new PiAgentError("closed", "runtime is closed");
  }

  async #getSession(sessionId: string): Promise<SessionEntry> {
    const existing = this.#sessions.get(sessionId);
    if (existing) return existing;
    const messages = await this.#readMessages(sessionId);
    const agent = new Agent({
      initialState: {
        model: this.#model,
        tools: this.#tools,
        systemPrompt: this.#systemPrompt,
        messages,
      },
      ...(this.#streamFn ? { streamFn: this.#streamFn } : {}),
      ...(this.#getApiKey ? { getApiKey: this.#getApiKey } : {}),
    });
    const unsubscribe = agent.subscribe((event) => {
      this.#handleAgentEvent(sessionId, event);
    });
    const entry: SessionEntry = { agent, unsubscribe };
    this.#sessions.set(sessionId, entry);
    return entry;
  }

  #handleAgentEvent(sessionId: string, event: AgentEvent): void {
    const entry = this.#sessions.get(sessionId);
    if (!entry) return;
    const progress = this.#toProgressEvent(sessionId, event);
    if (!progress) return;
    entry.progress?.(progress);
    // Snapshot listeners: a listener may unsubscribe while the event dispatches.
    // oxlint-disable-next-line unicorn/no-useless-spread
    for (const listener of [...this.#listeners]) listener(progress);
  }

  #toProgressEvent(sessionId: string, event: AgentEvent): PiAgentProgressEvent | null {
    switch (event.type) {
      case "agent_start":
        return { type: "agent_start", sessionId };
      case "turn_start":
        return { type: "turn_start", sessionId };
      case "message_update":
        return event.assistantMessageEvent.type === "text_delta"
          ? { type: "text_delta", sessionId, delta: event.assistantMessageEvent.delta }
          : null;
      case "turn_end":
        return {
          type: "turn_end",
          sessionId,
          message: event.message,
          toolResults: event.toolResults,
        };
      case "tool_execution_start":
        return {
          type: "tool_start",
          sessionId,
          toolCallId: event.toolCallId,
          toolName: event.toolName,
          args: event.args,
        };
      case "tool_execution_end":
        return {
          type: "tool_end",
          sessionId,
          toolCallId: event.toolCallId,
          toolName: event.toolName,
          isError: event.isError,
          result: event.result,
        };
      case "agent_end":
        return { type: "agent_end", sessionId };
      default:
        return null;
    }
  }

  #result(sessionId: string, messages: AgentMessage[]): PiAgentPromptResult {
    const snapshot = messages.slice();
    let lastAssistant: AssistantMessage | undefined;
    for (const message of snapshot) {
      if (message.role === "assistant") lastAssistant = message;
    }
    const result: PiAgentPromptResult = {
      sessionId,
      reply: lastAssistant ? assistantText(lastAssistant) : "",
      stopReason: lastAssistant?.stopReason ?? "none",
      messages: snapshot,
    };
    if (lastAssistant?.errorMessage !== undefined) {
      result.errorMessage = lastAssistant.errorMessage;
    }
    return result;
  }

  #key(sessionId: string): string {
    return `${this.#keyPrefix}/${sessionId}.json`;
  }

  async #readMessages(sessionId: string): Promise<AgentMessage[]> {
    const record = await this.#storage.readJson<PiAgentSessionRecord>(this.#key(sessionId));
    if (record === null) return [];
    if (typeof record !== "object" || !Array.isArray(record.messages)) {
      throw new PiAgentError("corrupt_session", `session ${sessionId} is not a message record`);
    }
    return record.messages.filter(isAgentMessage);
  }

  async #persist(sessionId: string, messages: readonly AgentMessage[]): Promise<void> {
    const record: PiAgentSessionRecord = {
      sessionId,
      messages: messages.slice(),
      updatedAt: this.#now().toISOString(),
    };
    await this.#storage.writeJson(this.#key(sessionId), record);
  }
}
