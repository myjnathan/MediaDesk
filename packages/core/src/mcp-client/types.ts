export type McpTransportKind = "stdio" | "streamableHttp" | "http";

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
}

export interface McpServerSummary {
  id: string;
  name: string;
  transport: McpTransportKind;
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

export interface McpVaultLike {
  getSecret(keyId: string): string | null;
  listPreviews?(): Array<{ keyId: string; prefix: string }>;
}
