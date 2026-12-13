import {
  findProviderPreset,
  type LlmProviderCategory,
  type LlmProviderView,
  type ParsedCcSwitchImport,
  type PiApiFormat,
} from "../../../../../packages/core/src/llm/index.ts";

export interface ProviderHeaderRow {
  key: string;
  value: string;
}

export interface ProviderEditorDraft {
  presetId: string;
  name: string;
  category: LlmProviderCategory;
  apiFormat: PiApiFormat;
  baseUrl: string;
  endpoints: string[];
  model: string;
  models: string[];
  apiKey: string;
  temperature: string;
  customHeaders: ProviderHeaderRow[];
  notes: string;
}

export const API_FORMAT_OPTIONS: readonly { value: PiApiFormat; label: string }[] = [
  { value: "openai-completions", label: "OpenAI 兼容 (/chat/completions)" },
  { value: "anthropic-messages", label: "Anthropic Messages (/v1/messages)" },
  { value: "google-generative-ai", label: "Google Gemini 原生协议" },
  { value: "openai-responses", label: "OpenAI Responses (/responses)" },
];

export const CATEGORY_LABELS: Record<LlmProviderCategory, string> = {
  official: "官方直连",
  cn: "国产模型",
  aggregator: "聚合中转",
  local: "本地部署",
};

export function emptyProviderDraft(): ProviderEditorDraft {
  return {
    presetId: "deepseek",
    name: "DeepSeek",
    category: "official",
    apiFormat: "openai-completions",
    baseUrl: "https://api.deepseek.com",
    endpoints: ["https://api.deepseek.com", "https://api.deepseek.com/v1"],
    model: "deepseek-chat",
    models: ["deepseek-chat", "deepseek-reasoner"],
    apiKey: "",
    temperature: "0.2",
    customHeaders: [],
    notes: "",
  };
}

export function draftFromProvider(provider: LlmProviderView): ProviderEditorDraft {
  const endpoints =
    provider.endpoints.length > 0
      ? [...provider.endpoints]
      : provider.baseUrl
        ? [provider.baseUrl]
        : [];
  return {
    presetId: provider.presetId,
    name: provider.name,
    category: provider.category,
    apiFormat: provider.apiFormat,
    baseUrl: provider.baseUrl,
    endpoints,
    model: provider.model,
    models:
      provider.models.length > 0 ? [...provider.models] : provider.model ? [provider.model] : [],
    apiKey: "",
    temperature: String(provider.temperature),
    customHeaders: Object.entries(provider.customHeaders).map(([key, value]) => ({ key, value })),
    notes: provider.notes,
  };
}

export function draftFromPreset(
  presetId: string,
  prev: ProviderEditorDraft,
): ProviderEditorDraft | null {
  const preset = findProviderPreset(presetId);
  if (!preset) return null;
  const endpoints = [preset.baseUrl, ...(preset.fallbackEndpoints ?? [])].filter(
    (url) => url.length > 0,
  );
  return {
    ...prev,
    presetId: preset.id,
    name: preset.name,
    category: preset.category,
    apiFormat: preset.apiFormat,
    baseUrl: preset.baseUrl,
    endpoints,
    model: preset.defaultModel,
    models: preset.models.map((item) => item.id),
    apiKey: preset.defaultApiKey ?? prev.apiKey,
  };
}

export function draftFromCcSwitchImport(parsed: ParsedCcSwitchImport): ProviderEditorDraft {
  return {
    presetId: parsed.presetId,
    name: parsed.name,
    category: parsed.category,
    apiFormat: parsed.apiFormat,
    baseUrl: parsed.baseUrl,
    endpoints: parsed.endpoints,
    model: parsed.model,
    models: parsed.models,
    apiKey: parsed.apiKey,
    temperature: "0.2",
    customHeaders: Object.entries(parsed.customHeaders).map(([key, value]) => ({ key, value })),
    notes: parsed.notes,
  };
}

export function headersRecordFromRows(rows: readonly ProviderHeaderRow[]): Record<string, string> {
  const result: Record<string, string> = {};
  for (const row of rows) {
    const k = row.key.trim();
    const v = row.value.trim();
    if (k.length > 0 && v.length > 0) result[k] = v;
  }
  return result;
}

export function addEndpointToDraft(draft: ProviderEditorDraft, url: string): ProviderEditorDraft {
  const clean = url.trim().replace(/\/+$/, "");
  if (!clean || draft.endpoints.includes(clean)) return draft;
  return {
    ...draft,
    endpoints: [...draft.endpoints, clean],
    baseUrl: draft.baseUrl || clean,
  };
}

export function removeEndpointFromDraft(draft: ProviderEditorDraft, url: string): ProviderEditorDraft {
  const next = draft.endpoints.filter((item) => item !== url);
  return {
    ...draft,
    endpoints: next,
    baseUrl: draft.baseUrl === url ? (next[0] ?? "") : draft.baseUrl,
  };
}

export function selectEndpointInDraft(draft: ProviderEditorDraft, url: string): ProviderEditorDraft {
  return {
    ...draft,
    baseUrl: url,
    endpoints: draft.endpoints.includes(url) ? draft.endpoints : [url, ...draft.endpoints],
  };
}

export function mutateDraftHeaders(
  draft: ProviderEditorDraft,
  action:
    | { type: "add" }
    | { type: "update"; index: number; field: "key" | "value"; value: string }
    | { type: "remove"; index: number },
): ProviderEditorDraft {
  if (action.type === "add") {
    return { ...draft, customHeaders: [...draft.customHeaders, { key: "", value: "" }] };
  }
  if (action.type === "remove") {
    return { ...draft, customHeaders: draft.customHeaders.filter((_, i) => i !== action.index) };
  }
  return {
    ...draft,
    customHeaders: draft.customHeaders.map((row, i) =>
      i === action.index ? { ...row, [action.field]: action.value } : row,
    ),
  };
}

export function buildProviderSavePayload(
  editingId: string | null,
  draft: ProviderEditorDraft,
): Record<string, unknown> {
  const preset = findProviderPreset(draft.presetId);
  const trimmedKey = draft.apiKey.trim();
  const tempNum = Number(draft.temperature);
  const endpoints = draft.baseUrl.trim() ? [draft.baseUrl.trim(), ...draft.endpoints] : [...draft.endpoints];
  return {
    ...(editingId ? { id: editingId } : {}),
    presetId: draft.presetId,
    name: draft.name.trim() || preset?.name || "自定义供应商",
    category: draft.category,
    apiFormat: draft.apiFormat,
    baseUrl: draft.baseUrl.trim(),
    endpoints,
    model: draft.model.trim(),
    models: draft.models,
    ...(trimmedKey ? { apiKey: trimmedKey } : {}),
    temperature: Number.isFinite(tempNum) ? tempNum : 0.2,
    customHeaders: headersRecordFromRows(draft.customHeaders),
    notes: draft.notes.trim(),
    activate: true,
  };
}
