import type {
  FetchedModel,
  LlmProviderSaveInput,
  LlmProvidersListResponse,
  LlmProviderView,
  PiApiFormat,
} from "../../../../packages/core/src/llm/index.ts";

export type { AccountMetricSnapshot, PlatformDescriptor, PlatformId } from "../adapters/platforms.ts";
export type { LlmProbeResult } from "../core/llm-connection.ts";
export type { McpServerSummary } from "../../../../packages/core/src/mcp-client/types.ts";
export type {
  McpConnectionStatus,
  McpConnectionTestResult,
  McpServerConfig,
  McpToolDescriptor,
} from "../../../../packages/core/src/mcp-client/types.ts";
export * from "./ipc-channels.ts";
export type { DraftTargetPlatform } from "../../../../packages/core/src/studio/draft-first.ts";

export type {
  FetchedModel,
  LlmProviderSaveInput,
  LlmProvidersListResponse,
  LlmProviderView,
  PiApiFormat,
};

export interface LlmConfigView {
  configured: boolean;
  model: string;
  baseUrl: string;
  temperature: number;
  apiKeyPreview: string;
}

export interface LlmProviderSaveResponse {
  provider: LlmProviderView;
  state: LlmProvidersListResponse;
}

export interface LlmFetchModelsResponse {
  models: FetchedModel[];
  endpoint: string;
}
