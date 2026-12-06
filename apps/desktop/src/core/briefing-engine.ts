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

export interface LlmClient {
  complete(prompt: string, config: BriefingByokConfig): Promise<string>;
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

export class BriefingUpstreamError extends Error {
  readonly status: number;

  constructor(reason: string, status = 0) {
    super(`BriefingUpstreamError: ${reason}${status ? ` status=${status}` : ""}`);
    this.name = "BriefingUpstreamError";
    this.status = status;
  }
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

export function createOpenAiCompatibleClient(fetchImpl: typeof fetch = fetch): LlmClient {
  return {
    async complete(prompt, config) {
      const baseUrl =
        (config.baseUrl ?? "").trim().replace(/\/+$/, "") || DEFAULT_BASE_URL;
      const url = `${baseUrl}/chat/completions`;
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
            messages: [
              { role: "system", content: OPENAI_SYSTEM_PROMPT },
              { role: "user", content: prompt },
            ],
          }),
          signal: controller.signal,
        });
      } catch {
        throw new BriefingUpstreamError("network request failed");
      } finally {
        clearTimeout(timer);
      }

      if (!response.ok) {
        throw new BriefingUpstreamError("upstream rejected request", response.status);
      }

      let payload: unknown;
      try {
        payload = await response.json();
      } catch {
        throw new BriefingUpstreamError("invalid JSON response", response.status);
      }

      const choices = (payload as { choices?: Array<{ message?: { content?: unknown } }> }).choices;
      const content = choices?.[0]?.message?.content;
      if (typeof content !== "string" || content.trim().length === 0) {
        throw new BriefingUpstreamError("missing completion content", response.status);
      }
      return content;
    },
  };
}
