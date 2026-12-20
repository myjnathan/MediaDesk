import type {
  EndpointLatency,
  FetchedModel,
  LlmProviderSaveInput,
  LlmProvidersListResponse,
  LlmProviderView,
  ParsedCcSwitchImport,
  PiApiFormat,
} from "../../../../packages/core/src/llm/index.ts";
export interface LlmConfigView {
  configured: boolean;
  model: string;
  baseUrl: string;
  temperature: number;
  apiKeyPreview: string;
}

export type {
  EndpointLatency,
  FetchedModel,
  LlmProviderSaveInput,
  LlmProvidersListResponse,
  LlmProviderView,
  ParsedCcSwitchImport,
  PiApiFormat,
};

export interface LlmProviderSaveResponse {
  provider: LlmProviderView;
  state: LlmProvidersListResponse;
}

export interface LlmFetchModelsResponse {
  models: FetchedModel[];
  endpoint: string;
}

export interface LlmSpeedtestResponse {
  results: EndpointLatency[];
  fastestUrl: string | null;
}
