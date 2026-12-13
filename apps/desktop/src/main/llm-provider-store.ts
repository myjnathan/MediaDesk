import crypto from "node:crypto";
import {
  findProviderPreset,
  type LlmProviderCategory,
  type LlmProviderSaveInput,
  type LlmProvidersListResponse,
  type LlmProviderView,
  type PiApiFormat,
} from "../../../../packages/core/src/llm/index.ts";
import {
  DEFAULT_TEMPERATURE,
  inferPresetFromLegacy,
  keyIdFor,
  maskKey,
  normalizeEndpoints,
  normalizeHeaders,
  normalizeModels,
  normalizeUrl,
  parseStoredIndex,
  PROVIDERS_INDEX_KEY,
  VALID_CATEGORIES,
  VALID_FORMATS,
  type StoredProviderMeta,
  type StoredProvidersIndex,
} from "./llm-provider-codec.ts";
import { LLM_API_KEY_ID, LLM_CONFIG_ID } from "./studio-support.ts";

export interface ProviderVaultLike {
  getSecret(keyId: string): string | null;
  setSecret(keyId: string, plaintext: string): unknown;
  flush(): Promise<void>;
}

function readLegacyAsIndex(vault: ProviderVaultLike): StoredProvidersIndex {
  const apiKey = vault.getSecret(LLM_API_KEY_ID) ?? "";
  if (apiKey.trim().length === 0) {
    return { version: 1, activeId: null, providers: [] };
  }
  let model = "";
  let baseUrl = "";
  let temperature = DEFAULT_TEMPERATURE;
  const raw = vault.getSecret(LLM_CONFIG_ID);
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      if (typeof parsed.model === "string") model = parsed.model.trim();
      if (typeof parsed.baseUrl === "string") baseUrl = normalizeUrl(parsed.baseUrl);
      if (typeof parsed.temperature === "number" && Number.isFinite(parsed.temperature)) {
        temperature = parsed.temperature;
      }
    } catch {
      // ignore malformed legacy config
    }
  }
  const inferred = inferPresetFromLegacy(baseUrl, model);
  const now = new Date().toISOString();
  const id = `legacy-${inferred.presetId}`;
  const provider: StoredProviderMeta = {
    id,
    presetId: inferred.presetId,
    name: inferred.name,
    category: inferred.category,
    apiFormat: inferred.apiFormat,
    baseUrl,
    endpoints: normalizeEndpoints(baseUrl, []),
    model,
    models: normalizeModels(model, []),
    temperature,
    customHeaders: {},
    notes: "",
    sortOrder: 0,
    createdAt: now,
    updatedAt: now,
  };
  vault.setSecret(keyIdFor(id), apiKey);
  return { version: 1, activeId: id, providers: [provider] };
}

function loadIndex(vault: ProviderVaultLike): StoredProvidersIndex {
  return parseStoredIndex(vault.getSecret(PROVIDERS_INDEX_KEY)) ?? readLegacyAsIndex(vault);
}

function toView(
  vault: ProviderVaultLike,
  meta: StoredProviderMeta,
  activeId: string | null,
): LlmProviderView {
  const secret = (vault.getSecret(keyIdFor(meta.id)) ?? "").trim();
  return {
    ...meta,
    hasApiKey: secret.length > 0,
    apiKeyPreview: maskKey(secret),
    isActive: meta.id === activeId,
  };
}

function syncActiveToLegacy(vault: ProviderVaultLike, index: StoredProvidersIndex): void {
  const active = index.providers.find((item) => item.id === index.activeId) ?? null;
  if (!active) {
    vault.setSecret(LLM_API_KEY_ID, "");
    vault.setSecret(
      LLM_CONFIG_ID,
      JSON.stringify({ model: "", baseUrl: "", temperature: DEFAULT_TEMPERATURE }),
    );
    return;
  }
  const apiKey = (vault.getSecret(keyIdFor(active.id)) ?? "").trim();
  vault.setSecret(LLM_API_KEY_ID, apiKey);
  vault.setSecret(
    LLM_CONFIG_ID,
    JSON.stringify({
      model: active.model,
      baseUrl: active.baseUrl,
      temperature: active.temperature,
      apiFormat: active.apiFormat,
      customHeaders: active.customHeaders,
    }),
  );
}

async function persistIndex(vault: ProviderVaultLike, index: StoredProvidersIndex): Promise<void> {
  const normalized: StoredProvidersIndex = {
    version: 1,
    activeId: index.activeId,
    providers: index.providers.map((item, idx) => ({ ...item, sortOrder: idx })),
  };
  vault.setSecret(PROVIDERS_INDEX_KEY, JSON.stringify(normalized));
  syncActiveToLegacy(vault, normalized);
  await vault.flush();
}

export function listLlmProviders(vault: ProviderVaultLike): LlmProvidersListResponse {
  const index = loadIndex(vault);
  return {
    providers: index.providers.map((meta) => toView(vault, meta, index.activeId)),
    activeId: index.activeId,
  };
}

export function getProviderSecret(vault: ProviderVaultLike, providerId: string): string {
  return (vault.getSecret(keyIdFor(providerId)) ?? "").trim();
}

export async function saveLlmProvider(
  vault: ProviderVaultLike,
  input: LlmProviderSaveInput,
): Promise<{ provider: LlmProviderView; state: LlmProvidersListResponse }> {
  const index = loadIndex(vault);
  const now = new Date().toISOString();
  const preset = input.presetId ? findProviderPreset(input.presetId) : undefined;
  const existing = input.id ? index.providers.find((item) => item.id === input.id) : undefined;

  const id = existing?.id ?? input.id?.trim() ?? `prov_${crypto.randomUUID().slice(0, 8)}`;
  const existingKey = existing ? getProviderSecret(vault, existing.id) : "";
  const incomingKey = typeof input.apiKey === "string" ? input.apiKey.trim() : "";
  const finalKey =
    incomingKey.length > 0
      ? incomingKey
      : existingKey.length > 0
        ? existingKey
        : (preset?.defaultApiKey ?? "");

  if (finalKey.length === 0) throw new Error("MISSING_API_KEY");
  const model = input.model.trim();
  if (model.length === 0) throw new Error("INVALID_LLM_CONFIG");

  const baseUrl = normalizeUrl(input.baseUrl);
  const apiFormat: PiApiFormat =
    input.apiFormat && VALID_FORMATS.has(input.apiFormat)
      ? input.apiFormat
      : (existing?.apiFormat ?? preset?.apiFormat ?? "openai-completions");
  const category: LlmProviderCategory =
    input.category && VALID_CATEGORIES.has(input.category)
      ? input.category
      : (existing?.category ?? preset?.category ?? "aggregator");
  const temperature =
    typeof input.temperature === "number" && Number.isFinite(input.temperature)
      ? Math.max(0, Math.min(2, input.temperature))
      : (existing?.temperature ?? DEFAULT_TEMPERATURE);

  const meta: StoredProviderMeta = {
    id,
    presetId: input.presetId?.trim() || existing?.presetId || "custom",
    name: input.name.trim() || preset?.name || "自定义供应商",
    category,
    apiFormat,
    baseUrl,
    endpoints: normalizeEndpoints(baseUrl, input.endpoints ?? existing?.endpoints),
    model,
    models: normalizeModels(model, input.models ?? existing?.models),
    temperature,
    customHeaders: normalizeHeaders(input.customHeaders ?? existing?.customHeaders),
    notes: typeof input.notes === "string" ? input.notes.trim() : (existing?.notes ?? ""),
    sortOrder: existing?.sortOrder ?? index.providers.length,
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
  };

  vault.setSecret(keyIdFor(id), finalKey);
  index.providers = existing
    ? index.providers.map((item) => (item.id === id ? meta : item))
    : [...index.providers, meta];
  if (input.activate || index.activeId === null || index.activeId === id) {
    index.activeId = id;
  }

  await persistIndex(vault, index);
  const state = listLlmProviders(vault);
  const provider =
    state.providers.find((item) => item.id === id) ?? toView(vault, meta, index.activeId);
  return { provider, state };
}

export async function syncLegacySetConfigToProviders(
  vault: ProviderVaultLike,
  config: { apiKey: string; model: string; baseUrl: string; temperature: number },
): Promise<void> {
  const index = loadIndex(vault);
  const active = index.providers.find((item) => item.id === index.activeId);
  const inferred = inferPresetFromLegacy(config.baseUrl, config.model);
  await saveLlmProvider(vault, {
    id: active?.id,
    presetId: active ? active.presetId : inferred.presetId,
    name: active ? active.name : inferred.name,
    category: active ? active.category : inferred.category,
    apiFormat: active ? active.apiFormat : inferred.apiFormat,
    baseUrl: config.baseUrl,
    model: config.model,
    apiKey: config.apiKey,
    temperature: config.temperature,
    activate: true,
  });
}

export async function activateLlmProvider(
  vault: ProviderVaultLike,
  id: string,
): Promise<LlmProvidersListResponse | null> {
  const index = loadIndex(vault);
  if (!index.providers.some((item) => item.id === id)) return null;
  index.activeId = id;
  await persistIndex(vault, index);
  return listLlmProviders(vault);
}

export async function duplicateLlmProvider(
  vault: ProviderVaultLike,
  id: string,
): Promise<{ provider: LlmProviderView; state: LlmProvidersListResponse } | null> {
  const index = loadIndex(vault);
  const source = index.providers.find((item) => item.id === id);
  if (!source) return null;
  return saveLlmProvider(vault, {
    presetId: source.presetId,
    name: `${source.name} (副本)`,
    category: source.category,
    apiFormat: source.apiFormat,
    baseUrl: source.baseUrl,
    endpoints: [...source.endpoints],
    model: source.model,
    models: [...source.models],
    apiKey: getProviderSecret(vault, source.id),
    temperature: source.temperature,
    customHeaders: { ...source.customHeaders },
    notes: source.notes,
    activate: false,
  });
}

export async function deleteLlmProvider(
  vault: ProviderVaultLike,
  id: string,
): Promise<LlmProvidersListResponse | null> {
  const index = loadIndex(vault);
  if (!index.providers.some((item) => item.id === id)) return null;
  index.providers = index.providers.filter((item) => item.id !== id);
  vault.setSecret(keyIdFor(id), "");
  if (index.activeId === id) {
    index.activeId = index.providers[0]?.id ?? null;
  }
  await persistIndex(vault, index);
  return listLlmProviders(vault);
}

export async function reorderLlmProviders(
  vault: ProviderVaultLike,
  orderedIds: readonly string[],
): Promise<LlmProvidersListResponse> {
  const index = loadIndex(vault);
  const byId = new Map(index.providers.map((item) => [item.id, item]));
  const reordered: StoredProviderMeta[] = [];
  for (const id of orderedIds) {
    const found = byId.get(id);
    if (found) {
      reordered.push(found);
      byId.delete(id);
    }
  }
  for (const leftover of byId.values()) reordered.push(leftover);
  index.providers = reordered;
  await persistIndex(vault, index);
  return listLlmProviders(vault);
}
