import type { AccountMetricSnapshot, PlatformDescriptor, PlatformId } from "../adapters/platforms.ts";
import type { LoginWindowMetadata } from "../adapters/base-adapter.ts";
import type { MaskedApiKey } from "../api-server/local-api.ts";
import type { PlanTier } from "../billing/quota-ledger.ts";
import type { DailyBriefing } from "../core/briefing-engine.ts";
import type { StoredSecretPreview } from "../vault/credential-vault.ts";
import type { LicenseClaims } from "../../../license-server/src/server.ts";
import type {
  RemoteBriefing,
  RemoteDraft,
  RemotePlatformSnapshot,
  RemoteSubagent,
} from "../../../../packages/core/src/contracts/remote-api.ts";
import type { McpServerSummary } from "../../../../packages/core/src/mcp-client/types.ts";

export type { AccountMetricSnapshot, PlatformDescriptor, PlatformId };
export type { LoginWindowMetadata };
export type { MaskedApiKey };
export type { PlanTier };
export type { DailyBriefing };
export type { StoredSecretPreview };
export type { LicenseClaims };
export type { RemoteBriefing, RemoteDraft, RemotePlatformSnapshot, RemoteSubagent };
export type { McpServerSummary };

export type IpcChannel =
  | "platforms:list"
  | "platforms:sync"
  | "platforms:qr-login"
  | "vault:list"
  | "vault:set"
  | "llm:get-config"
  | "llm:set-config"
  | "briefing:generate"
  | "billing:status"
  | "billing:activate"
  | "apikeys:list"
  | "apikeys:issue"
  | "apikeys:revoke"
  | "workspace:snapshot"
  | "subagents:start"
  | "subagents:cancel"
  | "mcp:import-draft"
  | "style:save";

export type IpcErrorCode =
  | "UNKNOWN_CHANNEL"
  | "INVALID_PAYLOAD"
  | "INTERNAL_ERROR"
  | "PRO_PLAN_REQUIRED"
  | "QUOTA_EXCEEDED"
  | "REQUEST_CONFLICT"
  | "SYNC_FAILED"
  | "VAULT_MISSING_COOKIE"
  | "MISSING_API_KEY"
  | "INVALID_LLM_CONFIG"
  | "BRIEFING_FAILED"
  | "INVALID_LICENSE"
  | "LICENSE_NOT_CONFIGURED"
  | "UNKNOWN_SUBAGENT"
  | "MCP_NOT_CONFIGURED"
  | "MCP_IMPORT_FAILED";

export interface IpcError {
  code: IpcErrorCode;
  message: string;
}

export type IpcResult<T> = { ok: true; data: T } | { ok: false; error: IpcError };

export const IPC_CHANNELS: readonly IpcChannel[] = [
  "platforms:list",
  "platforms:sync",
  "platforms:qr-login",
  "vault:list",
  "vault:set",
  "llm:get-config",
  "llm:set-config",
  "briefing:generate",
  "billing:status",
  "billing:activate",
  "apikeys:list",
  "apikeys:issue",
  "apikeys:revoke",
  "workspace:snapshot",
  "subagents:start",
  "subagents:cancel",
  "mcp:import-draft",
  "style:save",
];

const CHANNEL_SET: ReadonlySet<string> = new Set(IPC_CHANNELS);

export function isIpcChannel(value: unknown): value is IpcChannel {
  return typeof value === "string" && CHANNEL_SET.has(value);
}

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

export type BriefingResponse = DailyBriefing & { remainingQuota: number };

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

export interface WorkspaceStyleView {
  exists: boolean;
  content: string;
}

export interface WorkspaceTodayView {
  latestBriefing: RemoteBriefing | null;
  snapshots: RemotePlatformSnapshot[];
  tier: PlanTier;
  remaining: number;
}

export type WorkspaceDraft = RemoteDraft & {
  sourceDocumentId: string;
  importedAt: string;
  url?: string;
};

export interface WorkspaceSnapshot {
  today: WorkspaceTodayView;
  drafts: WorkspaceDraft[];
  subagents: RemoteSubagent[];
  mcpServers: McpServerSummary[];
  style: WorkspaceStyleView;
}

export interface SubagentStartRequest {
  type: string;
  input?: unknown;
}

export interface SubagentCancelRequest {
  id: string;
}

export interface SubagentCancelResponse {
  id: string;
  cancelled: boolean;
}

export interface McpImportDraftRequest {
  serverId: string;
  documentId: string;
  title?: string;
}

export interface StyleSaveRequest {
  content: string;
}

export interface StyleSaveResponse {
  saved: true;
}
