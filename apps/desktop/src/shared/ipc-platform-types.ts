import type { AccountMetricSnapshot, PlatformId } from "../adapters/platforms.ts";
import type { PlanTier } from "../billing/quota-ledger.ts";
import type { DailyBriefing } from "../core/briefing-engine.ts";
import type { LlmProbeResult } from "../core/llm-connection.ts";
import type { LicenseClaims } from "../../../license-server/src/server.ts";
import type {
  EndpointLatency,
  FetchedModel,
  LlmProviderSaveInput,
  LlmProvidersListResponse,
  LlmProviderView,
  ParsedCcSwitchImport,
  PiApiFormat,
} from "../../../../packages/core/src/llm/index.ts";
import type {
  TailRemoteDirectInput,
  TailRemoteDisplay,
  TailRemoteDisplayInput,
  TailRemoteInstallResult,
  TailRemoteQrView,
  TailRemoteSession,
  TailRemoteStatus,
  TailRemoteWakeResult,
} from "../../../../packages/core/src/tailremote/index.ts";
import type { IpcErrorCode } from "./ipc-channels.ts";

export interface PlatformsSyncRequest {
  platforms?: PlatformId[];
  requestId?: string;
}

export interface PlatformsSyncResponse {
  snapshots: AccountMetricSnapshot[];
  remainingQuota: number;
}

export interface PlatformQrLoginRequest {
  platform: PlatformId;
}

export interface PlatformSessionRequest {
  platform: PlatformId;
}

export interface PlatformSessionCloseResponse {
  platform: PlatformId;
  state: "closed";
}

export interface VaultSetRequest {
  keyId: string;
  secret: string;
}

export interface LlmConfigView {
  configured: boolean;
  model: string;
  baseUrl: string;
  temperature: number;
  apiKeyPreview: string;
}

export interface LlmSetConfigRequest {
  apiKey: string;
  model: string;
  baseUrl?: string;
  temperature?: number;
}

export type BriefingGenerateRequest = { requestId?: string };

export type BriefingResponse = DailyBriefing & { remainingQuota: number; id?: string };

export interface LlmTestConnectionRequest {
  providerId?: string;
  apiKey?: string;
  model?: string;
  baseUrl?: string;
  apiFormat?: PiApiFormat;
  customHeaders?: Record<string, string>;
}

export type LlmTestConnectionResponse = LlmProbeResult;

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

export type {
  TailRemoteDirectInput,
  TailRemoteDisplay,
  TailRemoteDisplayInput,
  TailRemoteInstallResult,
  TailRemoteQrView,
  TailRemoteSession,
  TailRemoteStatus,
  TailRemoteWakeResult,
};

export interface OpenComposerRequest {
  text: string;
}

export interface OpenComposerResponse {
  opened: true;
  url: string;
}

export interface BillingStatus {
  tier: PlanTier;
  remaining: number;
  license: LicenseClaims | null;
}

export interface BillingActivateRequest {
  token: string;
}

export interface BillingActivateResponse {
  valid: true;
  tier: PlanTier;
  remaining: number;
  license: LicenseClaims;
}

export interface IssuedApiKeyView {
  id: string;
  prefix: string;
  masked: string;
  plainKey: string;
}

export interface ApiKeyRevokeRequest {
  id: string;
}

export interface ApiKeyRevokeResponse {
  id: string;
  revoked: boolean;
}

export type SyncBatchStatus =
  | "succeeded"
  | "session_expired"
  | "human_action_required"
  | "session_not_ready"
  | "missing_cookie"
  | "failed";

export interface PlatformsSyncBatchResult {
  platform: PlatformId;
  status: SyncBatchStatus;
  snapshot?: AccountMetricSnapshot;
  errorCode?: IpcErrorCode;
}

export interface PlatformsSyncBatchResponse {
  results: PlatformsSyncBatchResult[];
  remainingQuota: number;
}
