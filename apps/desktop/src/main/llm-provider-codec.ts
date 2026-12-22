import type {
  LlmProviderCategory,
  PiApiFormat,
} from "../../../../packages/core/src/llm/index.ts";

export const PROVIDERS_INDEX_KEY = "llm:providers:index";
const PROVIDER_KEY_PREFIX = "llm:provider:key:";
export const DEFAULT_TEMPERATURE = 0.2;

export const VALID_FORMATS = new Set<PiApiFormat>([
  "openai-completions",
  "openai-responses",
  "anthropic-messages",
  "google-generative-ai",
]);

export const VALID_CATEGORIES = new Set<LlmProviderCategory>([
  "official",
  "cn",
  "aggregator",
  "local",
]);

export interface StoredProviderMeta {
  id: string;
  presetId: string;
  name: string;
  category: LlmProviderCategory;
  apiFormat: PiApiFormat;
  baseUrl: string;
  endpoints: string[];
  model: string;
  models: string[];
  temperature: number;
  customHeaders: Record<string, string>;
  notes: string;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

export interface StoredProvidersIndex {
  version: 1;
  activeId: string | null;
  providers: StoredProviderMeta[];
}

export function keyIdFor(providerId: string): string {
  return `${PROVIDER_KEY_PREFIX}${providerId}`;
}

export function maskKey(apiKey: string): string {
  const trimmed = apiKey.trim();
  return trimmed.length === 0 ? "" : `${trimmed.slice(0, 4)}****`;
}

export function normalizeUrl(url: string): string {
  return url.trim().replace(/\/+$/, "");
}

export function normalizeEndpoints(baseUrl: string, endpoints?: readonly string[]): string[] {
  const list: string[] = [];
  for (const raw of [baseUrl, ...(endpoints ?? [])]) {
    const clean = normalizeUrl(raw);
    if (clean.length > 0 && !list.includes(clean)) list.push(clean);
  }
  return list;
}

export function normalizeModels(model: string, models?: readonly string[]): string[] {
  const list: string[] = [];
  for (const raw of [model, ...(models ?? [])]) {
    const clean = raw.trim();
    if (clean.length > 0 && !list.includes(clean)) list.push(clean);
  }
  return list;
}

export function normalizeHeaders(headers?: Record<string, string>): Record<string, string> {
  if (!headers) return {};
  const clean: Record<string, string> = {};
  for (const [key, value] of Object.entries(headers)) {
    const k = key.trim();
    if (k.length > 0 && typeof value === "string" && value.trim().length > 0) {
      clean[k] = value.trim();
    }
  }
  return clean;
}

export function inferPresetFromLegacy(baseUrl: string, model: string): {
  presetId: string;
  name: string;
  category: LlmProviderCategory;
  apiFormat: PiApiFormat;
} {
  const hay = `${baseUrl} ${model}`.toLowerCase();
  if (hay.includes("anthropic") || hay.includes("claude")) {
    return { presetId: "anthropic", name: "Anthropic", category: "official", apiFormat: "anthropic-messages" };
  }
  if (hay.includes("google") || hay.includes("gemini")) {
    return { presetId: "google", name: "Google", category: "official", apiFormat: "google-generative-ai" };
  }
  if (hay.includes("deepseek")) {
    return { presetId: "deepseek", name: "DeepSeek", category: "cn", apiFormat: "openai-completions" };
  }
  if (hay.includes("openai") || hay.includes("gpt-")) {
    return { presetId: "openai", name: "OpenAI", category: "official", apiFormat: "openai-completions" };
  }
  if (hay.includes("ollama") || hay.includes("11434")) {
    return { presetId: "ollama", name: "Ollama", category: "local", apiFormat: "openai-completions" };
  }
  return {
    presetId: "custom",
    name: baseUrl ? "自定义供应商" : "默认供应商",
    category: "aggregator",
    apiFormat: "openai-completions",
  };
}

export function parseStoredIndex(raw: string | null): StoredProvidersIndex | null {
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return null;
    const record = parsed as Record<string, unknown>;
    if (!Array.isArray(record.providers)) return null;
    const providers: StoredProviderMeta[] = [];
    for (const entry of record.providers) {
      if (typeof entry !== "object" || entry === null || Array.isArray(entry)) continue;
      const item = entry as Record<string, unknown>;
      if (typeof item.id !== "string" || item.id.trim().length === 0) continue;
      const baseUrl = typeof item.baseUrl === "string" ? normalizeUrl(item.baseUrl) : "";
      const model = typeof item.model === "string" ? item.model.trim() : "";
      const apiFormat =
        typeof item.apiFormat === "string" && VALID_FORMATS.has(item.apiFormat as PiApiFormat)
          ? (item.apiFormat as PiApiFormat)
          : "openai-completions";
      const category =
        typeof item.category === "string" && VALID_CATEGORIES.has(item.category as LlmProviderCategory)
          ? (item.category as LlmProviderCategory)
          : "aggregator";
      providers.push({
        id: item.id,
        presetId: typeof item.presetId === "string" ? item.presetId : "custom",
        name:
          typeof item.name === "string" && item.name.trim().length > 0
            ? item.name.trim()
            : "未命名供应商",
        category,
        apiFormat,
        baseUrl,
        endpoints: normalizeEndpoints(
          baseUrl,
          Array.isArray(item.endpoints)
            ? item.endpoints.filter((e): e is string => typeof e === "string")
            : [],
        ),
        model,
        models: normalizeModels(
          model,
          Array.isArray(item.models)
            ? item.models.filter((m): m is string => typeof m === "string")
            : [],
        ),
        temperature:
          typeof item.temperature === "number" && Number.isFinite(item.temperature)
            ? item.temperature
            : DEFAULT_TEMPERATURE,
        customHeaders: normalizeHeaders(
          typeof item.customHeaders === "object" && item.customHeaders !== null
            ? (item.customHeaders as Record<string, string>)
            : undefined,
        ),
        notes: typeof item.notes === "string" ? item.notes : "",
        sortOrder: typeof item.sortOrder === "number" ? item.sortOrder : providers.length,
        createdAt: typeof item.createdAt === "string" ? item.createdAt : new Date().toISOString(),
        updatedAt: typeof item.updatedAt === "string" ? item.updatedAt : new Date().toISOString(),
      });
    }
    providers.sort((a, b) => a.sortOrder - b.sortOrder);
    const activeId =
      typeof record.activeId === "string" && providers.some((p) => p.id === record.activeId)
        ? record.activeId
        : (providers[0]?.id ?? null);
    return { version: 1, activeId, providers };
  } catch {
    return null;
  }
}
