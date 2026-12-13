export type PiApiFormat =
  | "openai-completions"
  | "openai-responses"
  | "anthropic-messages"
  | "google-generative-ai";

export type LlmProviderCategory = "official" | "cn" | "aggregator" | "local";

export interface LlmPresetModelOption {
  id: string;
  label?: string;
  context?: string;
}

export interface LlmProviderPreset {
  id: string;
  name: string;
  category: LlmProviderCategory;
  apiFormat: PiApiFormat;
  baseUrl: string;
  fallbackEndpoints?: readonly string[];
  defaultModel: string;
  models: readonly LlmPresetModelOption[];
  requiresApiKey: boolean;
  defaultApiKey?: string;
  websiteUrl?: string;
  apiKeyUrl?: string;
  description: string;
  aliases?: readonly string[];
}

export interface LlmProviderView {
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
  hasApiKey: boolean;
  apiKeyPreview: string;
  sortOrder: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface LlmProviderSaveInput {
  id?: string;
  presetId?: string;
  name: string;
  category?: LlmProviderCategory;
  apiFormat?: PiApiFormat;
  baseUrl: string;
  endpoints?: string[];
  model: string;
  models?: string[];
  apiKey?: string;
  temperature?: number;
  customHeaders?: Record<string, string>;
  notes?: string;
  activate?: boolean;
}

export interface LlmProvidersListResponse {
  providers: LlmProviderView[];
  activeId: string | null;
}

export type EndpointLatencyTier = "fast" | "medium" | "slow" | "error";

export interface EndpointLatency {
  url: string;
  latencyMs: number | null;
  status: number | null;
  tier: EndpointLatencyTier;
  error: string | null;
}

export interface FetchedModel {
  id: string;
  ownedBy?: string;
}

export interface ParsedCcSwitchImport {
  name: string;
  presetId: string;
  category: LlmProviderCategory;
  apiFormat: PiApiFormat;
  baseUrl: string;
  endpoints: string[];
  model: string;
  models: string[];
  apiKey: string;
  customHeaders: Record<string, string>;
  notes: string;
}
