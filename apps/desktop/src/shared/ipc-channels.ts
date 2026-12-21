export const IPC_CHANNELS = [
  "studio:works",
  "web:side",
  "creator:tools",
  "creator:accounts",
  "creator:library",
  "library:migrate",
  "account:session",
  "schedule:local",
  "mcp:list-servers",
  "mcp:import-json",
  "mcp:save-server",
  "mcp:remove-server",
  "mcp:test-connection",
  "mcp:list-tools",
  "llm:get-config",
  "llm:set-config",
  "llm:providers-list",
  "llm:provider-save",
  "llm:provider-activate",
  "llm:provider-duplicate",
  "llm:provider-delete",
  "llm:provider-reorder",
  "llm:fetch-models",
  "llm:speedtest-endpoints",
  "llm:import-ccswitch",
  "llm:test-connection"
] as const;
export type IpcChannel = (typeof IPC_CHANNELS)[number];

export type IpcErrorCode =
  | "UNKNOWN_CHANNEL"
  | "INVALID_PAYLOAD"
  | "INTERNAL_ERROR"
  | "REQUEST_CONFLICT"
  | "MISSING_API_KEY"
  | "INVALID_LLM_CONFIG"
  | "LLM_NETWORK_ERROR"
  | "MCP_NOT_CONFIGURED"
  | "MCP_IMPORT_FAILED"
  | "EDIT_FAILED"
  | "MCP_INVALID_JSON"
  | "MCP_UNKNOWN_SERVER"
  | "MCP_SECRET_MISSING"
  | "UNAUTHORIZED_SENDER";

export const IPC_ERROR_CODES: readonly IpcErrorCode[] = [
  "UNKNOWN_CHANNEL",
  "INVALID_PAYLOAD",
  "INTERNAL_ERROR",
  "REQUEST_CONFLICT",
  "MISSING_API_KEY",
  "INVALID_LLM_CONFIG",
  "LLM_NETWORK_ERROR",
  "MCP_NOT_CONFIGURED",
  "MCP_IMPORT_FAILED",
  "EDIT_FAILED",
  "MCP_INVALID_JSON",
  "MCP_UNKNOWN_SERVER",
  "MCP_SECRET_MISSING",
  "UNAUTHORIZED_SENDER",
];

export interface IpcError {
  code: IpcErrorCode;
  message: string;
}

export type IpcResult<T> = { ok: true; data: T } | { ok: false; error: IpcError };

const CHANNEL_SET: ReadonlySet<string> = new Set(IPC_CHANNELS);

export function isIpcChannel(value: unknown): value is IpcChannel {
  return typeof value === "string" && CHANNEL_SET.has(value);
}
