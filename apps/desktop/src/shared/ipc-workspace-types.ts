import type { PlanTier } from "../billing/quota-ledger.ts";
import type {
  RemoteBriefing,
  RemoteDraft,
  RemotePlatformSnapshot,
  RemoteSubagent,
} from "../../../../packages/core/src/contracts/remote-api.ts";
import type {
  McpConnectionTestResult,
  McpServerConfig,
  McpServerSummary,
  McpToolDescriptor,
} from "../../../../packages/core/src/mcp-client/types.ts";
import type { McpServerPresetView } from "../../../../packages/core/src/mcp-client/server-presets.ts";
import type { DraftTargetPlatform } from "../../../../packages/core/src/studio/draft-first.ts";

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

export interface DraftCreateRequest {
  title?: string;
  markdown?: string;
}

export interface DraftCreateResponse {
  draft: WorkspaceDraft;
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
