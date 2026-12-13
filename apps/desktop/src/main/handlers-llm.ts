import {
  BriefingConfigError,
  MissingApiKeyError,
} from "../core/briefing-engine.ts";
import type { DailyBriefing } from "../core/briefing-engine.ts";
import { probeLlmConnection } from "../core/llm-connection.ts";
import type { StoredSecretPreview } from "../vault/credential-vault.ts";
import {
  fetchProviderModels,
  parseCcSwitchImport,
  pickFastestEndpoint,
  testEndpoints,
  type LlmProviderCategory,
  type LlmProviderSaveInput,
  type PiApiFormat,
} from "../../../../packages/core/src/llm/index.ts";
import {
  activateLlmProvider,
  deleteLlmProvider,
  duplicateLlmProvider,
  getProviderSecret,
  listLlmProviders,
  reorderLlmProviders,
  saveLlmProvider,
  syncLegacySetConfigToProviders,
} from "./llm-provider-store.ts";
import { LLM_API_KEY_ID, LLM_CONFIG_ID, readLlmSettings } from "./studio-support.ts";
import type {
  BriefingResponse,
  LlmConfigView,
  LlmFetchModelsResponse,
  LlmProviderSaveResponse,
  LlmSpeedtestResponse,
} from "../shared/ipc-contract.ts";
import type { DesktopIpcDependencies, IpcHandlers } from "./ipc-types.ts";
import { fail, isRecord, nonEmptyString, ok, readOptionalRecord } from "./ipc-result.ts";

const DEFAULT_TEMPERATURE = 0.2;
const VALID_FORMATS = new Set<PiApiFormat>([
  "openai-completions",
  "openai-responses",
  "anthropic-messages",
  "google-generative-ai",
]);
const VALID_CATEGORIES = new Set<LlmProviderCategory>([
  "official",
  "cn",
  "aggregator",
  "local",
]);

function readStringArray(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  return value.filter((item): item is string => typeof item === "string");
}

function readHeadersMap(value: unknown): Record<string, string> | undefined {
  if (!isRecord(value)) return undefined;
  const headers: Record<string, string> = {};
  for (const [key, entry] of Object.entries(value)) {
    if (typeof entry === "string" && key.trim().length > 0) {
      headers[key.trim()] = entry;
    }
  }
  return headers;
}

function readApiFormat(value: unknown): PiApiFormat | undefined {
  return typeof value === "string" && VALID_FORMATS.has(value as PiApiFormat)
    ? (value as PiApiFormat)
    : undefined;
}

function readCategory(value: unknown): LlmProviderCategory | undefined {
  return typeof value === "string" && VALID_CATEGORIES.has(value as LlmProviderCategory)
    ? (value as LlmProviderCategory)
    : undefined;
}

export function createLlmHandlers(
  deps: DesktopIpcDependencies,
): Partial<IpcHandlers> {
  const readLlmConfig = (): LlmConfigView => {
    const settings = readLlmSettings(deps.vault);
    if (!settings) {
      return {
        configured: false,
        model: "",
        baseUrl: "",
        temperature: DEFAULT_TEMPERATURE,
        apiKeyPreview: "",
      };
    }
    return {
      configured: true,
      model: settings.model,
      baseUrl: settings.baseUrl,
      temperature: settings.temperature,
      apiKeyPreview: `${settings.apiKey.slice(0, 4)}****`,
    };
  };

  return {
    "vault:list": async () => ok(deps.vault.listPreviews()),

    "vault:set": async (payload) => {
      if (!isRecord(payload)) return fail("INVALID_PAYLOAD");
      const keyId = nonEmptyString(payload.keyId);
      const secret = nonEmptyString(payload.secret);
      if (!keyId || !secret) return fail("INVALID_PAYLOAD");
      try {
        const preview: StoredSecretPreview = deps.vault.setSecret(keyId, secret);
        await deps.vault.flush();
        return ok(preview);
      } catch {
        return fail("INTERNAL_ERROR");
      }
    },

    "llm:get-config": async () => ok(readLlmConfig()),

    "llm:set-config": async (payload) => {
      if (!isRecord(payload)) return fail("INVALID_PAYLOAD");
      const apiKey = nonEmptyString(payload.apiKey);
      const model = nonEmptyString(payload.model);
      if (!apiKey || !model) return fail("INVALID_PAYLOAD");
      if (payload.baseUrl !== undefined && typeof payload.baseUrl !== "string") {
        return fail("INVALID_PAYLOAD");
      }
      if (
        payload.temperature !== undefined &&
        (typeof payload.temperature !== "number" || !Number.isFinite(payload.temperature))
      ) {
        return fail("INVALID_PAYLOAD");
      }
      const config = {
        model: payload.model as string,
        baseUrl: typeof payload.baseUrl === "string" ? payload.baseUrl : "",
        temperature:
          typeof payload.temperature === "number" ? payload.temperature : DEFAULT_TEMPERATURE,
      };
      try {
        deps.vault.setSecret(LLM_API_KEY_ID, apiKey);
        deps.vault.setSecret(LLM_CONFIG_ID, JSON.stringify(config));
        await syncLegacySetConfigToProviders(deps.vault, { apiKey, ...config });
        return ok(readLlmConfig());
      } catch {
        return fail("INTERNAL_ERROR");
      }
    },

    "llm:providers-list": async () => ok(listLlmProviders(deps.vault)),

    "llm:provider-save": async (payload) => {
      if (!isRecord(payload)) return fail("INVALID_PAYLOAD");
      const name = typeof payload.name === "string" ? payload.name.trim() : "";
      const model = typeof payload.model === "string" ? payload.model.trim() : "";
      const baseUrl = typeof payload.baseUrl === "string" ? payload.baseUrl.trim() : "";
      if (model.length === 0) return fail("INVALID_LLM_CONFIG", "请填写默认模型名称");

      const input: LlmProviderSaveInput = {
        ...(typeof payload.id === "string" && payload.id.trim().length > 0 ? { id: payload.id.trim() } : {}),
        ...(typeof payload.presetId === "string" ? { presetId: payload.presetId } : {}),
        name: name || "自定义供应商",
        category: readCategory(payload.category),
        apiFormat: readApiFormat(payload.apiFormat),
        baseUrl,
        endpoints: readStringArray(payload.endpoints),
        model,
        models: readStringArray(payload.models),
        ...(typeof payload.apiKey === "string" ? { apiKey: payload.apiKey } : {}),
        ...(typeof payload.temperature === "number" && Number.isFinite(payload.temperature)
          ? { temperature: payload.temperature }
          : {}),
        customHeaders: readHeadersMap(payload.customHeaders),
        ...(typeof payload.notes === "string" ? { notes: payload.notes } : {}),
        ...(typeof payload.activate === "boolean" ? { activate: payload.activate } : {}),
      };
      try {
        const result = await saveLlmProvider(deps.vault, input);
        return ok<LlmProviderSaveResponse>(result);
      } catch (error) {
        const code = error instanceof Error ? error.message : "";
        if (code === "MISSING_API_KEY") return fail("MISSING_API_KEY", "请填写 API Key");
        if (code === "INVALID_LLM_CONFIG") return fail("INVALID_LLM_CONFIG", "请检查模型与端点配置");
        return fail("INTERNAL_ERROR");
      }
    },

    "llm:provider-activate": async (payload) => {
      if (!isRecord(payload)) return fail("INVALID_PAYLOAD");
      const id = nonEmptyString(payload.id);
      if (!id) return fail("INVALID_PAYLOAD");
      try {
        const state = await activateLlmProvider(deps.vault, id);
        if (!state) return fail("INVALID_PAYLOAD", "未找到该供应商配置");
        return ok(state);
      } catch {
        return fail("INTERNAL_ERROR");
      }
    },

    "llm:provider-duplicate": async (payload) => {
      if (!isRecord(payload)) return fail("INVALID_PAYLOAD");
      const id = nonEmptyString(payload.id);
      if (!id) return fail("INVALID_PAYLOAD");
      try {
        const result = await duplicateLlmProvider(deps.vault, id);
        if (!result) return fail("INVALID_PAYLOAD", "未找到该供应商配置");
        return ok<LlmProviderSaveResponse>(result);
      } catch {
        return fail("INTERNAL_ERROR");
      }
    },

    "llm:provider-delete": async (payload) => {
      if (!isRecord(payload)) return fail("INVALID_PAYLOAD");
      const id = nonEmptyString(payload.id);
      if (!id) return fail("INVALID_PAYLOAD");
      try {
        const state = await deleteLlmProvider(deps.vault, id);
        if (!state) return fail("INVALID_PAYLOAD", "未找到该供应商配置");
        return ok(state);
      } catch {
        return fail("INTERNAL_ERROR");
      }
    },

    "llm:provider-reorder": async (payload) => {
      if (!isRecord(payload)) return fail("INVALID_PAYLOAD");
      const ids = readStringArray(payload.ids);
      if (!ids) return fail("INVALID_PAYLOAD");
      try {
        return ok(await reorderLlmProviders(deps.vault, ids));
      } catch {
        return fail("INTERNAL_ERROR");
      }
    },

    "llm:fetch-models": async (payload) => {
      if (!isRecord(payload)) return fail("INVALID_PAYLOAD");
      const providerId = typeof payload.providerId === "string" ? payload.providerId.trim() : "";
      const list = listLlmProviders(deps.vault);
      const matched = providerId ? list.providers.find((item) => item.id === providerId) : undefined;
      const baseUrl =
        (typeof payload.baseUrl === "string" ? payload.baseUrl.trim() : "") || matched?.baseUrl || "";
      const apiKey =
        (typeof payload.apiKey === "string" ? payload.apiKey.trim() : "") ||
        (matched ? getProviderSecret(deps.vault, matched.id) : "") ||
        (deps.vault.getSecret(LLM_API_KEY_ID) ?? "");
      const apiFormat = readApiFormat(payload.apiFormat) ?? matched?.apiFormat;
      const customHeaders = readHeadersMap(payload.customHeaders) ?? matched?.customHeaders;
      if (baseUrl.length === 0) return fail("INVALID_LLM_CONFIG", "请先填写 Base URL");

      const result = await fetchProviderModels({
        baseUrl,
        apiKey,
        apiFormat,
        customHeaders,
      });
      if (!result.ok) {
        return fail("LLM_NETWORK_ERROR", result.error);
      }
      return ok<LlmFetchModelsResponse>({
        models: result.models,
        endpoint: result.endpoint,
      });
    },

    "llm:speedtest-endpoints": async (payload) => {
      if (!isRecord(payload)) return fail("INVALID_PAYLOAD");
      const urls = readStringArray(payload.urls);
      if (!urls) return fail("INVALID_PAYLOAD");
      const timeoutMs =
        typeof payload.timeoutMs === "number" && Number.isFinite(payload.timeoutMs)
          ? payload.timeoutMs
          : undefined;
      try {
        const results = await testEndpoints(urls, { timeoutMs });
        const fastest = pickFastestEndpoint(results);
        return ok<LlmSpeedtestResponse>({
          results,
          fastestUrl: fastest?.url ?? null,
        });
      } catch {
        return fail("LLM_NETWORK_ERROR", "端点测速失败");
      }
    },

    "llm:import-ccswitch": async (payload) => {
      if (!isRecord(payload)) return fail("INVALID_PAYLOAD");
      const raw = typeof payload.input === "string" ? payload.input : "";
      try {
        const parsed = parseCcSwitchImport(raw);
        return ok(parsed);
      } catch (error) {
        const message = error instanceof Error ? error.message : "无法解析导入内容";
        return fail("INVALID_PAYLOAD", message);
      }
    },

    "llm:test-connection": async (payload) => {
      const record = readOptionalRecord(payload);
      if (!record) return fail("INVALID_PAYLOAD");
      if (record.apiKey !== undefined && typeof record.apiKey !== "string") {
        return fail("INVALID_PAYLOAD");
      }
      if (record.model !== undefined && typeof record.model !== "string") {
        return fail("INVALID_PAYLOAD");
      }
      if (record.baseUrl !== undefined && typeof record.baseUrl !== "string") {
        return fail("INVALID_PAYLOAD");
      }
      const providerId = typeof record.providerId === "string" ? record.providerId.trim() : "";
      const list = listLlmProviders(deps.vault);
      const matched = providerId ? list.providers.find((item) => item.id === providerId) : undefined;
      const settings = readLlmSettings(deps.vault);

      const matchedKey = matched ? getProviderSecret(deps.vault, matched.id) : "";
      const apiKey =
        nonEmptyString(record.apiKey) ??
        (matchedKey.length > 0 ? matchedKey : (settings?.apiKey ?? ""));
      const model = nonEmptyString(record.model) ?? matched?.model ?? settings?.model ?? "";
      if (apiKey.trim().length === 0) return fail("MISSING_API_KEY");
      if (model.trim().length === 0) return fail("INVALID_LLM_CONFIG");
      const requestedBaseUrl = typeof record.baseUrl === "string" ? record.baseUrl.trim() : "";
      const baseUrl =
        requestedBaseUrl.length > 0
          ? requestedBaseUrl
          : (matched?.baseUrl ?? settings?.baseUrl ?? "");
      const apiFormat = readApiFormat(record.apiFormat) ?? matched?.apiFormat ?? settings?.apiFormat;
      const customHeaders =
        readHeadersMap(record.customHeaders) ?? matched?.customHeaders ?? settings?.customHeaders;

      try {
        const probe = deps.probeLlm ?? probeLlmConnection;
        const result = await probe({
          apiKey,
          model,
          baseUrl: baseUrl.length > 0 ? baseUrl : undefined,
          ...(apiFormat ? { apiFormat } : {}),
          ...(customHeaders && Object.keys(customHeaders).length > 0 ? { headers: customHeaders } : {}),
        });
        return ok(result);
      } catch (error) {
        if (error instanceof MissingApiKeyError) return fail("MISSING_API_KEY");
        if (error instanceof BriefingConfigError) return fail("INVALID_LLM_CONFIG");
        return fail("INTERNAL_ERROR");
      }
    },

    "briefing:generate": async (payload) => {
      const record = readOptionalRecord(payload);
      if (!record) return fail("INVALID_PAYLOAD");

      const settings = readLlmSettings(deps.vault);
      if (!settings) return fail("MISSING_API_KEY");

      try {
        const snapshots = deps.getSnapshots
          ? await deps.getSnapshots()
          : await deps.snapshotStore.list();
        const briefing: DailyBriefing = await deps.briefingEngine.generate(snapshots, {
          apiKey: settings.apiKey,
          model: settings.model,
          baseUrl: settings.baseUrl.length > 0 ? settings.baseUrl : undefined,
          ...(settings.apiFormat ? { apiFormat: settings.apiFormat } : {}),
          ...(settings.customHeaders ? { headers: settings.customHeaders } : {}),
          temperature: settings.temperature,
        });
        let id: string | undefined;
        if (deps.runtime) {
          try {
            id = (await deps.runtime.saveBriefing(briefing)).id;
          } catch (error) {
            console.warn("Unable to persist the generated briefing.", error);
          }
        }
        const response: BriefingResponse = { ...briefing, remainingQuota: deps.ledger.remaining };
        if (id !== undefined) response.id = id;
        return ok<BriefingResponse>(response);
      } catch (error) {
        if (error instanceof MissingApiKeyError) return fail("MISSING_API_KEY");
        if (error instanceof BriefingConfigError) return fail("INVALID_LLM_CONFIG");
        return fail("BRIEFING_FAILED");
      }
    },
  };
}
