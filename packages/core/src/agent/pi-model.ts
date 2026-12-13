import { getModel } from "@mariozechner/pi-ai";
import type { Api, Model } from "@mariozechner/pi-ai";
import type { BriefingByokConfig } from "./llm-contract.ts";

export type PiProviderKind = "openai" | "anthropic" | "google" | "deepseek" | "ollama" | "custom";

export interface PiModelResolution {
  provider: PiProviderKind;
  label: string;
  model: Model<Api>;
}

interface ProviderDefaults {
  api: Api;
  baseUrl: string;
  registry: string | null;
}

const PROVIDER_DEFAULTS: Record<PiProviderKind, ProviderDefaults> = {
  openai: { api: "openai-completions", baseUrl: "https://api.openai.com/v1", registry: null },
  anthropic: {
    api: "anthropic-messages",
    baseUrl: "https://api.anthropic.com",
    registry: "anthropic",
  },
  google: {
    api: "google-generative-ai",
    baseUrl: "https://generativelanguage.googleapis.com",
    registry: "google",
  },
  deepseek: { api: "openai-completions", baseUrl: "https://api.deepseek.com", registry: "deepseek" },
  ollama: { api: "openai-completions", baseUrl: "http://127.0.0.1:11434/v1", registry: null },
  custom: { api: "openai-completions", baseUrl: "https://api.openai.com/v1", registry: null },
};

const PROVIDER_LABELS: Record<PiProviderKind, string> = {
  openai: "OpenAI",
  anthropic: "Anthropic",
  google: "Google",
  deepseek: "DeepSeek",
  ollama: "Ollama",
  custom: "LLM",
};

function piProviderLabel(kind: PiProviderKind): string {
  return PROVIDER_LABELS[kind];
}

const EXPLICIT_PROVIDERS: Record<string, PiProviderKind> = {
  openai: "openai",
  "openai-compatible": "custom",
  "openai-completions": "custom",
  anthropic: "anthropic",
  claude: "anthropic",
  google: "google",
  gemini: "google",
  deepseek: "deepseek",
  ollama: "ollama",
  custom: "custom",
};

export function inferPiProvider(config: BriefingByokConfig): PiProviderKind {
  const explicit = (config.provider ?? "").trim().toLowerCase();
  if (explicit.length > 0 && EXPLICIT_PROVIDERS[explicit]) {
    return EXPLICIT_PROVIDERS[explicit]!;
  }

  const baseUrl = (config.baseUrl ?? "").toLowerCase();
  const model = (config.model ?? "").trim().toLowerCase();
  if (baseUrl.includes("anthropic") || model.startsWith("claude")) return "anthropic";
  if (
    baseUrl.includes("generativelanguage") ||
    baseUrl.includes("googleapis") ||
    model.startsWith("gemini")
  ) {
    return "google";
  }
  if (baseUrl.includes("deepseek") || model.startsWith("deepseek")) return "deepseek";
  if (baseUrl.includes("11434") || baseUrl.includes("ollama")) return "ollama";
  if (baseUrl.includes("openai.com") || /^(gpt-|o1|o3|o4|chatgpt)/.test(model)) return "openai";
  return "custom";
}

function lookupRegistryModel(provider: PiProviderKind, modelId: string): Model<Api> | undefined {
  const registry = PROVIDER_DEFAULTS[provider].registry;
  if (!registry || modelId.length === 0) return undefined;
  const lookup = getModel as unknown as (p: string, id: string) => Model<Api> | undefined;
  return lookup(registry, modelId);
}

function synthesizeModel(
  provider: PiProviderKind,
  modelId: string,
  baseUrl: string,
  explicitApi?: Api,
  headers?: Record<string, string>,
): Model<Api> {
  const id = modelId.length > 0 ? modelId : "default";
  return {
    id,
    name: id,
    api: explicitApi ?? PROVIDER_DEFAULTS[provider].api,
    provider,
    baseUrl,
    ...(headers && Object.keys(headers).length > 0 ? { headers } : {}),
    reasoning: false,
    input: ["text"],
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    contextWindow: 128_000,
    maxTokens: 8_192,
  };
}

/**
 * Resolve MediaDesk BYOK config to a pi-ai Model. Known registry entries keep
 * their API/compat metadata; an explicit baseUrl, apiFormat, or headers always win
 * so custom gateways, CC-Switch relays, and local OpenAI-compatible servers keep
 * working. The API key is never stored on the model.
 */
export function resolvePiModel(config: BriefingByokConfig): PiModelResolution {
  const provider = inferPiProvider(config);
  const modelId = (config.model ?? "").trim();
  const explicitBaseUrl = (config.baseUrl ?? "").trim().replace(/\/+$/, "");
  const baseUrl = explicitBaseUrl.length > 0 ? explicitBaseUrl : PROVIDER_DEFAULTS[provider].baseUrl;
  const known = lookupRegistryModel(provider, modelId);
  const customHeaders =
    config.headers && Object.keys(config.headers).length > 0 ? config.headers : undefined;
  const model = known
    ? ({
        ...known,
        baseUrl,
        ...(config.apiFormat ? { api: config.apiFormat } : {}),
        ...(customHeaders ? { headers: { ...known.headers, ...customHeaders } } : {}),
      } as Model<Api>)
    : synthesizeModel(provider, modelId, baseUrl, config.apiFormat, customHeaders);
  return { provider, label: piProviderLabel(provider), model };
}
