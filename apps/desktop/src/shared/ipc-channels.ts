const IPC_CHANNELS = [
  "studio:works",
  "web:side",
  "creator:tools",
  "creator:accounts",
  "creator:library",
  "account:session",
  "schedule:local",
  "mcp:list-servers",
  "mcp:save-server",
  "mcp:remove-server",
  "mcp:test-connection",
  "llm:get-config",
  "llm:set-config",
  "llm:providers-list",
  "llm:provider-save",
  "llm:provider-activate",
  "llm:provider-delete",
  "llm:fetch-models",
  "llm:test-connection",
  "dsh:chat",
  "dsh:adopt-candidate",
  "dsh:workbench"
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
  | "EDIT_FAILED"
  | "CONFIRM_RETRY_REQUIRED"
  | "MCP_UNKNOWN_SERVER"
  | "UNAUTHORIZED_SENDER"
  | "DSH_UNAVAILABLE";

export const IPC_ERROR_CODES: readonly IpcErrorCode[] = [
  "UNKNOWN_CHANNEL",
  "INVALID_PAYLOAD",
  "INTERNAL_ERROR",
  "REQUEST_CONFLICT",
  "MISSING_API_KEY",
  "INVALID_LLM_CONFIG",
  "LLM_NETWORK_ERROR",
  "MCP_NOT_CONFIGURED",
  "EDIT_FAILED",
  "CONFIRM_RETRY_REQUIRED",
  "MCP_UNKNOWN_SERVER",
  "UNAUTHORIZED_SENDER",
  "DSH_UNAVAILABLE",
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
