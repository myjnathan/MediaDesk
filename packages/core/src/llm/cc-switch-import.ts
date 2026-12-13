import { findProviderPreset } from "./provider-presets.ts";
import type {
  LlmProviderCategory,
  ParsedCcSwitchImport,
  PiApiFormat,
} from "./provider-types.ts";

const VALID_FORMATS = new Set<PiApiFormat>([
  "openai-completions",
  "openai-responses",
  "anthropic-messages",
  "google-generative-ai",
]);

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function inferFormat(raw: string | undefined, baseUrl: string, model: string): PiApiFormat {
  const explicit = (raw ?? "").trim().toLowerCase();
  if (VALID_FORMATS.has(explicit as PiApiFormat)) return explicit as PiApiFormat;
  if (explicit === "claude" || explicit === "anthropic") return "anthropic-messages";
  if (explicit === "gemini" || explicit === "google") return "google-generative-ai";
  if (explicit === "codex" || explicit === "responses") return "openai-responses";

  const url = baseUrl.toLowerCase();
  const m = model.toLowerCase();
  if (url.includes("anthropic") || m.startsWith("claude")) return "anthropic-messages";
  if (url.includes("generativelanguage") || url.includes("googleapis") || m.startsWith("gemini")) {
    return "google-generative-ai";
  }
  return "openai-completions";
}

function inferCategory(baseUrl: string, presetId: string): LlmProviderCategory {
  const preset = findProviderPreset(presetId);
  if (preset) return preset.category;
  const lower = baseUrl.toLowerCase();
  if (lower.includes("127.0.0.1") || lower.includes("localhost")) return "local";
  if (
    lower.includes("deepseek.com") ||
    lower.includes("openai.com") ||
    lower.includes("anthropic.com") ||
    lower.includes("googleapis.com")
  ) {
    return "official";
  }
  return "aggregator";
}

function cleanEndpoints(baseUrl: string, extras: readonly string[]): string[] {
  const result: string[] = [];
  for (const raw of [baseUrl, ...extras]) {
    const trimmed = raw.trim().replace(/\/+$/, "");
    if (trimmed.length > 0 && !result.includes(trimmed)) result.push(trimmed);
  }
  return result;
}

function parseHeaders(value: unknown): Record<string, string> {
  const record = asRecord(value);
  if (!record) return {};
  const headers: Record<string, string> = {};
  for (const [key, val] of Object.entries(record)) {
    const k = key.trim();
    if (k.length > 0 && typeof val === "string" && val.trim().length > 0) {
      headers[k] = val.trim();
    }
  }
  return headers;
}

function parseDeepLink(raw: string): ParsedCcSwitchImport {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error("无效的 ccswitch:// 链接格式");
  }
  const params = url.searchParams;
  const baseUrl = (params.get("endpoint") ?? params.get("baseUrl") ?? params.get("url") ?? "")
    .trim()
    .replace(/\/+$/, "");
  const apiKey = (params.get("apiKey") ?? params.get("key") ?? params.get("token") ?? "").trim();
  const model = (
    params.get("model") ??
    params.get("sonnetModel") ??
    params.get("haikuModel") ??
    ""
  ).trim();
  const appHint = (params.get("app") ?? params.get("api") ?? params.get("apiFormat") ?? "").trim();
  const name = (params.get("name") ?? "").trim() || deriveNameFromUrl(baseUrl) || "导入供应商";
  const notes = (params.get("notes") ?? params.get("homepage") ?? "").trim();

  if (baseUrl.length === 0 && apiKey.length === 0) {
    throw new Error("ccswitch:// 链接缺少 endpoint 或 apiKey 参数");
  }

  const presetId = guessPresetId(name, baseUrl);
  const apiFormat = inferFormat(appHint, baseUrl, model);
  const preset = findProviderPreset(presetId);
  const resolvedModel = model || preset?.defaultModel || "";

  return {
    name,
    presetId,
    category: inferCategory(baseUrl, presetId),
    apiFormat,
    baseUrl,
    endpoints: cleanEndpoints(baseUrl, []),
    model: resolvedModel,
    models: resolvedModel ? [resolvedModel] : [],
    apiKey,
    customHeaders: {},
    notes,
  };
}

function deriveNameFromUrl(baseUrl: string): string {
  if (baseUrl.length === 0) return "";
  try {
    return new URL(baseUrl).hostname.replace(/^api\./i, "");
  } catch {
    return "";
  }
}

function guessPresetId(name: string, baseUrl: string): string {
  const hay = `${name} ${baseUrl}`.toLowerCase();
  if (hay.includes("deepseek")) return "deepseek";
  if (hay.includes("anthropic")) return "anthropic";
  if (hay.includes("openrouter")) return "openrouter";
  if (hay.includes("siliconflow")) return "siliconflow";
  if (hay.includes("moonshot") || hay.includes("kimi")) return "kimi";
  if (hay.includes("bigmodel") || hay.includes("zhipu")) return "zhipu";
  if (hay.includes("dashscope") || hay.includes("qwen")) return "qwen";
  if (hay.includes("generativelanguage") || hay.includes("gemini")) return "google";
  if (hay.includes("openai.com")) return "openai";
  if (hay.includes("11434") || hay.includes("ollama")) return "ollama";
  if (hay.includes("packy")) return "packycode";
  return "custom";
}

function parseJsonObject(record: Record<string, unknown>): ParsedCcSwitchImport {
  // Support CC Switch nested settingsConfig / env shape as well as flat JSON.
  const settings = asRecord(record.settingsConfig) ?? record;
  const env = asRecord(settings.env) ?? {};

  const baseUrl = String(
    settings.baseUrl ??
      settings.base_url ??
      env.ANTHROPIC_BASE_URL ??
      env.OPENAI_BASE_URL ??
      env.GEMINI_BASE_URL ??
      record.baseUrl ??
      record.endpoint ??
      "",
  )
    .trim()
    .replace(/\/+$/, "");

  const apiKey = String(
    settings.apiKey ??
      settings.api_key ??
      env.ANTHROPIC_AUTH_TOKEN ??
      env.ANTHROPIC_API_KEY ??
      env.OPENAI_API_KEY ??
      env.GEMINI_API_KEY ??
      record.apiKey ??
      "",
  ).trim();

  const modelListRaw = Array.isArray(settings.models)
    ? settings.models
    : Array.isArray(record.models)
      ? record.models
      : [];
  const models: string[] = [];
  for (const item of modelListRaw) {
    if (typeof item === "string" && item.trim().length > 0) {
      models.push(item.trim());
    } else {
      const obj = asRecord(item);
      if (obj && typeof obj.id === "string" && obj.id.trim().length > 0) {
        models.push(obj.id.trim());
      }
    }
  }

  const explicitModel = String(
    settings.model ??
      env.ANTHROPIC_MODEL ??
      env.ANTHROPIC_DEFAULT_SONNET_MODEL ??
      env.OPENAI_MODEL ??
      record.model ??
      "",
  ).trim();
  const model = explicitModel || models[0] || "";
  if (model.length > 0 && !models.includes(model)) models.unshift(model);

  if (baseUrl.length === 0 && apiKey.length === 0 && model.length === 0) {
    throw new Error("JSON 中未识别到 baseUrl、apiKey 或 model 字段");
  }

  const name =
    String(record.name ?? settings.name ?? "").trim() || deriveNameFromUrl(baseUrl) || "导入供应商";
  const presetId =
    typeof record.presetId === "string" && record.presetId.trim().length > 0
      ? record.presetId.trim()
      : guessPresetId(name, baseUrl);
  const rawFormat = String(settings.api ?? record.apiFormat ?? record.api ?? "").trim();
  const apiFormat = inferFormat(rawFormat, baseUrl, model);
  const endpointsRaw = Array.isArray(record.endpoints)
    ? record.endpoints.filter((item): item is string => typeof item === "string")
    : [];

  return {
    name,
    presetId,
    category: inferCategory(baseUrl, presetId),
    apiFormat,
    baseUrl,
    endpoints: cleanEndpoints(baseUrl, endpointsRaw),
    model,
    models,
    apiKey,
    customHeaders: parseHeaders(settings.headers ?? record.customHeaders),
    notes: typeof record.notes === "string" ? record.notes.trim() : "",
  };
}

/**
 * Parses either a CC Switch deep-link (`ccswitch://v1/import?...`) or a
 * CC Switch / generic provider JSON snippet into a normalized provider draft.
 */
export function parseCcSwitchImport(input: string): ParsedCcSwitchImport {
  const trimmed = input.trim();
  if (trimmed.length === 0) {
    throw new Error("请粘贴 ccswitch:// 链接或 JSON 配置");
  }
  if (/^ccswitch:\/\//i.test(trimmed)) {
    return parseDeepLink(trimmed);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    throw new Error("无法解析配置，请提供有效的 ccswitch:// 链接或 JSON");
  }
  const record = asRecord(parsed);
  if (!record) {
    throw new Error("JSON 根节点必须是一个对象");
  }
  return parseJsonObject(record);
}
