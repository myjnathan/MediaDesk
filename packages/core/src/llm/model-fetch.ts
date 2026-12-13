import type { FetchedModel, PiApiFormat } from "./provider-types.ts";

const FETCH_TIMEOUT_MS = 15_000;
const ERROR_BODY_MAX_CHARS = 512;

/**
 * Ported from CC Switch `model_fetch.rs`:
 * Known Anthropic/coding compatibility path suffixes, ordered longest-first so
 * `/api/anthropic` matches before `/anthropic`.
 */
const KNOWN_COMPAT_SUFFIXES = [
  "/api/claudecode",
  "/api/anthropic",
  "/apps/anthropic",
  "/api/coding",
  "/claudecode",
  "/anthropic",
  "/step_plan",
  "/coding",
  "/claude",
] as const;

const NON_CHAT_ENDPOINT_TYPES = new Set([
  "image-generation",
  "openai-video",
  "embeddings",
  "jina-rerank",
]);

export interface FetchModelsRequest {
  baseUrl: string;
  apiKey?: string;
  apiFormat?: PiApiFormat;
  customHeaders?: Record<string, string>;
  includeNonChatModels?: boolean;
}

export interface FetchModelsOptions {
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

function endsWithVersionSegment(url: string): boolean {
  return /\/v\d+(?:beta)?$/i.test(url);
}

function stripCompatSuffix(url: string): string | null {
  for (const suffix of KNOWN_COMPAT_SUFFIXES) {
    if (url.endsWith(suffix)) {
      return url.slice(0, url.length - suffix.length);
    }
  }
  return null;
}

export function buildModelsUrlCandidates(
  baseUrl: string,
  apiFormat?: PiApiFormat,
): string[] {
  const trimmed = baseUrl.trim().replace(/\/+$/, "");
  if (trimmed.length === 0) return [];

  if (apiFormat === "google-generative-ai") {
    const root = trimmed.replace(/\/(?:v1beta|v1)$/i, "");
    return [`${root}/v1beta/models?pageSize=1000`];
  }

  const candidates: string[] = [];
  if (endsWithVersionSegment(trimmed)) {
    candidates.push(`${trimmed}/models`);
    if (!trimmed.endsWith("/v1")) {
      candidates.push(`${trimmed}/v1/models`);
    }
  } else {
    candidates.push(`${trimmed}/v1/models`);
  }

  const stripped = stripCompatSuffix(trimmed);
  if (stripped) {
    const root = stripped.replace(/\/+$/, "");
    if (root.includes("://")) {
      candidates.push(`${root}/v1/models`);
      candidates.push(`${root}/models`);
      if (trimmed.endsWith("/apps/anthropic")) {
        candidates.push(`${root}/compatible-mode/v1/models`);
      }
    }
  }

  const unique: string[] = [];
  for (const item of candidates) {
    if (!unique.includes(item)) unique.push(item);
  }
  return unique;
}

function isNonChatModel(entry: Record<string, unknown>): boolean {
  const types = entry.supported_endpoint_types;
  if (!Array.isArray(types) || types.length === 0) return false;
  const primary = types[0];
  return typeof primary === "string" && NON_CHAT_ENDPOINT_TYPES.has(primary);
}

export function parseModelsPayload(
  payload: unknown,
  apiFormat?: PiApiFormat,
  includeNonChatModels = false,
): FetchedModel[] {
  if (typeof payload !== "object" || payload === null) return [];
  const record = payload as Record<string, unknown>;
  const results: FetchedModel[] = [];

  if (Array.isArray(record.data)) {
    for (const raw of record.data) {
      if (typeof raw !== "object" || raw === null) continue;
      const entry = raw as Record<string, unknown>;
      const id = typeof entry.id === "string" ? entry.id.trim() : "";
      if (id.length === 0) continue;
      if (!includeNonChatModels && isNonChatModel(entry)) continue;
      const ownedBy = typeof entry.owned_by === "string" ? entry.owned_by : undefined;
      results.push(ownedBy ? { id, ownedBy } : { id });
    }
  } else if (Array.isArray(record.models)) {
    const isGemini = apiFormat === "google-generative-ai";
    for (const raw of record.models) {
      if (typeof raw !== "object" || raw === null) continue;
      const entry = raw as Record<string, unknown>;
      let id = "";
      if (typeof entry.slug === "string" && entry.slug.trim().length > 0) {
        id = entry.slug.trim();
      } else if (typeof entry.id === "string" && entry.id.trim().length > 0) {
        id = entry.id.trim();
      } else if (typeof entry.name === "string" && entry.name.trim().length > 0) {
        const name = entry.name.trim();
        if (name.startsWith("models/")) id = name.slice("models/".length);
        else if (isGemini) id = name;
      }
      if (id.length > 0) results.push({ id });
    }
  }

  const deduped = new Map<string, FetchedModel>();
  for (const model of results) {
    if (!deduped.has(model.id)) deduped.set(model.id, model);
  }
  return Array.from(deduped.values()).sort((a, b) => a.id.localeCompare(b.id));
}

function buildHeaders(request: FetchModelsRequest): Record<string, string> {
  const headers: Record<string, string> = {
    "User-Agent": "MediaDesk/1.0",
  };
  const apiKey = (request.apiKey ?? "").trim();
  if (apiKey.length > 0) {
    if (request.apiFormat === "anthropic-messages") {
      headers["x-api-key"] = apiKey;
      headers["anthropic-version"] = "2023-06-01";
    } else if (request.apiFormat === "google-generative-ai") {
      headers["x-goog-api-key"] = apiKey;
    } else {
      headers.Authorization = `Bearer ${apiKey}`;
    }
  } else if (request.apiFormat === "anthropic-messages") {
    headers["anthropic-version"] = "2023-06-01";
  }

  if (request.customHeaders) {
    for (const [key, value] of Object.entries(request.customHeaders)) {
      const name = key.trim();
      if (name.length > 0 && typeof value === "string") {
        headers[name] = value;
      }
    }
  }
  return headers;
}

function redactErrorBody(body: string, secrets: readonly string[]): string {
  let clean = body;
  for (const secret of secrets) {
    if (secret.length >= 4) clean = clean.split(secret).join("***");
  }
  clean = clean.replace(/sk-[A-Za-z0-9_-]{8,}/g, "sk-***");
  return clean.length > ERROR_BODY_MAX_CHARS
    ? `${clean.slice(0, ERROR_BODY_MAX_CHARS)}…`
    : clean;
}

export async function fetchProviderModels(
  request: FetchModelsRequest,
  options: FetchModelsOptions = {},
): Promise<{ ok: true; models: FetchedModel[]; endpoint: string } | { ok: false; error: string }> {
  const candidates = buildModelsUrlCandidates(request.baseUrl, request.apiFormat);
  if (candidates.length === 0) {
    return { ok: false, error: "请先填写 Base URL" };
  }

  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? FETCH_TIMEOUT_MS;
  const headers = buildHeaders(request);
  const secrets = [
    (request.apiKey ?? "").trim(),
    ...Object.values(request.customHeaders ?? {}),
  ].filter((value) => value.length > 0);

  let lastError = "未找到可用的模型列表接口";
  for (const url of candidates) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let response: Response;
    try {
      response = await fetchImpl(url, {
        method: "GET",
        headers,
        signal: controller.signal,
      });
    } catch (error) {
      clearTimeout(timer);
      const isTimeout = error instanceof Error && error.name === "AbortError";
      return { ok: false, error: isTimeout ? "拉取模型超时，请检查网络或端点" : "网络请求失败" };
    }
    clearTimeout(timer);

    if (response.ok) {
      try {
        const json: unknown = await response.json();
        const models = parseModelsPayload(
          json,
          request.apiFormat,
          request.includeNonChatModels ?? false,
        );
        return { ok: true, models, endpoint: url };
      } catch {
        return { ok: false, error: "模型列表响应不是合法的 JSON" };
      }
    }

    const rawBody = await response.text().catch(() => "");
    const safeBody = redactErrorBody(rawBody, secrets);
    const summary = `HTTP ${response.status}${safeBody ? `：${safeBody}` : ""}`;
    if (response.status === 404 || response.status === 405) {
      lastError = summary;
      continue;
    }
    return { ok: false, error: summary };
  }

  return { ok: false, error: lastError };
}
