export type McpTransportKind = "stdio" | "sse" | "streamableHttp" | "http";
export type McpPresetId = "notion" | "google-docs" | "filesystem";

export interface McpServerConfig {
  id: string;
  name: string;
  transport: McpTransportKind;
  command?: string;
  args?: string[];
  env?: Record<string, string>;
  url?: string;
  headers?: Record<string, string>;
  vaultKeyId?: string;
  tokenEnv?: string;
  preset?: McpPresetId;
}

export interface McpServerSummary {
  id: string;
  name: string;
  transport: McpTransportKind;
  preset?: McpPresetId;
  configured: boolean;
  credentialPreview?: string;
}

export interface McpToolDescriptor {
  name: string;
  description?: string;
  inputSchema?: unknown;
  enabled?: boolean;
}

export type McpConnectionStatus =
  | "connected"
  | "auth_failed"
  | "spawn_failed"
  | "timeout"
  | "network_error"
  | "rpc_error"
  | "invalid_response";

export interface McpConnectionTestResult {
  status: McpConnectionStatus;
  toolCount: number;
  tools: McpToolDescriptor[];
  elapsedMs: number;
}

export interface McpDraft {
  id: string;
  serverId: string;
  source: McpPresetId;
  sourceDocumentId: string;
  title: string;
  markdown: string;
  url?: string;
  fetchedAt: string;
}

export interface McpDraftRequest {
  serverId: string;
  documentId: string;
  preset?: McpPresetId;
  title?: string;
}

export interface McpContentSource {
  listServers(): McpServerSummary[];
  fetchDocumentAsDraft(input: McpDraftRequest): Promise<McpDraft>;
  close?(): Promise<void> | void;
}

export interface McpVaultLike {
  getSecret(keyId: string): string | null;
  listPreviews?(): Array<{ keyId: string; prefix: string }>;
}
