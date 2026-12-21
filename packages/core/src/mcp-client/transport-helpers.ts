import { isSensitiveField } from "./config.ts";
import { McpClientError, redactSecrets } from "./errors.ts";

const COMMON_STARTUP_ENV_KEYS: readonly string[] = [
  "PATH",
  "HOME",
  "USER",
  "LOGNAME",
  "LANG",
  "LC_ALL",
  "LC_CTYPE",
  "TERM",
  "TMPDIR",
  "TMP",
  "TEMP",
  "SHELL",
];

const WIN32_STARTUP_ENV_KEYS: readonly string[] = [
  "SystemRoot",
  "ComSpec",
  "PATHEXT",
  "WINDIR",
  "APPDATA",
  "LOCALAPPDATA",
  "USERPROFILE",
  "ProgramFiles",
  "ProgramFiles(x86)",
];

export interface ChildEnvInput {
  platform?: NodeJS.Platform;
  parentEnv?: Record<string, string | undefined>;
  configEnv?: Record<string, string | undefined>;
  tokenEnv?: string;
  token?: string | null;
}

function findEnvKey(
  env: Record<string, string | undefined>,
  key: string,
  caseInsensitive: boolean,
): string | undefined {
  if (!caseInsensitive) {
    return Object.prototype.hasOwnProperty.call(env, key) ? key : undefined;
  }
  const needle = key.toLowerCase();
  for (const candidate of Object.keys(env)) {
    if (candidate.toLowerCase() === needle) return candidate;
  }
  return undefined;
}

function setEnvEntry(
  env: Record<string, string>,
  key: string,
  value: string,
  caseInsensitive: boolean,
): void {
  const existing = findEnvKey(env, key, caseInsensitive);
  if (existing !== undefined && existing !== key) delete env[existing];
  env[key] = value;
}

function deleteEnvEntry(
  env: Record<string, string>,
  key: string,
  caseInsensitive: boolean,
): void {
  const existing = findEnvKey(env, key, caseInsensitive);
  if (existing !== undefined) delete env[existing];
}

export function buildChildEnv(input: ChildEnvInput = {}): Record<string, string> {
  const platform = input.platform ?? process.platform;
  const caseInsensitive = platform === "win32";
  const source = input.parentEnv ?? process.env;
  const keys = caseInsensitive
    ? [...COMMON_STARTUP_ENV_KEYS, ...WIN32_STARTUP_ENV_KEYS]
    : COMMON_STARTUP_ENV_KEYS;
  const env: Record<string, string> = {};
  for (const key of keys) {
    const found = findEnvKey(source, key, caseInsensitive);
    if (found === undefined) continue;
    const value = source[found];
    if (typeof value === "string") setEnvEntry(env, found, value, caseInsensitive);
  }
  if (input.configEnv) {
    for (const [key, value] of Object.entries(input.configEnv)) {
      if (typeof value === "string") {
        setEnvEntry(env, key, value, caseInsensitive);
      } else {
        deleteEnvEntry(env, key, caseInsensitive);
      }
    }
  }
  const tokenKey = input.tokenEnv ?? "MCP_TOKEN";
  const token = input.token;
  if (typeof token === "string" && token.length > 0) {
    setEnvEntry(env, tokenKey, token, caseInsensitive);
  } else {
    const existingKey = findEnvKey(env, tokenKey, caseInsensitive);
    const configValue = existingKey === undefined ? undefined : env[existingKey];
    const parentHadToken = findEnvKey(source, tokenKey, caseInsensitive) !== undefined;
    // Preserve an explicitly configured env credential (vault-resolved placeholder)
    // when no token was ever injected and the parent is not supplying a stale key.
    const keepAuthorizedConfigCredential =
      token === null &&
      input.tokenEnv === undefined &&
      !parentHadToken &&
      typeof configValue === "string" &&
      configValue.length > 0;
    if (!keepAuthorizedConfigCredential) {
      deleteEnvEntry(env, tokenKey, caseInsensitive);
    }
  }
  return env;
}

export function redactionSecretsFor(
  token: string | null | undefined,
  configEnv: Record<string, string> | undefined,
): string[] {
  const secrets: string[] = [];
  if (typeof token === "string" && token.length > 0) secrets.push(token);
  if (configEnv) {
    for (const [key, value] of Object.entries(configEnv)) {
      if (typeof value !== "string" || !isSensitiveField(key)) continue;
      secrets.push(value);
      const bearer = value.match(/^Bearer\s+(.+)$/i);
      if (bearer && bearer[1]) secrets.push(bearer[1]);
    }
  }
  return secrets;
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function isAbortError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    (error as { name?: string }).name === "AbortError"
  );
}

export function rpcResult(
  payload: unknown,
  method: string,
  serverId: string,
  token: string | null,
): unknown {
  if (!isRecord(payload)) {
    throw new McpClientError("invalid_response", `server ${serverId} returned an invalid response`);
  }
  if (isRecord(payload.error)) {
    const raw =
      typeof payload.error.message === "string"
        ? payload.error.message
        : `code ${String(payload.error.code)}`;
    throw new McpClientError(
      "rpc_error",
      redactSecrets(`server ${serverId} ${method} failed: ${raw}`, [token]),
    );
  }
  return payload.result;
}

export function sseLine(block: string, prefix: string): string | undefined {
  for (const raw of block.split("\n")) {
    const line = raw.endsWith("\r") ? raw.slice(0, -1) : raw;
    if (line.startsWith(prefix)) return line.slice(prefix.length).replace(/^ /, "");
  }
  return undefined;
}

export function sseData(block: string): string {
  const lines: string[] = [];
  for (const raw of block.split("\n")) {
    const line = raw.endsWith("\r") ? raw.slice(0, -1) : raw;
    if (line.startsWith("data:")) lines.push(line.slice(5).replace(/^ /, ""));
  }
  return lines.join("\n");
}

export function isEventStream(response: Response): boolean {
  return (response.headers.get("content-type") ?? "").includes("text/event-stream");
}
