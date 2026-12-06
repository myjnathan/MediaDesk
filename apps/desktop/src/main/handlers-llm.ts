import {
  BriefingConfigError,
  MissingApiKeyError,
} from "../core/briefing-engine.ts";
import type { DailyBriefing } from "../core/briefing-engine.ts";
import { probeLlmConnection } from "../core/llm-connection.ts";
import type { StoredSecretPreview } from "../vault/credential-vault.ts";
import {
  LLM_API_KEY_ID,
  LLM_CONFIG_ID,
  readLlmSettings,
} from "./studio-support.ts";
import type { BriefingResponse, LlmConfigView } from "../shared/ipc-contract.ts";
import type { DesktopIpcDependencies, IpcHandlers } from "./ipc-types.ts";
import { fail, isRecord, nonEmptyString, ok, readOptionalRecord } from "./ipc-result.ts";

const DEFAULT_TEMPERATURE = 0.2;

export function createLlmHandlers(
  deps: DesktopIpcDependencies,
): Partial<IpcHandlers> {
  const readLlmConfig = (): LlmConfigView => {
    const apiKey = deps.vault.getSecret(LLM_API_KEY_ID);
    if (!apiKey) {
      return {
        configured: false,
        model: "",
        baseUrl: "",
        temperature: DEFAULT_TEMPERATURE,
        apiKeyPreview: "",
      };
    }
    let model = "";
    let baseUrl = "";
    let temperature = DEFAULT_TEMPERATURE;
    const raw = deps.vault.getSecret(LLM_CONFIG_ID);
    if (raw) {
      try {
        const parsed: unknown = JSON.parse(raw);
        if (isRecord(parsed)) {
          if (typeof parsed.model === "string") model = parsed.model;
          if (typeof parsed.baseUrl === "string") baseUrl = parsed.baseUrl;
          if (typeof parsed.temperature === "number" && Number.isFinite(parsed.temperature)) {
            temperature = parsed.temperature;
          }
        }
      } catch {
        // Corrupt config falls back to defaults; the key itself is still usable.
      }
    }
    return {
      configured: true,
      model,
      baseUrl,
      temperature,
      apiKeyPreview: `${apiKey.slice(0, 4)}****`,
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
        model: payload.model,
        baseUrl: typeof payload.baseUrl === "string" ? payload.baseUrl : "",
        temperature:
          typeof payload.temperature === "number" ? payload.temperature : DEFAULT_TEMPERATURE,
      };
      try {
        deps.vault.setSecret(LLM_API_KEY_ID, apiKey);
        deps.vault.setSecret(LLM_CONFIG_ID, JSON.stringify(config));
        await deps.vault.flush();
        return ok(readLlmConfig());
      } catch {
        return fail("INTERNAL_ERROR");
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

      const settings = readLlmSettings(deps.vault);
      const apiKey = nonEmptyString(record.apiKey) ?? settings?.apiKey ?? "";
      const model = nonEmptyString(record.model) ?? settings?.model ?? "";
      if (apiKey.trim().length === 0) return fail("MISSING_API_KEY");
      if (model.trim().length === 0) return fail("INVALID_LLM_CONFIG");
      const requestedBaseUrl = typeof record.baseUrl === "string" ? record.baseUrl.trim() : "";
      const baseUrl =
        requestedBaseUrl.length > 0 ? requestedBaseUrl : (settings?.baseUrl ?? "");

      try {
        const probe = deps.probeLlm ?? probeLlmConnection;
        const result = await probe({
          apiKey,
          model,
          baseUrl: baseUrl.length > 0 ? baseUrl : undefined,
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

      const apiKey = deps.vault.getSecret(LLM_API_KEY_ID);
      if (!apiKey) return fail("MISSING_API_KEY");
      const config = readLlmConfig();

      try {
        const snapshots = deps.getSnapshots
          ? await deps.getSnapshots()
          : await deps.snapshotStore.list();
        const briefing: DailyBriefing = await deps.briefingEngine.generate(snapshots, {
          apiKey,
          model: config.model,
          baseUrl: config.baseUrl.length > 0 ? config.baseUrl : undefined,
          temperature: config.temperature,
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
