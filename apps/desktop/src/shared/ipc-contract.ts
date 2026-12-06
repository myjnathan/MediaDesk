import type { AccountMetricSnapshot, PlatformDescriptor, PlatformId } from "../adapters/platforms.ts";
import type { LoginWindowMetadata } from "../adapters/base-adapter.ts";
import type {
  ChallengeKind,
  ChallengeSignal,
  SessionPhase,
  SessionStatusView,
} from "../adapters/session-protocol.ts";
import type { MaskedApiKey } from "../api-server/local-api.ts";
import type { PlanTier } from "../billing/quota-ledger.ts";
import type { DailyBriefing } from "../core/briefing-engine.ts";
import type { LlmProbeResult } from "../core/llm-connection.ts";
import type { StoredSecretPreview } from "../vault/credential-vault.ts";
import type { LicenseClaims } from "../../../license-server/src/server.ts";
import type {
  RemoteBriefing,
  RemoteDraft,
  RemotePlatformSnapshot,
  RemoteSubagent,
} from "../../../../packages/core/src/contracts/remote-api.ts";
import type { McpServerSummary } from "../../../../packages/core/src/mcp-client/types.ts";
import type {
  McpConnectionTestResult,
  McpServerConfig,
  McpToolDescriptor,
} from "../../../../packages/core/src/mcp-client/types.ts";
import type { McpServerPresetView } from "../../../../packages/core/src/mcp-client/server-presets.ts";
import type { StudioTheme } from "../../../../packages/core/src/studio/tokens.ts";
import type { DraftTargetPlatform } from "../../../../packages/core/src/studio/draft-first.ts";
import type { GuardrailCardPage, GuardrailFinding } from "../../../../packages/core/src/studio/guardrail.ts";
import type { MediaWarning } from "../../../../packages/core/src/studio/media-rewrite.ts";
import type { TweetWarning } from "../../../../packages/core/src/studio/tweet.ts";
import type {
  ScheduleCreateInput,
  ScheduleItem,
  ScheduleScanResult,
  ScheduleStatus,
} from "../../../../packages/core/src/schedule/types.ts";

export type { AccountMetricSnapshot, PlatformDescriptor, PlatformId };
export type { StudioTheme, DraftTargetPlatform, GuardrailCardPage, GuardrailFinding };
export type { MediaWarning, TweetWarning };
export type { ScheduleCreateInput, ScheduleItem, ScheduleScanResult, ScheduleStatus };
export type { LoginWindowMetadata };
export type { ChallengeKind, ChallengeSignal, SessionPhase, SessionStatusView };
export type { MaskedApiKey };
export type { PlanTier };
export type { DailyBriefing };
export type { StoredSecretPreview };
export type { LicenseClaims };
export type { RemoteBriefing, RemoteDraft, RemotePlatformSnapshot, RemoteSubagent };
export type { McpServerSummary };
export type { McpConnectionTestResult, McpServerConfig, McpToolDescriptor };
export type { McpServerPresetView };

export type IpcChannel =
  | "platforms:list"
  | "platforms:sync"
  | "platforms:sync-batch"
  | "platforms:qr-login"
  | "platforms:session-start"
  | "platforms:session-status"
  | "platforms:session-close"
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
  | "mcp:list-servers"
  | "mcp:import-json"
  | "mcp:save-server"
  | "mcp:remove-server"
  | "mcp:test-connection"
  | "mcp:list-tools"
  | "style:save"
  | "studio:edit"
  | "studio:render-card"
  | "studio:wechat-theme"
  | "studio:guardrail"
  | "studio:push-drafts"
  | "studio:push-drafts-batch"
  | "studio:copy-wechat"
  | "studio:export-cards"
  | "studio:reveal-export"
  | "x:copy-compliant-tweet"
  | "x:open-composer"
  | "drafts:create"
  | "llm:test-connection"
  | "schedule:list"
  | "schedule:create"
  | "schedule:reschedule"
  | "schedule:complete";

export type IpcErrorCode =
  | "UNKNOWN_CHANNEL"
  | "INVALID_PAYLOAD"
  | "INTERNAL_ERROR"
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
  | "MCP_IMPORT_FAILED"
  | "DRAFT_NOT_FOUND"
  | "PUSH_NOT_CONFIGURED"
  | "RENDER_FAILED"
  | "EDIT_FAILED"
  | "GUARDRAIL_BLOCKED"
  | "SESSION_NOT_READY"
  | "SESSION_EXPIRED"
  | "HUMAN_ACTION_REQUIRED"
  | "DRAFT_UNSUPPORTED"
  | "MCP_INVALID_JSON"
  | "MCP_UNKNOWN_SERVER"
  | "MCP_SECRET_MISSING"
  | "CLIPBOARD_UNAVAILABLE"
  | "EXPORT_FAILED"
  | "PATH_NOT_ALLOWED"
  | "SCHEDULE_NOT_FOUND"
  | "SCHEDULE_INVALID"
  | "TWEET_EMPTY"
  | "COMPOSER_UNAVAILABLE";

export const IPC_ERROR_CODES: readonly IpcErrorCode[] = [
  "UNKNOWN_CHANNEL",
  "INVALID_PAYLOAD",
  "INTERNAL_ERROR",
  "QUOTA_EXCEEDED",
  "REQUEST_CONFLICT",
  "SYNC_FAILED",
  "VAULT_MISSING_COOKIE",
  "MISSING_API_KEY",
  "INVALID_LLM_CONFIG",
  "BRIEFING_FAILED",
  "INVALID_LICENSE",
  "LICENSE_NOT_CONFIGURED",
  "UNKNOWN_SUBAGENT",
  "MCP_NOT_CONFIGURED",
  "MCP_IMPORT_FAILED",
  "DRAFT_NOT_FOUND",
  "PUSH_NOT_CONFIGURED",
  "RENDER_FAILED",
  "EDIT_FAILED",
  "GUARDRAIL_BLOCKED",
  "SESSION_NOT_READY",
  "SESSION_EXPIRED",
  "HUMAN_ACTION_REQUIRED",
  "DRAFT_UNSUPPORTED",
  "MCP_INVALID_JSON",
  "MCP_UNKNOWN_SERVER",
  "MCP_SECRET_MISSING",
  "CLIPBOARD_UNAVAILABLE",
  "EXPORT_FAILED",
  "PATH_NOT_ALLOWED",
  "SCHEDULE_NOT_FOUND",
  "SCHEDULE_INVALID",
  "TWEET_EMPTY",
  "COMPOSER_UNAVAILABLE",
];

export interface IpcError {
  code: IpcErrorCode;
  message: string;
}

export type IpcResult<T> = { ok: true; data: T } | { ok: false; error: IpcError };

export const IPC_CHANNELS: readonly IpcChannel[] = [
  "platforms:list",
  "platforms:sync",
  "platforms:sync-batch",
  "platforms:qr-login",
  "platforms:session-start",
  "platforms:session-status",
  "platforms:session-close",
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
  "mcp:list-servers",
  "mcp:import-json",
  "mcp:save-server",
  "mcp:remove-server",
  "mcp:test-connection",
  "mcp:list-tools",
  "style:save",
  "studio:edit",
  "studio:render-card",
  "studio:wechat-theme",
  "studio:guardrail",
  "studio:push-drafts",
  "studio:push-drafts-batch",
  "studio:copy-wechat",
  "studio:export-cards",
  "studio:reveal-export",
  "x:copy-compliant-tweet",
  "x:open-composer",
  "drafts:create",
  "llm:test-connection",
  "schedule:list",
  "schedule:create",
  "schedule:reschedule",
  "schedule:complete",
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

export interface DraftCreateRequest {
  title?: string;
  markdown?: string;
}

export interface DraftCreateResponse {
  draft: WorkspaceDraft;
}

export interface LlmTestConnectionRequest {
  apiKey?: string;
  model?: string;
  baseUrl?: string;
}

export type LlmTestConnectionResponse = LlmProbeResult;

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
  serverId: string;
  sourceDocumentId: string;
  fetchedAt: string;
  importedAt: string;
  url?: string;
  pushedAt?: string;
  platform?: DraftTargetPlatform;
  pushMode?: "drafts";
  remoteDraftId?: string;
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

export type StudioAction = "save" | "rewrite" | "undo" | "redo";

export interface StudioEditRequest {
  draftId: string;
  action: StudioAction;
  message?: string;
  selection?: string;
  markdown?: string;
  title?: string;
}

export interface StudioEditResponse {
  draftId: string;
  content: string;
  title: string;
  canUndo: boolean;
  canRedo: boolean;
  reply?: string;
}

export interface StudioCardPageView {
  index: number;
  width: number;
  height: number;
  html: string;
  pngDataUrl?: string;
}

export interface StudioCardRenderRequest {
  draftId?: string;
  markdown?: string;
  title?: string;
  theme: StudioTheme;
}

export interface StudioCardRenderResponse {
  theme: StudioTheme;
  pages: StudioCardPageView[];
  captured: boolean;
}

export interface StudioWechatRenderRequest {
  markdown: string;
  title?: string;
  theme: StudioTheme;
}

export interface StudioWechatRenderResponse {
  theme: StudioTheme;
  html: string;
}

export interface StudioGuardrailRequest {
  draftId?: string;
  markdown?: string;
  title?: string;
  platform: DraftTargetPlatform;
  cardPages?: GuardrailCardPage[];
}

export interface StudioGuardrailResponse {
  platform: DraftTargetPlatform;
  ok: boolean;
  findings: GuardrailFinding[];
  counts: { block: number; warn: number };
}

export interface StudioPushRequest {
  draftId: string;
  platform: DraftTargetPlatform;
  cardPages?: GuardrailCardPage[];
}

export interface StudioPushResponse {
  draftId: string;
  platform: DraftTargetPlatform;
  mode: "drafts";
  autoPublish: false;
  remoteDraftId?: string;
  url?: string;
}

export interface McpListServersResponse {
  servers: McpServerSummary[];
  presets: McpServerPresetView[];
}

export interface McpImportJsonRequest {
  json: string;
}

export interface McpImportJsonResponse {
  imported: McpServerSummary[];
}

export interface McpSaveServerRequest {
  server: McpServerConfig;
  secrets?: Record<string, string>;
}

export interface McpSaveServerResponse {
  server: McpServerSummary;
}

export interface McpRemoveServerRequest {
  id: string;
}

export interface McpRemoveServerResponse {
  id: string;
  removed: boolean;
}

export interface McpTestConnectionRequest {
  id: string;
}

export type McpTestConnectionResponse = McpConnectionTestResult;

export interface McpListToolsRequest {
  id: string;
}

export interface McpListToolsResponse {
  serverId: string;
  tools: McpToolDescriptor[];
}

export interface StudioCopyWechatRequest {
  draftId?: string;
  markdown?: string;
  title?: string;
  theme: StudioTheme;
}

export interface StudioCopyWechatResponse {
  copied: true;
  html: string;
  warnings: GuardrailFinding[];
}

export interface StudioExportCardsRequest {
  draftId?: string;
  markdown?: string;
  title?: string;
  theme: StudioTheme;
  scale: 1 | 2;
  format: "png" | "zip";
}

export type StudioExportCardsResponse =
  | {
      cancelled: false;
      directory: string;
      files: string[];
      zipPath?: string;
      pageCount: number;
      scale: 1 | 2;
    }
  | { cancelled: true };

export interface StudioRevealExportRequest {
  path: string;
}

export interface StudioRevealExportResponse {
  revealed: true;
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

export type DraftBatchStatus =
  | "pushed"
  | "copy_required"
  | "guardrail_blocked"
  | "session_expired"
  | "human_action_required"
  | "session_not_ready"
  | "push_not_configured"
  | "draft_unsupported"
  | "failed";

export interface StudioPushBatchResult {
  platform: DraftTargetPlatform;
  status: DraftBatchStatus;
  remoteDraftId?: string;
  url?: string;
  warnings?: MediaWarning[];
  errorCode?: IpcErrorCode;
}

export interface StudioPushBatchRequest {
  draftId: string;
  platforms: DraftTargetPlatform[];
  cardPages?: GuardrailCardPage[];
}

export interface StudioPushBatchResponse {
  draftId: string;
  results: StudioPushBatchResult[];
}

export interface XCopyCompliantTweetRequest {
  draftId?: string;
  markdown?: string;
  title?: string;
}

export interface XCopyCompliantTweetResponse {
  copied: true;
  text: string;
  composerUrl: string;
  warnings: TweetWarning[];
}

export interface ScheduleListResponse {
  items: ScheduleItem[];
  scan: {
    dueCount: number;
    catchUpCount: number;
    staleCount: number;
    message: string | null;
  };
}

export type ScheduleCreateRequest = ScheduleCreateInput;

export interface ScheduleCreateResponse {
  item: ScheduleItem;
}

export interface ScheduleRescheduleRequest {
  id: string;
  plannedAt: string;
}

export interface ScheduleRescheduleResponse {
  item: ScheduleItem;
}

export interface ScheduleCompleteRequest {
  id: string;
}

export interface ScheduleCompleteResponse {
  item: ScheduleItem;
}

