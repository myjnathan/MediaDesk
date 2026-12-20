import type {
  McpConnectionTestResult,
  McpServerConfig,
  McpServerSummary,
  McpToolDescriptor,
} from "../../../../packages/core/src/mcp-client/types.ts";
import type { McpServerPresetView } from "../../../../packages/core/src/mcp-client/server-presets.ts";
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
