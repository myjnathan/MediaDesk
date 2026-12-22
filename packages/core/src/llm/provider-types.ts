export type PiApiFormat =
  | "openai-completions"
  | "openai-responses"
  | "anthropic-messages"
  | "google-generative-ai";

export type LlmProviderCategory = "official" | "cn" | "aggregator" | "local";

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

export interface FetchedModel {
  id: string;
  ownedBy?: string;
}
