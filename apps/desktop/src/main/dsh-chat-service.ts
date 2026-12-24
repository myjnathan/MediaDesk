import { randomUUID } from "node:crypto";
import path from "node:path";
import { pathToFileURL } from "node:url";
import type { DshChatArtifact } from "../shared/dsh-chat.ts";
import { projectToolResult } from "./chat-tool-receipts.ts";
import {
  DshRuntimeSupervisor,
  type DshRuntimeExit,
  type DshRuntimeLaunchOptions,
} from "../../../../packages/core/src/agent-host/dsh-runtime-supervisor.ts";

export type DshChatPhase = "stopped" | "starting" | "ready" | "running" | "failed" | "exited";

export interface DshChatMessage {
  readonly id: string;
  readonly role: "user" | "assistant" | "tool";
  readonly text: string;
  readonly name?: string;
  readonly status?: "running" | "completed" | "failed";
  readonly artifact?: DshChatArtifact;
}

export interface DshChatSnapshot {
  readonly phase: DshChatPhase;
  readonly sessionId: string;
  readonly messages: readonly DshChatMessage[];
  readonly error: string | null;
  readonly activity: string | null;
  readonly confirmation: DshPendingConfirmation | null;
}

export interface DshPendingConfirmation {
  readonly actionId: string;
  readonly kind: "delegate.pause" | "delegate.resume" | "delegate.revoke" | "delegate.create" | "task.cancel" | "work.reorder" | "work.approve" | "work.edit";
  readonly title: string;
  readonly summary: string;
  readonly expiresAt: string;
}

interface DshChatServiceOptions {
  readonly runtime: Omit<DshRuntimeLaunchOptions, "onNotification">;
  readonly onSnapshot?: (snapshot: DshChatSnapshot) => void;
  readonly onShutdown?: () => Promise<void> | void;
  readonly resolveArtifact?: (id: string) => DshChatArtifact | null;
}

interface IdleWaiter {
  readonly resolve: () => void;
  readonly reject: (reason: Error) => void;
}

class DshChatFailure extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = "DshChatFailure";
    this.code = code;
  }
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const MAX_INPUT_CHARS = 16_000;

/**
 * Narrow main-process facade over the official SDK. It owns one ordinary chat
 * at a time, validates renderer input and projects official events; it never
 * implements a model/tool loop or exposes arbitrary runtime RPC to a renderer.
 */
export class DshChatService {
  readonly #runtime: Omit<DshRuntimeLaunchOptions, "onNotification">;
  readonly #onSnapshot: ((snapshot: DshChatSnapshot) => void) | undefined;
  readonly #onShutdown: (() => Promise<void> | void) | undefined;
  readonly #resolveArtifact: ((id: string) => DshChatArtifact | null) | undefined;
  #sessionId = `session-${randomUUID()}`;
  readonly #messages: DshChatMessage[] = [];
  readonly #turnEvents: unknown[] = [];
  readonly #usageEvents: unknown[] = [];
  readonly #toolMessages = new Map<string, number>();
  readonly #waiters = new Set<IdleWaiter>();
  #supervisor: DshRuntimeSupervisor | null = null;
  #startPromise: Promise<void> | null = null;
  #phase: DshChatPhase = "stopped";
  #error: string | null = null;
  #activity: string | null = null;
  #confirmation: DshPendingConfirmation | null = null;
  #cancelling = false;
  #closed = false;

  constructor(options: DshChatServiceOptions) {
    this.#runtime = options.runtime;
    this.#onSnapshot = options.onSnapshot;
    this.#onShutdown = options.onShutdown;
    this.#resolveArtifact = options.resolveArtifact;
  }

  snapshot(): DshChatSnapshot {
    return {
      phase: this.#phase,
      sessionId: this.#sessionId,
      messages: this.#messages.map((message) => ({ ...message })),
      error: this.#error,
      activity: this.#activity,
      confirmation: this.#confirmation,
    };
  }

  /** Exact provider-reported usage folded by the bundled official token-meter, or undefined when unprovable. */
  async turnUsage(): Promise<{ readonly inputTokens: number; readonly outputTokens: number; readonly totalTokens: number; readonly cacheReadTokens?: number; readonly cacheWriteTokens?: number } | undefined> {
    const all = this.#usageEvents as Array<{ type?: unknown; data?: unknown }>;
    const turns: unknown[][] = [];
    for (let start = 0; start < all.length; start += 1) {
      if (all[start]?.type !== "turn/start") continue;
      const end = all.findIndex((event, index) => index > start && event.type === "turn/end");
      if (end < 0) return undefined;
      turns.push(all.slice(start, end + 1));
      start = end;
    }
    if (turns.length === 0) return undefined;
    const clientPath = path.resolve(path.dirname(this.#runtime.entryPath), "../../dsh-token-meter/lib/types/client.js");
    try {
      const meter = await import(pathToFileURL(clientPath).href) as {
        deriveTurnTokenUsage?: (input: readonly unknown[]) => { uncachedInputTokens: number; outputTokens: number; totalTokens: number; cacheReadTokens?: number; cacheWriteTokens?: number } | undefined;
      };
      let outputTokens = 0;
      let totalTokens = 0;
      let cacheReadTokens = 0;
      let cacheWriteTokens = 0;
      let cacheReadsComplete = true;
      let cacheWritesComplete = true;
      for (const events of turns) {
        const exact = meter.deriveTurnTokenUsage?.(events);
        if (!exact || !Number.isSafeInteger(exact.totalTokens) || !Number.isSafeInteger(exact.outputTokens) || exact.totalTokens < exact.outputTokens) return undefined;
        // Official meter already validates cached/cache-write buckets. The public
        // input total includes all prompt tokens, while uncached is only one bucket.
        if (!Number.isSafeInteger(totalTokens + exact.totalTokens)) return undefined;
        outputTokens += exact.outputTokens;
        totalTokens += exact.totalTokens;
        // Optional cache buckets come from the same official turn aggregate.
        // Across turns, report a bucket only when every turn proved it; never
        // turn a missing bucket into zero.
        if (exact.cacheReadTokens === undefined || !Number.isSafeInteger(exact.cacheReadTokens) || exact.cacheReadTokens < 0 || !Number.isSafeInteger(cacheReadTokens + exact.cacheReadTokens)) cacheReadsComplete = false;
        else cacheReadTokens += exact.cacheReadTokens;
        if (exact.cacheWriteTokens === undefined || !Number.isSafeInteger(exact.cacheWriteTokens) || exact.cacheWriteTokens < 0 || !Number.isSafeInteger(cacheWriteTokens + exact.cacheWriteTokens)) cacheWritesComplete = false;
        else cacheWriteTokens += exact.cacheWriteTokens;
      }
      const inputTokens = totalTokens - outputTokens;
      if (cacheReadsComplete && cacheWritesComplete && cacheReadTokens + cacheWriteTokens > inputTokens) return undefined;
      return Object.freeze({
        inputTokens, outputTokens, totalTokens,
        ...(cacheReadsComplete ? { cacheReadTokens } : {}),
        ...(cacheWritesComplete ? { cacheWriteTokens } : {}),
      });
    } catch {
      // A missing bundled meter or unsupported event shape is an explicit unknown, never estimated.
      return undefined;
    }
  }

  /** Trusted main-process projection of a host-created pending confirmation. */
  setConfirmation(confirmation: DshPendingConfirmation | null): void {
    this.#confirmation = confirmation ? { ...confirmation } : null;
    this.#emit();
  }

  async send(input: string): Promise<true> {
    if (this.#closed) throw new DshChatFailure("DSH_CHAT_CLOSED", "chat service is closed");
    const text = typeof input === "string" ? input.trim() : "";
    if (!text || text.length > MAX_INPUT_CHARS) throw new DshChatFailure("DSH_CHAT_INVALID_INPUT", "message must contain 1 to 16000 characters");
    await this.#ensureStarted();
    if (this.#phase === "running") throw new DshChatFailure("DSH_CHAT_BUSY", "an answer is already in progress");
    const optimistic: DshChatMessage = { id: `local-${randomUUID()}`, role: "user", text };
    this.#messages.push(optimistic);
    this.#turnEvents.length = 0;
    this.#phase = "running";
    this.#error = null;
    this.#activity = null;
    this.#emit();
    try {
      const supervisor = this.#supervisor;
      if (!supervisor) throw new DshChatFailure("DSH_CHAT_UNAVAILABLE", "runtime was not started");
      await supervisor.request("session/prompt", {
        sessionId: this.#sessionId,
        contentBlocks: [{ type: "text", text }],
      });
      return true;
    } catch (error) {
      const index = this.#messages.findIndex((message) => message.id === optimistic.id);
      if (index >= 0) this.#messages.splice(index, 1);
      this.#phase = "ready";
      this.#error = "未能把消息交给本地运行时。";
      this.#emit();
      this.#settle("DSH_CHAT_SEND_FAILED", "message was not accepted");
      throw error;
    }
  }

  /** Resolves only after official whole-agent idle for the active reply. */
  whenIdle(timeoutMs = 120_000): Promise<void> {
    if (this.#phase !== "running") return Promise.resolve();
    if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) return Promise.reject(new DshChatFailure("DSH_CHAT_INVALID_TIMEOUT", "timeout must be positive"));
    return new Promise<void>((resolve, reject) => {
      const waiter: IdleWaiter = { resolve, reject };
      const timer = setTimeout(() => {
        if (!this.#waiters.delete(waiter)) return;
        reject(new DshChatFailure("DSH_CHAT_IDLE_TIMEOUT", "runtime did not become idle in time"));
      }, timeoutMs);
      this.#waiters.add({
        resolve: () => { clearTimeout(timer); resolve(); },
        reject: (reason) => { clearTimeout(timer); reject(reason); },
      });
    });
  }

  /** Trusted UI stop: abort the in-flight official run by closing its runtime; next send starts a fresh one. */
  async cancel(timeoutMs = 5_000): Promise<boolean> {
    if (this.#closed) throw new DshChatFailure("DSH_CHAT_CLOSED", "chat service is closed");
    if (this.#phase !== "running" || !this.#supervisor) return false;
    const supervisor = this.#supervisor;
    this.#cancelling = true;
    this.#activity = "正在停止当前回复…";
    this.#emit();
    try {
      await supervisor.shutdown(timeoutMs);
      this.#sessionId = `session-${randomUUID()}`;
      this.#phase = "ready";
      this.#activity = null;
      this.#error = null;
      this.#emit();
      this.#settle("DSH_CHAT_CANCELLED", "the reply was stopped by the user");
      return true;
    } finally {
      this.#cancelling = false;
    }
  }

  async shutdown(timeoutMs?: number): Promise<DshRuntimeExit> {
    this.#closed = true;
    const supervisor = this.#supervisor;
    this.#phase = "starting";
    this.#activity = null;
    this.#emit();
    try {
      const outcome = supervisor ? await supervisor.shutdown(timeoutMs) : { code: 0, signal: null, graceful: true };
      this.#phase = "exited";
      this.#confirmation = null;
      this.#emit();
      this.#settle("DSH_CHAT_EXITED", "runtime exited before the reply became idle");
      return outcome;
    } finally {
      await this.#onShutdown?.();
    }
  }

  async #ensureStarted(): Promise<void> {
    if (this.#startPromise) return this.#startPromise;
    if (this.#supervisor?.state === "ready") return;
    this.#phase = "starting";
    this.#error = null;
    this.#emit();
    const supervisor = new DshRuntimeSupervisor({
      ...this.#runtime,
      onNotification: (method, params) => { this.#onNotification(method, params); },
    });
    this.#supervisor = supervisor;
    this.#startPromise = supervisor.start().then(() => {
      this.#phase = "ready";
      this.#emit();
    }, (error: unknown) => {
      this.#phase = "failed";
      this.#error = "本地官方运行时未能启动。";
      this.#emit();
      throw error;
    }).finally(() => { this.#startPromise = null; });
    return this.#startPromise;
  }

  #onNotification(method: string, params: unknown): void {
    if (this.#cancelling) return;
    if (!isRecord(params) || params.sessionId !== this.#sessionId) return;
    if (method === "session.status") {
      if (params.status === "running") {
        this.#phase = "running";
        this.#emit();
      } else if (params.status === "idle") {
        this.#phase = "ready";
        this.#activity = null;
        this.#emit();
        this.#settle();
      }
      return;
    }
    if (method !== "session.event" || !isRecord(params.event)) return;
    const event = params.event;
    this.#turnEvents.push(event);
    this.#usageEvents.push(event);
    const data = isRecord(event.data) ? event.data : null;
    if (!data) return;
    if (event.type === "assistant/message" && isRecord(data.message) && Array.isArray(data.message.content)) {
      const text = data.message.content
        .filter(isRecord)
        .filter((block) => block.type === "text" && typeof block.text === "string")
        .map((block) => block.text as string)
        .join("");
      if (text) {
        const id = typeof data.message.id === "string" ? data.message.id : `assistant-${String(event.seq ?? randomUUID())}`;
        this.#messages.push({ id, role: "assistant", text });
        this.#emit();
      }
    } else if (event.type === "tool/call" && typeof data.name === "string") {
      this.#activity = `正在处理：${data.name.slice(0, 80)}`;
      const callId = typeof data.callId === "string" ? data.callId : `anonymous-${String(event.seq ?? randomUUID())}`;
      const index = this.#messages.push({ id: `tool-${callId}`, role: "tool", name: data.name.slice(0, 80), text: "正在执行…", status: "running" }) - 1;
      this.#toolMessages.set(callId, index);
      this.#emit();
    } else if (event.type === "tool/result" && isRecord(data.message)) {
      const source = isRecord(data.message.source) ? data.message.source : null;
      const callId = typeof source?.callId === "string" ? source.callId : typeof data.message.toolCallId === "string" ? data.message.toolCallId : "";
      const output = Array.isArray(data.message.content)
        ? data.message.content.filter(isRecord).filter(block => block.type === "text" && typeof block.text === "string").map(block => block.text as string).join("")
        : "";
      const failed = data.message.isError === true;
      const index = this.#toolMessages.get(callId);
      const previous = index === undefined ? null : this.#messages[index] ?? null;
      let artifact: DshChatArtifact | undefined;
      if (!failed && previous && (previous.name === "illustration_render" || previous.name === "image_draw")) {
        const shown = /^已渲染并在左侧对话展示图片「[^」]+」\(artifact ([a-f0-9-]{36})\)/.exec(output);
        if (shown) artifact = this.#resolveArtifact?.(shown[1]) ?? undefined;
        else {
          try {
            const result = JSON.parse(output) as Record<string, unknown>;
            if (result.status === "rendered" && typeof result.artifactId === "string") artifact = this.#resolveArtifact?.(result.artifactId) ?? undefined;
          } catch { artifact = undefined; }
        }
      }
      const projected = projectToolResult(previous?.name, failed, output, artifact);
      const updated: DshChatMessage = {
        ...(previous ?? { id: `tool-${callId || randomUUID()}`, role: "tool", name: "tool" }),
        text: projected.text, status: projected.status, ...(projected.artifact ? { artifact: projected.artifact } : {}),
      };
      if (index === undefined) {
        this.#toolMessages.set(callId, this.#messages.push(updated) - 1);
      } else {
        this.#messages[index] = updated;
      }
      this.#activity = `已处理：${previous?.name?.slice(0, 80) ?? "工具"}`;
      this.#emit();
    } else if (event.type === "turn/end" && isRecord(data.reason)) {
      if (data.reason.kind === "error") {
        this.#error = "本轮处理未完成，请检查模型配置后重试。";
        this.#emit();
      } else if (data.reason.kind === "max-tokens") {
        this.#error = "本轮达到模型输出上限，任务尚未完成。请重试，或把请求拆成更小的步骤。";
        this.#emit();
      }
    }
  }

  #settle(code?: string, message?: string): void {
    for (const waiter of this.#waiters) {
      this.#waiters.delete(waiter);
      if (code && message) waiter.reject(new DshChatFailure(code, message));
      else waiter.resolve();
    }
  }

  #emit(): void {
    try { this.#onSnapshot?.(this.snapshot()); } catch { /* observer failure must not corrupt runtime state */ }
  }
}
