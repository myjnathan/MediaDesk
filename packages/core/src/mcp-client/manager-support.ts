import { VAULT_REF_PREFIX, hasUnresolvedSecrets, isSensitiveField, isValidId, resolveConfigSecrets, resolveVaultEnvToken } from "./config.ts";
import { McpClientError, redactSecrets } from "./errors.ts";
import { isWriteCapableTool } from "./pull-only.ts";
import type {
  McpConnectionStatus,
  McpServerConfig,
  McpServerSummary,
  McpToolDescriptor,
  McpVaultLike,
} from "./types.ts";

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function transportSecretSignature(
  effectiveToken: string | null,
  resolved: McpServerConfig,
): string {
  return JSON.stringify([effectiveToken ?? null, resolved.env ?? null, resolved.headers ?? null]);
}

export function credentialSignature(
  config: McpServerConfig,
  vault: McpVaultLike | undefined,
): string | null {
  try {
    const raw = config.vaultKeyId && vault ? vault.getSecret(config.vaultKeyId) : null;
    const storedToken = typeof raw === "string" ? raw : null;
    if (config.vaultKeyId && storedToken === null) return null;
    const resolved = resolveConfigSecrets(config, vault ?? { getSecret: () => null });
    const effectiveToken = resolveVaultEnvToken(config, resolved, storedToken);
    return transportSecretSignature(effectiveToken, resolved);
  } catch {
    return null;
  }
}

function isHttpUrl(value: unknown): boolean {
  if (typeof value !== "string" || value.trim().length === 0) return false;
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

export function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

export function validateConfig(config: McpServerConfig): void {
  if (!isRecord(config)) {
    throw new McpClientError("invalid_config", "server configuration must be an object");
  }
  if (typeof config.id !== "string" || !isValidId(config.id)) {
    throw new McpClientError("invalid_config", "server id is invalid");
  }
  if (!isNonEmptyString(config.name)) {
    throw new McpClientError(
      "invalid_config",
      `server ${config.id} must have a display name`,
    );
  }
  if (config.args !== undefined) {
    if (!Array.isArray(config.args) || config.args.some((arg) => typeof arg !== "string")) {
      throw new McpClientError("invalid_config", `server ${config.id} args must be an array of strings`);
    }
  }
  for (const field of ["env", "headers"] as const) {
    const record = config[field];
    if (record === undefined) continue;
    if (!isRecord(record) || Object.values(record).some((value) => typeof value !== "string")) {
      throw new McpClientError("invalid_config", `server ${config.id} ${field} must be a string map`);
    }
  }
  if (config.transport === "stdio") {
    if (!isNonEmptyString(config.command)) {
      throw new McpClientError(
        "invalid_config",
        `stdio server ${config.id} requires a command`,
      );
    }
    return;
  }
  if (
    config.transport === "http" ||
    config.transport === "sse" ||
    config.transport === "streamableHttp"
  ) {
    if (!isHttpUrl(config.url)) {
      throw new McpClientError(
        "invalid_config",
        `${config.transport} server ${config.id} requires an http(s) url`,
      );
    }
    return;
  }
  throw new McpClientError(
    "invalid_config",
    `server ${config.id} has an unsupported transport`,
  );
}

export function toolErrorText(result: Record<string, unknown>): string {
  if (!Array.isArray(result.content)) return "";
  return result.content
    .map((block) => (isRecord(block) && typeof block.text === "string" ? block.text : ""))
    .filter((text) => text.trim().length > 0)
    .join("; ");
}

export function parseTools(result: unknown, serverId: string): McpToolDescriptor[] {
  if (!isRecord(result) || !Array.isArray(result.tools)) {
    throw new McpClientError(
      "invalid_response",
      `server ${serverId} returned an invalid tool list`,
    );
  }
  const tools: McpToolDescriptor[] = [];
  for (const entry of result.tools) {
    if (!isRecord(entry) || !isNonEmptyString(entry.name)) continue;
    const tool: McpToolDescriptor = { name: entry.name };
    if (typeof entry.description === "string") tool.description = entry.description;
    if (entry.inputSchema !== undefined) tool.inputSchema = entry.inputSchema;
    tool.enabled = !isWriteCapableTool(tool);
    tools.push(tool);
  }
  return tools;
}

export function connectionStatus(error: unknown): McpConnectionStatus {
  if (error instanceof McpClientError) {
    if (error.status === 401 || error.status === 403) return "auth_failed";
    switch (error.code) {
      case "timeout":
        return "timeout";
      case "spawn_failed":
      case "stdin_closed":
        return "spawn_failed";
      case "rpc_error":
        return "rpc_error";
      case "invalid_response":
        return "invalid_response";
      case "missing_credential":
        return "auth_failed";
      default:
        return "network_error";
    }
  }
  return "network_error";
}

export function collectSecrets(
  config: McpServerConfig,
  token: string | null,
  source?: McpServerConfig,
): string[] {
  const secrets: string[] = [];
  if (typeof token === "string" && token.length > 0) secrets.push(token);
  for (const scope of ["env", "headers"] as const) {
    const record = config[scope];
    if (!record) continue;
    const original = source?.[scope];
    for (const [field, value] of Object.entries(record)) {
      if (typeof value !== "string") continue;
      const fromVault = typeof original?.[field] === "string" &&
        original[field].startsWith(VAULT_REF_PREFIX) && original[field].endsWith("}");
      if (!fromVault && !isSensitiveField(field)) continue;
      secrets.push(value);
      const bearer = value.match(/^Bearer\s+(.+)$/i);
      if (bearer) secrets.push(bearer[1]);
    }
  }
  return secrets;
}

function credentialPreview(
  vault: McpVaultLike | undefined,
  config: McpServerConfig,
): string | undefined {
  const previews = vault?.listPreviews?.();
  if (!previews) return undefined;
  const owned = config.vaultKeyId
    ? previews.find((preview) => preview.keyId === config.vaultKeyId)
    : previews.find((preview) => preview.keyId.startsWith(`mcp:${config.id}:`));
  return owned?.prefix;
}

export function buildSummary(
  config: McpServerConfig,
  vault: McpVaultLike | undefined,
  token: string | null,
): McpServerSummary {
  const tokenResolved = !config.vaultKeyId || token !== null;
  const placeholdersResolved = !hasUnresolvedSecrets(
    config,
    vault ?? { getSecret: () => null },
  );
  const summary: McpServerSummary = {
    id: config.id,
    name: config.name,
    transport: config.transport,
    configured: tokenResolved && placeholdersResolved,
  };
  if (config.preset) summary.preset = config.preset;
  const preview = credentialPreview(vault, config);
  if (preview) summary.credentialPreview = preview;
  return summary;
}

export function wrapError(
  serverId: string,
  error: unknown,
  secrets: string[],
): McpClientError {
  if (error instanceof McpClientError) {
    return new McpClientError(error.code, redactSecrets(error.detail, secrets));
  }
  const detail = error instanceof Error ? error.message : String(error);
  return new McpClientError(
    "transport_error",
    redactSecrets(`server ${serverId} failed: ${detail}`, secrets),
  );
}
