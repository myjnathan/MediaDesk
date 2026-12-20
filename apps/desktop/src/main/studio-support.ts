export const LLM_API_KEY_ID = "llm:apiKey";
export const LLM_CONFIG_ID = "llm:config";
const DEFAULT_TEMPERATURE = 0.2;
export interface SecretReader {
  getSecret(keyId: string): string | null;
}

export interface LlmSettings {
  apiKey: string;
  model: string;
  baseUrl: string;
  temperature: number;
  apiFormat?: "openai-completions" | "openai-responses" | "anthropic-messages" | "google-generative-ai";
  customHeaders?: Record<string, string>;
}

const VALID_API_FORMATS = new Set([
  "openai-completions",
  "openai-responses",
  "anthropic-messages",
  "google-generative-ai",
]);

export function readLlmSettings(vault: SecretReader): LlmSettings | null {
  const apiKey = vault.getSecret(LLM_API_KEY_ID);
  if (!apiKey) return null;
  let model = "";
  let baseUrl = "";
  let temperature = DEFAULT_TEMPERATURE;
  let apiFormat: LlmSettings["apiFormat"];
  let customHeaders: Record<string, string> | undefined;
  const raw = vault.getSecret(LLM_CONFIG_ID);
  if (raw) {
    try {
      const parsed: unknown = JSON.parse(raw);
      if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)) {
        const record = parsed as Record<string, unknown>;
        if (typeof record.model === "string") model = record.model;
        if (typeof record.baseUrl === "string") baseUrl = record.baseUrl;
        if (typeof record.temperature === "number" && Number.isFinite(record.temperature)) {
          temperature = record.temperature;
        }
        if (typeof record.apiFormat === "string" && VALID_API_FORMATS.has(record.apiFormat)) {
          apiFormat = record.apiFormat as LlmSettings["apiFormat"];
        }
        if (
          typeof record.customHeaders === "object" &&
          record.customHeaders !== null &&
          !Array.isArray(record.customHeaders)
        ) {
          const clean: Record<string, string> = {};
          for (const [key, value] of Object.entries(record.customHeaders as Record<string, unknown>)) {
            if (typeof value === "string" && key.trim().length > 0) clean[key.trim()] = value;
          }
          if (Object.keys(clean).length > 0) customHeaders = clean;
        }
      }
    } catch {
      // Corrupt config keeps the key usable with defaults.
    }
  }
  return {
    apiKey,
    model,
    baseUrl,
    temperature,
    ...(apiFormat ? { apiFormat } : {}),
    ...(customHeaders ? { customHeaders } : {}),
  };
}

export type StudioInputContext=import("./ipc-types.ts").DesktopIpcDependencies;
