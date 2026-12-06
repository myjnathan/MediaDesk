import type { AccountMetricSnapshot, PlatformId } from "../adapters/platforms.ts";
import { SUPPORTED_PLATFORMS } from "../adapters/platforms.ts";

export interface BriefingByokConfig {
  apiKey: string;
  model: string;
  baseUrl?: string;
  temperature?: number;
  maxTokens?: number;
  timeoutMs?: number;
}

export interface LlmChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface LlmClient {
  complete(prompt: string, config: BriefingByokConfig): Promise<string>;
  completeChat?(messages: LlmChatMessage[], config: BriefingByokConfig): Promise<string>;
}

export type DailyBriefing = {
  status: "generated" | "no_data";
  generatedAt: string;
  model: string;
  summary: string;
  sourceCount: number;
};

export class MissingApiKeyError extends Error {
  constructor() {
    super("MissingApiKeyError: apiKey is required for BYOK briefings");
    this.name = "MissingApiKeyError";
  }
}

export class BriefingConfigError extends Error {
  constructor(message = "model is required for BYOK briefings") {
    super(`BriefingConfigError: ${message}`);
    this.name = "BriefingConfigError";
  }
}

export type BriefingUpstreamReason = "network" | "timeout" | "http" | "malformed" | "empty";

export interface BriefingUpstreamDetail {
  provider?: string;
  providerMessage?: string;
  providerCode?: string;
}

export class BriefingUpstreamError extends Error {
  readonly status: number;
  readonly reason: BriefingUpstreamReason;
  readonly provider: string;
  readonly providerMessage?: string;
  readonly providerCode?: string;

  constructor(reason: BriefingUpstreamReason, status = 0, detail: BriefingUpstreamDetail = {}) {
    const suffix = status ? ` status=${status}` : "";
    const provider = detail.provider ?? "LLM";
    super(`BriefingUpstreamError: ${provider} ${reason}${suffix}`);
    this.name = "BriefingUpstreamError";
    this.status = status;
    this.reason = reason;
    this.provider = provider;
    this.providerMessage = detail.providerMessage;
    this.providerCode = detail.providerCode;
  }
}

export function detectLlmProvider(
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

export function parseLlmErrorPayload(body: string): LlmProviderErrorPayload {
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
      // Non-JSON bodies fall back to the truncated raw text.
    }
  }
  return { message: [...text].slice(0, 300).join("") };
}

const NO_DATA_SUMMARY = "暂无可用平台数据，请先完成至少一个平台的同步。";

function latestPerPlatform(
  snapshots: AccountMetricSnapshot[],
): Map<PlatformId, AccountMetricSnapshot> {
  const latest = new Map<PlatformId, AccountMetricSnapshot>();
  for (const snapshot of snapshots) {
    const existing = latest.get(snapshot.platform);
    if (!existing || Date.parse(snapshot.syncedAt) > Date.parse(existing.syncedAt)) {
      latest.set(snapshot.platform, snapshot);
    }
  }
  return latest;
}

export function buildBriefingPrompt(snapshots: AccountMetricSnapshot[]): string {
  const latest = latestPerPlatform(snapshots);
  const rows: string[] = [];
  for (const descriptor of SUPPORTED_PLATFORMS) {
    const snapshot = latest.get(descriptor.id);
    if (!snapshot) continue;
    rows.push(
      `${rows.length + 1}. ${descriptor.displayName} (${descriptor.id}) | 账号: ${snapshot.accountName} | 粉丝: ${snapshot.followers} | 近7日浏览: ${snapshot.viewsLast7d} | 同步时间: ${snapshot.syncedAt}`,
    );
  }

  return [
    "你是 CreatorHub 的创作者数据助手。",
    "请根据下面各平台的最新账号指标，用中文写一份每日简报：先总结整体趋势，再逐平台点评，最后给出 1-3 条可执行建议。",
    "平台数据：",
    rows.length > 0 ? rows.join("\n") : "(暂无平台数据)",
  ].join("\n");
}

export class BriefingEngine {
  readonly #client: LlmClient;
  readonly #now: () => Date;

  constructor(client: LlmClient, now: () => Date = () => new Date()) {
    this.#client = client;
    this.#now = now;
  }

  async generate(
    snapshots: AccountMetricSnapshot[],
    config: BriefingByokConfig,
  ): Promise<DailyBriefing> {
    const apiKey = typeof config.apiKey === "string" ? config.apiKey.trim() : "";
    if (apiKey.length === 0) {
      throw new MissingApiKeyError();
    }
    const model = typeof config.model === "string" ? config.model.trim() : "";
    if (model.length === 0) {
      throw new BriefingConfigError();
    }

    const generatedAt = this.#now().toISOString();
    const sourceCount = latestPerPlatform(snapshots).size;

    if (sourceCount === 0) {
      return {
        status: "no_data",
        generatedAt,
        model,
        summary: NO_DATA_SUMMARY,
        sourceCount: 0,
      };
    }

    const summary = await this.#client.complete(buildBriefingPrompt(snapshots), {
      ...config,
      apiKey,
      model,
    });

    return {
      status: "generated",
      generatedAt,
      model,
      summary,
      sourceCount,
    };
  }
}

const OPENAI_SYSTEM_PROMPT =
  "你是 CreatorHub 的专业创作者运营助手，请用简体中文输出简洁、可执行的每日简报。";
const DEFAULT_BASE_URL = "https://api.openai.com/v1";
const DEFAULT_TEMPERATURE = 0.2;
export const DEFAULT_MAX_TOKENS = 4096;
export const DEFAULT_TIMEOUT_MS = 60000;

function completionRequest(prompt: string): LlmChatMessage[] {
  return [
    { role: "system", content: OPENAI_SYSTEM_PROMPT },
    { role: "user", content: prompt },
  ];
}

async function requestCompletion(
  messages: LlmChatMessage[],
  config: BriefingByokConfig,
  fetchImpl: typeof fetch,
): Promise<string> {
  const baseUrl = (config.baseUrl ?? "").trim().replace(/\/+$/, "") || DEFAULT_BASE_URL;
  const url = `${baseUrl}/chat/completions`;
  const provider = detectLlmProvider(baseUrl, config.model);
  const temperature = config.temperature ?? DEFAULT_TEMPERATURE;
  const maxTokens = config.maxTokens ?? DEFAULT_MAX_TOKENS;
  const timeoutMs = config.timeoutMs ?? DEFAULT_TIMEOUT_MS;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  let response: Response;
  try {
    response = await fetchImpl(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: config.model,
        temperature,
        max_tokens: maxTokens,
        messages,
      }),
      signal: controller.signal,
    });
  } catch (error) {
    const aborted = error instanceof Error && error.name === "AbortError";
    throw new BriefingUpstreamError(aborted ? "timeout" : "network", 0, { provider });
  } finally {
    clearTimeout(timer);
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

  const choices = (payload as { choices?: Array<{ message?: { content?: unknown } }> }).choices;
  const content = choices?.[0]?.message?.content;
  if (typeof content !== "string" || content.trim().length === 0) {
    throw new BriefingUpstreamError("empty", response.status, { provider });
  }
  return content;
}

export function createOpenAiCompatibleClient(fetchImpl: typeof fetch = fetch): LlmClient {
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
  };
}
