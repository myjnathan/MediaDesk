import {
  BriefingConfigError,
  BriefingUpstreamError,
  MissingApiKeyError,
  type BriefingByokConfig,
  type BriefingUpstreamDetail,
  type BriefingUpstreamReason,
  type LlmChatMessage,
  type LlmClient,
} from "../../../../packages/core/src/agent/llm-contract.ts";

export { BriefingConfigError, BriefingUpstreamError, MissingApiKeyError };
export type {
  BriefingByokConfig,
  BriefingUpstreamDetail,
  BriefingUpstreamReason,
  LlmChatMessage,
  LlmClient,
};

function detectLlmProvider(
  baseUrl: string | undefined,
  model?: string,
): string {
  const normalized = (baseUrl ?? "").toLowerCase();
  if (normalized.includes("deepseek")) return "DeepSeek";
  if (normalized.includes("openai.com")) return "OpenAI";
  if (normalized.includes("11434") || normalized.includes("ollama")) return "Ollama";
  const modelName = (model ?? "").toLowerCase();
  if (modelName.startsWith("deepseek")) return "DeepSeek";
  if (/^(gpt-|o1|o3|o4)/.test(modelName)) return "OpenAI";
  return "LLM";
}

export interface LlmProviderErrorPayload {
  message: string;
  code?: string;
}

function parseLlmErrorPayload(body: string): LlmProviderErrorPayload {
  const text = body.trim();
  if (text.length > 0) {
    try {
      const parsed: unknown = JSON.parse(text);
      if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)) {
        const record = parsed as Record<string, unknown>;
        const error = record.error;
        if (typeof error === "string" && error.trim().length > 0) {
          return { message: error.trim() };
        }
        if (typeof error === "object" && error !== null && !Array.isArray(error)) {
          const detail = error as Record<string, unknown>;
          const message =
            typeof detail.message === "string" && detail.message.trim().length > 0
              ? detail.message.trim()
              : typeof detail.type === "string"
                ? detail.type
                : undefined;
          const code =
            typeof detail.code === "string"
              ? detail.code
              : typeof detail.code === "number"
                ? String(detail.code)
                : undefined;
          if (message) return { message, ...(code ? { code } : {}) };
        }
        if (typeof record.message === "string" && record.message.trim().length > 0) {
          return { message: record.message.trim() };
        }
      }
    } catch {
      return { message: [...text].slice(0, 300).join("") };
    }
  }
  return { message: [...text].slice(0, 300).join("") };
}

const OPENAI_SYSTEM_PROMPT =
  "你是 CreatorHub 的专业创作者运营助手，请用简体中文输出简洁、可执行的每日简报。";
const DEFAULT_BASE_URL = "https://api.openai.com/v1";
const DEFAULT_TEMPERATURE = 0.2;
const DEFAULT_MAX_TOKENS = 4096;
const DEFAULT_TIMEOUT_MS = 60000;

function completionRequest(prompt: string): LlmChatMessage[] {
  return [
    { role: "system", content: OPENAI_SYSTEM_PROMPT },
    { role: "user", content: prompt },
  ];
}

export type LlmToolDefinition = { type: "function"; function: { name: string; description?: string; parameters?: Record<string, unknown> } };
export type LlmToolCall = { id: string; type: "function"; function: { name: string; arguments: string } };
export type LlmToolMessage = { role: "system" | "user" | "assistant" | "tool"; content: string | null; tool_calls?: LlmToolCall[]; tool_call_id?: string; name?: string };
export type ToolCallTrace = { id: string; name: string; arguments: string; result: string };
export type ToolLoopResult = { content: string; messages: LlmToolMessage[]; toolCalls: ToolCallTrace[]; turns: number };
export type ToolChatChoice = "auto" | "none" | "required" | { type: "function"; function: { name: string } };
export type ToolChatConfig = BriefingByokConfig & { tools?: LlmToolDefinition[]; toolChoice?: ToolChatChoice };
export interface ToolCapableClient extends LlmClient {
  completeToolChat(messages: LlmToolMessage[], config: ToolChatConfig): Promise<{ content: string; toolCalls: LlmToolCall[] }>;
}
export interface CompleteWithToolsOptions { tools?: LlmToolDefinition[]; toolChoice?: ToolChatChoice; maxTurns?: number; signal?: AbortSignal }

function abortError(): Error {
  const error = new Error("Aborted");
  error.name = "AbortError";
  return error;
}

function parseToolCalls(raw: unknown, provider: string, status: number): LlmToolCall[] {
  const malformed = () => new BriefingUpstreamError("malformed", status, { provider });
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) throw malformed();
  return raw.map(value => {
    if (!value || typeof value !== "object" || Array.isArray(value)) throw malformed();
    const call = value as Record<string, unknown>;
    const fn = call.function;
    if (typeof call.id !== "string" || !call.id || !fn || typeof fn !== "object" || Array.isArray(fn)) throw malformed();
    const target = fn as Record<string, unknown>;
    if (typeof target.name !== "string" || !target.name || typeof target.arguments !== "string") throw malformed();
    return { id: call.id, type: "function" as const, function: { name: target.name, arguments: target.arguments } };
  });
}

async function postChat(
  messages: LlmChatMessage[] | LlmToolMessage[],
  config: BriefingByokConfig,
  fetchImpl: typeof fetch,
  tools?: LlmToolDefinition[],
  toolChoice?: ToolChatChoice,
): Promise<{ content: string; toolCalls: LlmToolCall[] }> {
  const baseUrl = (config.baseUrl ?? "").trim().replace(/\/+$/, "") || DEFAULT_BASE_URL;
  const url = `${baseUrl}/chat/completions`;
  const provider = detectLlmProvider(baseUrl, config.model);
  const temperature = config.temperature ?? DEFAULT_TEMPERATURE;
  const maxTokens = config.maxTokens ?? DEFAULT_MAX_TOKENS;
  const timeoutMs = config.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const external = config.signal;
  if (external?.aborted) throw abortError();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const relay = () => controller.abort();
  external?.addEventListener("abort", relay, { once: true });
  let response: Response;
  try {
    const body: Record<string, unknown> = { model: config.model, temperature, max_tokens: maxTokens, messages };
    if (tools && tools.length > 0) body.tools = tools;
    if (toolChoice !== undefined) body.tool_choice = toolChoice;
    response = await fetchImpl(url, {
      method: "POST",
      headers: { Authorization: `Bearer ${config.apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
  } catch (error) {
    if (external?.aborted) throw abortError();
    const aborted = error instanceof Error && error.name === "AbortError";
    throw new BriefingUpstreamError(aborted ? "timeout" : "network", 0, { provider });
  } finally {
    clearTimeout(timer);
    external?.removeEventListener("abort", relay);
  }
  if (!response.ok) {
    let body = "";
    try {
      body = await response.text();
    } catch {
      body = "";
    }
    const parsed = parseLlmErrorPayload(body);
    throw new BriefingUpstreamError("http", response.status, {
      provider,
      ...(parsed.message ? { providerMessage: parsed.message } : {}),
      ...(parsed.code ? { providerCode: parsed.code } : {}),
    });
  }
  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new BriefingUpstreamError("malformed", response.status, { provider });
  }
  const choices = (payload as { choices?: unknown }).choices;
  if (!Array.isArray(choices) || choices.length === 0) throw new BriefingUpstreamError("empty", response.status, { provider });
  const message = (choices[0] as { message?: unknown } | undefined)?.message;
  if (!message || typeof message !== "object" || Array.isArray(message)) throw new BriefingUpstreamError("empty", response.status, { provider });
  const record = message as Record<string, unknown>;
  const toolCalls = parseToolCalls(record.tool_calls, provider, response.status);
  const content = typeof record.content === "string" ? record.content : "";
  if (toolCalls.length > 0) return { content, toolCalls };
  if (content.trim().length === 0) throw new BriefingUpstreamError("empty", response.status, { provider });
  return { content, toolCalls };
}

async function requestCompletion(
  messages: LlmChatMessage[],
  config: BriefingByokConfig,
  fetchImpl: typeof fetch,
): Promise<string> {
  return (await postChat(messages, config, fetchImpl)).content;
}

export function createOpenAiCompatibleClient(fetchImpl: typeof fetch = fetch): ToolCapableClient {
  return {
    complete(prompt, config) {
      return requestCompletion(completionRequest(prompt), config, fetchImpl);
    },
    completeChat(messages, config) {
      const withSystem =
        messages.length > 0 && messages[0]!.role === "system"
          ? messages
          : [{ role: "system" as const, content: OPENAI_SYSTEM_PROMPT }, ...messages];
      return requestCompletion(withSystem, config, fetchImpl);
    },
    completeToolChat(messages, config) {
      return postChat(messages, config, fetchImpl, config.tools, config.toolChoice);
    },
  };
}

export async function completeWithTools(
  client: LlmClient | ToolCapableClient,
  messages: LlmToolMessage[],
  config: BriefingByokConfig,
  executeTool: (call: LlmToolCall) => Promise<string> | string,
  options: CompleteWithToolsOptions = {},
): Promise<ToolLoopResult> {
  const maxTurns = Math.max(1, Math.min(options.maxTurns ?? 4, 8));
  const provider = detectLlmProvider(config.baseUrl, config.model);
  const signal = options.signal ?? config.signal;
  const conversation: LlmToolMessage[] = messages.map(message => ({ ...message }));
  const trace: ToolCallTrace[] = [];
  const toolChat = (client as Partial<ToolCapableClient>).completeToolChat;
  for (let turn = 1; turn <= maxTurns; turn += 1) {
    if (signal?.aborted) throw abortError();
    let answer: { content: string; toolCalls: LlmToolCall[] };
    if (toolChat) {
      answer = await toolChat.call(client, conversation, {
        ...config,
        signal,
        ...(options.tools && options.tools.length > 0 ? { tools: options.tools } : {}),
        ...(options.toolChoice !== undefined && turn === 1 ? { toolChoice: options.toolChoice } : {}),
      });
    } else {
      const prompt = conversation.map(message => `${message.role}: ${message.content ?? ""}`).join("\n");
      const content = client.completeChat
        ? await client.completeChat(
          conversation.filter(message => message.role !== "tool").map(message => ({
            role: message.role as "system" | "user" | "assistant",
            content: message.content ?? "",
          })),
          { ...config, signal },
        )
        : await client.complete(prompt, { ...config, signal });
      answer = { content, toolCalls: [] };
    }
    const calls = answer.toolCalls ?? [];
    if (calls.length === 0) {
      conversation.push({ role: "assistant", content: answer.content });
      return { content: answer.content, messages: conversation, toolCalls: trace, turns: turn };
    }
    if (turn === maxTurns) {
      throw new BriefingUpstreamError("malformed", 0, { provider, providerMessage: "tool call limit exceeded" });
    }
    conversation.push({ role: "assistant", content: answer.content || null, tool_calls: calls });
    for (const call of calls) {
      if (signal?.aborted) throw abortError();
      const text = String(await executeTool(call));
      trace.push({ id: call.id, name: call.function.name, arguments: call.function.arguments, result: text });
      conversation.push({ role: "tool", tool_call_id: call.id, content: text });
    }
  }
  throw new BriefingUpstreamError("malformed", 0, { provider, providerMessage: "tool call limit exceeded" });
}
