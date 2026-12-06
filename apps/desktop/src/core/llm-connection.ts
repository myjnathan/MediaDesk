import {
  BriefingConfigError,
  MissingApiKeyError,
} from "./briefing-engine.ts";

export interface LlmProbeConfig {
  apiKey: string;
  model: string;
  baseUrl?: string;
}

export interface LlmProbeResult {
  ok: boolean;
  latencyMs: number;
  model: string;
  status?: number;
  message?: string;
}

export interface LlmProbeOptions {
  fetchImpl?: typeof fetch;
  now?: () => number;
  timeoutMs?: number;
}

const DEFAULT_BASE_URL = "https://api.openai.com/v1";
const DEFAULT_PROBE_TIMEOUT_MS = 15000;

function normalizeBaseUrl(baseUrl: string | undefined): string {
  return (baseUrl ?? "").trim().replace(/\/+$/, "") || DEFAULT_BASE_URL;
}

export async function probeLlmConnection(
  config: LlmProbeConfig,
  options: LlmProbeOptions = {},
): Promise<LlmProbeResult> {
  const apiKey = typeof config.apiKey === "string" ? config.apiKey.trim() : "";
  if (apiKey.length === 0) throw new MissingApiKeyError();
  const model = typeof config.model === "string" ? config.model.trim() : "";
  if (model.length === 0) throw new BriefingConfigError();

  const fetchImpl = options.fetchImpl ?? fetch;
  const now = options.now ?? (() => Date.now());
  const timeoutMs = options.timeoutMs ?? DEFAULT_PROBE_TIMEOUT_MS;
  const url = `${normalizeBaseUrl(config.baseUrl)}/chat/completions`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const startedAt = now();

  let response: Response;
  try {
    response = await fetchImpl(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model,
        max_tokens: 8,
        messages: [{ role: "user", content: "ping" }],
      }),
      signal: controller.signal,
    });
  } catch (error) {
    const aborted = error instanceof Error && error.name === "AbortError";
    return {
      ok: false,
      latencyMs: Math.max(0, now() - startedAt),
      model,
      message: aborted ? "请求超时，请检查 Base URL 与网络" : "网络请求失败",
    };
  } finally {
    clearTimeout(timer);
  }

  const latencyMs = Math.max(0, now() - startedAt);

  if (!response.ok) {
    return {
      ok: false,
      latencyMs,
      model,
      status: response.status,
      message: `LLM 服务返回 HTTP ${response.status}`,
    };
  }

  try {
    await response.json();
  } catch {
    return {
      ok: false,
      latencyMs,
      model,
      status: response.status,
      message: "响应不是合法的 JSON",
    };
  }

  return { ok: true, latencyMs, model, status: response.status };
}
