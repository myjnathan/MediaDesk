import { McpClientError } from "./errors.ts";
import type { McpPresetId, McpServerConfig, McpTransportKind } from "./types.ts";

export const MCP_SERVERS_FILE = "mcp-servers.json";
export const VAULT_REF_PREFIX = "${vault:";

const VAULT_REF_SUFFIX = "}";
const MAX_SERVERS = 64;
const MAX_ID_LENGTH = 128;
const TRANSPORTS: readonly McpTransportKind[] = ["stdio", "sse", "streamableHttp", "http"];
const SENSITIVE_EXACT = new Set(["authorization", "cookie"]);
const SENSITIVE_FRAGMENTS = ["TOKEN", "KEY", "SECRET", "COOKIE", "PASSWORD"];

export interface McpSecretVault {
  setSecret(keyId: string, value: string): unknown;
}

export interface McpSecretResolver {
  getSecret(keyId: string): string | null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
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

export function isValidId(id: string): boolean {
  if (id.length === 0 || id.length > MAX_ID_LENGTH) return false;
  if (id.includes("/") || id.includes("\\") || id.includes("..")) return false;
  for (let index = 0; index < id.length; index += 1) {
    const code = id.charCodeAt(index);
    if (code <= 0x20 || code === 0x7f) return false;
  }
  return true;
}

export function isSensitiveField(name: string): boolean {
  if (typeof name !== "string" || name.length === 0) return false;
  if (SENSITIVE_EXACT.has(name.toLowerCase())) return true;
  const upper = name.toUpperCase();
  return SENSITIVE_FRAGMENTS.some((fragment) => upper.includes(fragment));
}

export function vaultKeyFor(serverId: string, field: string): string {
  return `mcp:${serverId}:${field}`;
}

function placeholderFor(serverId: string, field: string): string {
  return `${VAULT_REF_PREFIX}${vaultKeyFor(serverId, field)}${VAULT_REF_SUFFIX}`;
}

function isPlaceholder(value: string): boolean {
  return value.startsWith(VAULT_REF_PREFIX) && value.endsWith(VAULT_REF_SUFFIX);
}

function vaultKeyFromPlaceholder(value: string): string {
  return value.slice(VAULT_REF_PREFIX.length, value.length - VAULT_REF_SUFFIX.length);
}

export function protectConfigSecrets(
  config: McpServerConfig,
  vault: McpSecretVault,
): { config: McpServerConfig; extracted: string[] } {
  const extracted: string[] = [];
  const next: McpServerConfig = { ...config };
  for (const scope of ["env", "headers"] as const) {
    const source = config[scope];
    if (!source) continue;
    const copy: Record<string, string> = { ...source };
    for (const [field, value] of Object.entries(source)) {
      if (typeof value !== "string" || !isSensitiveField(field) || isPlaceholder(value)) {
        continue;
      }
      vault.setSecret(vaultKeyFor(config.id, field), value);
      copy[field] = placeholderFor(config.id, field);
      extracted.push(field);
    }
    next[scope] = copy;
  }
  return { config: next, extracted };
}

export function hasUnresolvedSecrets(
  config: McpServerConfig,
  vault: McpSecretResolver,
): boolean {
  for (const scope of ["env", "headers"] as const) {
    const source = config[scope];
    if (!source) continue;
    for (const value of Object.values(source)) {
      if (typeof value !== "string" || !isPlaceholder(value)) continue;
      const secret = vault.getSecret(vaultKeyFromPlaceholder(value));
      if (typeof secret !== "string") return true;
    }
  }
  return false;
}

export function resolveConfigSecrets(
  config: McpServerConfig,
  vault: McpSecretResolver,
): McpServerConfig {
  const next: McpServerConfig = { ...config };
  for (const scope of ["env", "headers"] as const) {
    const source = config[scope];
    if (!source) continue;
    const copy: Record<string, string> = { ...source };
    for (const [field, value] of Object.entries(source)) {
      if (typeof value !== "string" || !isPlaceholder(value)) continue;
      const secret = vault.getSecret(vaultKeyFromPlaceholder(value));
      if (typeof secret !== "string") {
        throw new McpClientError(
          "missing_credential",
          `server ${config.id} is missing ${field} in the vault`,
        );
      }
      copy[field] = secret;
    }
    next[scope] = copy;
  }
  return next;
}

function envFieldValue(
  env: Record<string, string> | undefined,
  key: string,
): string | undefined {
  if (!env) return undefined;
  if (Object.prototype.hasOwnProperty.call(env, key)) return env[key];
  if (process.platform !== "win32") return undefined;
  const needle = key.toLowerCase();
  for (const [candidate, value] of Object.entries(env)) {
    if (candidate.toLowerCase() === needle) return value;
  }
  return undefined;
}

export function resolveVaultEnvToken(
  config: McpServerConfig,
  resolved: McpServerConfig,
  storedToken: string | null,
): string | null {
  if (config.vaultKeyId) return storedToken;
  const key = config.tokenEnv ?? "MCP_TOKEN";
  const original = envFieldValue(config.env, key);
  if (typeof original !== "string" || !isPlaceholder(original)) return null;
  const value = envFieldValue(resolved.env, key);
  return typeof value === "string" && value.length > 0 ? value : null;
}

function readStringRecord(
  value: unknown,
  field: string,
  id: string,
): Record<string, string> | undefined {
  if (value === undefined) return undefined;
  if (!isRecord(value)) {
    throw new McpClientError("invalid_config", `server ${id} ${field} must be an object`);
  }
  const out: Record<string, string> = {};
  for (const [key, entry] of Object.entries(value)) {
    if (typeof entry !== "string") {
      throw new McpClientError(
        "invalid_config",
        `server ${id} ${field}.${key} must be a string`,
      );
    }
    out[key] = entry;
  }
  return out;
}

function resolveTransport(entry: Record<string, unknown>, id: string): McpTransportKind {
  const raw = entry.type ?? entry.transport;
  if (raw !== undefined) {
    if (typeof raw === "string" && (TRANSPORTS as readonly string[]).includes(raw)) {
      return raw as McpTransportKind;
    }
    throw new McpClientError(
      "invalid_config",
      `server ${id} has unsupported transport ${String(raw)}`,
    );
  }
  if (typeof entry.command === "string" && entry.command.trim().length > 0) return "stdio";
  if (typeof entry.url === "string" && entry.url.trim().length > 0) return "streamableHttp";
  throw new McpClientError("invalid_config", `server ${id} must define a command or url`);
}

function parseEntry(mapId: string | undefined, entry: unknown): McpServerConfig {
  if (!isRecord(entry)) {
    throw new McpClientError("invalid_config", "MCP server entry must be an object");
  }
  const id = mapId ?? entry.id;
  if (typeof id !== "string" || !isValidId(id)) {
    throw new McpClientError("invalid_config", "MCP server id is invalid");
  }

  const transport = resolveTransport(entry, id);
  const config: McpServerConfig = {
    id,
    name: typeof entry.name === "string" && entry.name.trim().length > 0 ? entry.name : id,
    transport,
  };

  if (typeof entry.command === "string") config.command = entry.command;
  if (Array.isArray(entry.args)) {
    config.args = entry.args.filter((arg): arg is string => typeof arg === "string");
  }
  const env = readStringRecord(entry.env, "env", id);
  if (env) config.env = env;
  if (typeof entry.url === "string") config.url = entry.url;
  const headers = readStringRecord(entry.headers, "headers", id);
  if (headers) config.headers = headers;
  if (typeof entry.vaultKeyId === "string") config.vaultKeyId = entry.vaultKeyId;
  if (typeof entry.tokenEnv === "string") config.tokenEnv = entry.tokenEnv;
  if (
    entry.preset === "notion" ||
    entry.preset === "google-docs" ||
    entry.preset === "filesystem"
  ) {
    config.preset = entry.preset as McpPresetId;
  }

  if (config.transport === "stdio") {
    if (typeof config.command !== "string" || config.command.trim().length === 0) {
      throw new McpClientError("invalid_config", `stdio server ${id} requires a command`);
    }
  } else if (!isHttpUrl(config.url)) {
    throw new McpClientError(
      "invalid_config",
      `${config.transport} server ${id} requires an http(s) url`,
    );
  }

  return config;
}

export function parseMcpServersDocument(raw: string): McpServerConfig[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new McpClientError("invalid_config", "MCP configuration is not valid JSON");
  }

  let entries: Array<[string | undefined, unknown]>;
  if (Array.isArray(parsed)) {
    entries = parsed.map((item) => [undefined, item]);
  } else if (isRecord(parsed) && isRecord(parsed.mcpServers)) {
    entries = Object.entries(parsed.mcpServers);
  } else {
    throw new McpClientError(
      "invalid_config",
      "MCP configuration must be an mcpServers map or an array",
    );
  }

  if (entries.length > MAX_SERVERS) {
    throw new McpClientError(
      "invalid_config",
      `cannot import more than ${MAX_SERVERS} servers`,
    );
  }

  return entries.map(([id, entry]) => parseEntry(id, entry));
}

export function serializeMcpServers(configs: McpServerConfig[]): string {
  return JSON.stringify(configs, null, 2);
}
