import type { IpcErrorCode, IpcResult } from "../shared/ipc-contract.ts";

const ERROR_MESSAGES: Record<IpcErrorCode, string> = {
  UNKNOWN_CHANNEL: "Unknown channel",
  INVALID_PAYLOAD: "Invalid payload",
  INTERNAL_ERROR: "Internal error",
  REQUEST_CONFLICT: "Request conflict",
  MISSING_API_KEY: "LLM API key is not configured",
  INVALID_LLM_CONFIG: "Invalid LLM configuration",
  LLM_NETWORK_ERROR: "LLM network request failed",
  MCP_NOT_CONFIGURED: "MCP import is not configured",
  MCP_IMPORT_FAILED: "MCP import failed",
  EDIT_FAILED: "Edit failed",
  MCP_INVALID_JSON: "MCP configuration is not valid JSON",
  MCP_UNKNOWN_SERVER: "Unknown MCP server",
  MCP_SECRET_MISSING: "MCP secret is missing from the vault",
  UNAUTHORIZED_SENDER: "The IPC sender is not authorized",
};

export function ok<T>(data: T): IpcResult<T> {
  return { ok: true, data };
}

export function fail(code: IpcErrorCode, message?: string): IpcResult<never> {
  const detail = typeof message === "string" && message.trim().length > 0 ? message : ERROR_MESSAGES[code];
  return { ok: false, error: { code, message: detail } };
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function readOptionalRecord(payload: unknown): Record<string, unknown> | null {
  if (payload === undefined || payload === null) return {};
  return isRecord(payload) ? payload : null;
}

export function nonEmptyString(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? value : null;
}
