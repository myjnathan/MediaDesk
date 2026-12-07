import { completeSimple } from "@mariozechner/pi-ai";
import type {
  Api,
  AssistantMessage,
  Context,
  Message,
  Model,
  SimpleStreamOptions,
} from "@mariozechner/pi-ai";
import {
  BriefingConfigError,
  BriefingUpstreamError,
  MissingApiKeyError,
  type BriefingByokConfig,
  type LlmChatMessage,
  type LlmClient,
} from "./llm-contract.ts";
import { resolvePiModel } from "./pi-model.ts";

export type PiCompletionRunner = (
  model: Model<Api>,
  context: Context,
  options?: SimpleStreamOptions,
) => Promise<AssistantMessage>;

export interface PiLlmClientOptions {
  /** Injectable pi-ai transport; defaults to completeSimple. */
  runner?: PiCompletionRunner;
}

const DEFAULT_SYSTEM_PROMPT =
  "你是 CreatorHub 的专业创作者运营助手，请用简体中文输出简洁、可执行的每日简报。";
const DEFAULT_MAX_TOKENS = 4096;
const DEFAULT_TIMEOUT_MS = 60000;

const defaultRunner: PiCompletionRunner = (model, context, options) =>
  completeSimple(model, context, options);

function emptyUsage(): AssistantMessage["usage"] {
  return {
    input: 0,
    output: 0,
    cacheRead: 0,
    cacheWrite: 0,
    totalTokens: 0,
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
  };
}

function toPiMessage(message: LlmChatMessage, model: Model<Api>): Message {
  if (message.role === "assistant") {
    return {
      role: "assistant",
      content: [{ type: "text", text: message.content }],
      api: model.api,
      provider: model.provider,
      model: model.id,
      usage: emptyUsage(),
      stopReason: "stop",
      timestamp: Date.now(),
    };
  }
  return { role: "user", content: message.content, timestamp: Date.now() };
}

function buildContext(messages: LlmChatMessage[], model: Model<Api>): Context {
  const systemParts: string[] = [];
  const chat: LlmChatMessage[] = [];
  for (const message of messages) {
    if (message.role === "system") systemParts.push(message.content);
    else chat.push(message);
  }
  const context: Context = { messages: chat.map((message) => toPiMessage(message, model)) };
  if (systemParts.length > 0) context.systemPrompt = systemParts.join("\n\n");
  return context;
}

function redact(text: string, apiKey: string): string {
  let result = text;
  if (apiKey.length >= 4) result = result.split(apiKey).join("***");
  result = result.replace(/sk-[A-Za-z0-9_-]{8,}/g, "sk-***");
  return [...result].slice(0, 300).join("");
}

function statusFromText(text: string): number {
  const match = /^\s*(\d{3})\b/.exec(text);
  return match ? Number(match[1]) : 0;
}

function extractStatus(error: unknown): number {
  if (typeof error !== "object" || error === null) return 0;
  const record = error as Record<string, unknown>;
  for (const key of ["status", "statusCode"]) {
    const value = record[key];
    if (typeof value === "number" && Number.isFinite(value) && value > 0) return value;
  }
  const response = record.response;
  if (typeof response === "object" && response !== null) {
    const status = (response as { status?: unknown }).status;
    if (typeof status === "number" && status > 0) return status;
  }
  if (typeof record.message === "string") return statusFromText(record.message);
  return 0;
}

function extractCode(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null) return undefined;
  const record = error as Record<string, unknown>;
  if (typeof record.code === "string" && record.code.length > 0) return record.code;
  const nested = record.error;
  if (typeof nested === "object" && nested !== null) {
    const code = (nested as Record<string, unknown>).code;
    if (typeof code === "string" && code.length > 0) return code;
    if (typeof code === "number") return String(code);
  }
  return undefined;
}

function isAbort(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false;
  const record = error as Record<string, unknown>;
  const name = typeof record.name === "string" ? record.name : "";
  const code = typeof record.code === "string" ? record.code : "";
  if (name === "AbortError" || name === "APIUserAbortError" || name === "TimeoutError") return true;
  if (code === "ABORT_ERR" || code === "ETIMEDOUT") return true;
  return typeof record.message === "string" && /aborted|timed? ?out/i.test(record.message);
}

function normalizeThrown(error: unknown, provider: string, apiKey: string): BriefingUpstreamError {
  if (error instanceof BriefingUpstreamError) return error;
  const aborted = isAbort(error);
  const status = extractStatus(error);
  const reason = aborted ? "timeout" : status > 0 ? "http" : "network";
  const message =
    error instanceof Error ? error.message : typeof error === "string" ? error : "";
  const code = extractCode(error);
  return new BriefingUpstreamError(reason, aborted ? 0 : status, {
    provider,
    ...(message.length > 0 ? { providerMessage: redact(message, apiKey) } : {}),
    ...(code ? { providerCode: code } : {}),
  });
}

function finishMessage(
  message: AssistantMessage,
  provider: string,
  apiKey: string,
): string {
  if (message.stopReason === "aborted") {
    throw new BriefingUpstreamError("timeout", 0, { provider });
  }
  if (message.stopReason === "error") {
    const detail = typeof message.errorMessage === "string" ? message.errorMessage : "";
    const status = statusFromText(detail);
    throw new BriefingUpstreamError("http", status, {
      provider,
      ...(detail.length > 0 ? { providerMessage: redact(detail, apiKey) } : {}),
    });
  }
  const text = message.content
    .filter((block) => block.type === "text")
    .map((block) => block.text)
    .join("");
  if (text.trim().length === 0) {
    throw new BriefingUpstreamError("empty", 0, { provider });
  }
  return text;
}

async function execute(
  messages: LlmChatMessage[],
  config: BriefingByokConfig,
  runner: PiCompletionRunner,
): Promise<string> {
  const apiKey = typeof config.apiKey === "string" ? config.apiKey.trim() : "";
  if (apiKey.length === 0) throw new MissingApiKeyError();
  const modelId = typeof config.model === "string" ? config.model.trim() : "";
  if (modelId.length === 0) throw new BriefingConfigError();

  const { label, model } = resolvePiModel({ ...config, apiKey, model: modelId });
  const context = buildContext(messages, model);
  const timeoutMs = config.timeoutMs ?? DEFAULT_TIMEOUT_MS;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let message: AssistantMessage;
  try {
    message = await runner(model, context, {
      apiKey,
      signal: controller.signal,
      timeoutMs,
      maxRetries: 0,
      ...(config.temperature !== undefined ? { temperature: config.temperature } : {}),
      maxTokens: config.maxTokens ?? DEFAULT_MAX_TOKENS,
    });
  } catch (error) {
    throw normalizeThrown(error, label, apiKey);
  } finally {
    clearTimeout(timer);
  }
  return finishMessage(message, label, apiKey);
}

/**
 * LlmClient backed by @mariozechner/pi-ai's completeSimple transport. Maps
 * upstream failures onto the shared BriefingUpstreamError contract and never
 * exposes the API key in error text.
 */
export function createPiLlmClient(options: PiLlmClientOptions = {}): LlmClient {
  const runner = options.runner ?? defaultRunner;
  return {
    complete(prompt, config) {
      return execute(
        [
          { role: "system", content: DEFAULT_SYSTEM_PROMPT },
          { role: "user", content: prompt },
        ],
        config,
        runner,
      );
    },
    completeChat(messages, config) {
      const withSystem =
        messages.length > 0 && messages[0]!.role === "system"
          ? messages
          : [{ role: "system" as const, content: DEFAULT_SYSTEM_PROMPT }, ...messages];
      return execute(withSystem, config, runner);
    },
  };
}
