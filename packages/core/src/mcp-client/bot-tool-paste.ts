import { McpClientError } from "./errors.ts";
import {
  parseMcpServersDocument,
  protectConfigSecrets,
  type McpSecretVault,
} from "./config.ts";
import type { McpServerConfig, McpTransportKind } from "./types.ts";

export type McpPasteFormat = "url" | "command" | "jsonc" | "claude-cli";

export interface McpPastedSecret {
  serverId: string;
  fields: string[];
}

export interface McpPasteResult {
  format: McpPasteFormat;
  configs: McpServerConfig[];
  extracted: McpPastedSecret[];
}

const PACKAGE_RUNNERS = new Set(["npx", "uvx", "pnpx", "bunx", "dnx"]);
const CLAUDE_TRANSPORTS = new Set<McpTransportKind>([
  "stdio",
  "sse",
  "http",
  "streamableHttp",
]);
const CLAUDE_PREFIX = /^claude\s+mcp\s+add\b/;

function invalid(message: string): never {
  throw new McpClientError("invalid_config", message);
}

function slugify(value: string): string {
  const slug = value
    .trim()
    .toLowerCase()
    .replace(/^@/, "")
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^-+/, "")
    .replace(/-+$/, "")
    .slice(0, 128);
  return slug.length > 0 ? slug : "mcp-server";
}

function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

function stripComments(input: string): string {
  let out = "";
  let index = 0;
  let inString = false;
  while (index < input.length) {
    const char = input[index]!;
    const next = input[index + 1];
    if (inString) {
      out += char;
      if (char === "\\" && next !== undefined) {
        out += next;
        index += 2;
        continue;
      }
      if (char === '"') inString = false;
      index += 1;
      continue;
    }
    if (char === '"') {
      inString = true;
      out += char;
      index += 1;
      continue;
    }
    if (char === "/" && next === "/") {
      index += 2;
      while (index < input.length && input[index] !== "\n") index += 1;
      continue;
    }
    if (char === "/" && next === "*") {
      index += 2;
      while (index < input.length && !(input[index] === "*" && input[index + 1] === "/")) {
        index += 1;
      }
      index += 2;
      continue;
    }
    out += char;
    index += 1;
  }
  return out;
}

function removeTrailingCommas(input: string): string {
  let out = "";
  let index = 0;
  let inString = false;
  while (index < input.length) {
    const char = input[index]!;
    const next = input[index + 1];
    if (inString) {
      out += char;
      if (char === "\\" && next !== undefined) {
        out += next;
        index += 2;
        continue;
      }
      if (char === '"') inString = false;
      index += 1;
      continue;
    }
    if (char === '"') {
      inString = true;
      out += char;
      index += 1;
      continue;
    }
    if (char === ",") {
      let lookahead = index + 1;
      while (lookahead < input.length && /\s/.test(input[lookahead]!)) lookahead += 1;
      if (input[lookahead] === "}" || input[lookahead] === "]") {
        index = lookahead;
        continue;
      }
    }
    out += char;
    index += 1;
  }
  return out;
}

function sanitizeJsonc(input: string): string {
  return removeTrailingCommas(stripComments(input));
}

function tokenize(input: string): string[] {
  const tokens: string[] = [];
  let current = "";
  let started = false;
  let quote: '"' | "'" | null = null;
  for (let index = 0; index < input.length; index += 1) {
    const char = input[index]!;
    if (quote) {
      if (char === quote) {
        quote = null;
        continue;
      }
      if (char === "\\" && quote === '"' && input[index + 1] !== undefined && (input[index + 1] === '"' || input[index + 1] === "\\")) {
        current += input[index + 1];
        index += 1;
        continue;
      }
      current += char;
      continue;
    }
    if (char === '"' || char === "'") {
      quote = char;
      started = true;
      continue;
    }
    if (char === "\\" && input[index + 1] !== undefined && (input[index + 1] === '"' || input[index + 1] === "'" || input[index + 1] === "\\" || /\s/.test(input[index + 1]!))) {
      current += input[index + 1];
      started = true;
      index += 1;
      continue;
    }
    if (/\s/.test(char)) {
      if (started || current.length > 0) {
        tokens.push(current);
        current = "";
        started = false;
      }
      continue;
    }
    current += char;
    started = true;
  }
  if (quote) invalid("paste contains an unterminated quote");
  if (started || current.length > 0) tokens.push(current);
  return tokens;
}

function idFromUrl(url: URL): string {
  const host = url.hostname.replace(/^(www|mcp)\./, "");
  return slugify(host);
}

function idFromCommand(tokens: string[]): string {
  let candidate = tokens[0] ?? "mcp";
  if (PACKAGE_RUNNERS.has(candidate)) {
    const pkg = tokens.slice(1).find((token) => !token.startsWith("-"));
    if (pkg) candidate = pkg;
  } else {
    const script = tokens
      .slice(1)
      .find((token) => /\.(?:mjs|cjs|js|ts)$/i.test(token));
    if (script) candidate = script;
  }
  const base = candidate.split(/[\\/]/).filter((part) => part.length > 0).pop() ?? candidate;
  return slugify(base.replace(/\.(?:mjs|cjs|js|ts)$/i, ""));
}

function parseUrlPaste(text: string): McpServerConfig[] {
  const value = text.trim();
  if (!isHttpUrl(value)) invalid("pasted MCP URL must be an http(s) address");
  const url = new URL(value);
  const id = idFromUrl(url);
  return [{ id, name: id, transport: "streamableHttp", url: url.toString() }];
}

function parseCommandPaste(text: string): McpServerConfig[] {
  const tokens = tokenize(text.trim());
  if (tokens.length === 0) invalid("paste is empty");
  const command = tokens[0]!;
  const id = idFromCommand(tokens);
  return [
    {
      id,
      name: id,
      transport: "stdio",
      command,
      args: tokens.slice(1),
    },
  ];
}

function parseJsoncPaste(text: string): McpServerConfig[] {
  const sanitized = sanitizeJsonc(text).trim();
  if (sanitized.length === 0) invalid("paste is empty");
  try {
    return parseMcpServersDocument(sanitized);
  } catch (error) {
    if (error instanceof McpClientError) invalid(error.detail);
    invalid("pasted MCP configuration is not valid JSONC");
  }
}

interface ClaudeParseState {
  transport?: McpTransportKind;
  env: Record<string, string>;
  headers: Record<string, string>;
  positional: string[];
  commandTokens: string[];
  sawSeparator: boolean;
}

function applyClaudeValue(state: ClaudeParseState, flag: string, value: string): void {
  if (flag === "-t" || flag === "--transport") {
    if (!CLAUDE_TRANSPORTS.has(value as McpTransportKind)) {
      invalid(`unsupported claude mcp transport ${value}`);
    }
    state.transport = value as McpTransportKind;
    return;
  }
  if (flag === "-e" || flag === "--env") {
    const separator = value.indexOf("=");
    if (separator <= 0) invalid("claude mcp env must be KEY=value");
    state.env[value.slice(0, separator)] = value.slice(separator + 1);
    return;
  }
  if (flag === "-H" || flag === "--header") {
    const separator = value.indexOf(":");
    if (separator <= 0) invalid("claude mcp header must be Name: value");
    state.headers[value.slice(0, separator).trim()] = value.slice(separator + 1).trim();
    return;
  }
  // -s/--scope is accepted and ignored: MediaDesk always stores configs locally.
}

function readClaudePaste(tokens: string[]): ClaudeParseState {
  const state: ClaudeParseState = {
    env: {},
    headers: {},
    positional: [],
    commandTokens: [],
    sawSeparator: false,
  };
  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index]!;
    if (token === "--") {
      state.sawSeparator = true;
      state.commandTokens = tokens.slice(index + 1);
      break;
    }
    if (token.startsWith("--") && token.includes("=")) {
      const separator = token.indexOf("=");
      applyClaudeValue(state, token.slice(0, separator), token.slice(separator + 1));
      continue;
    }
    if (token === "-s" || token === "--scope") {
      index += 1;
      continue;
    }
    if (token === "-t" || token === "--transport" || token === "-e" || token === "--env" || token === "-H" || token === "--header") {
      const value = tokens[index + 1];
      if (value === undefined) invalid(`claude mcp flag ${token} is missing a value`);
      applyClaudeValue(state, token, value);
      index += 1;
      continue;
    }
    state.positional.push(token);
  }
  return state;
}

function parseClaudePaste(text: string): McpServerConfig[] {
  const tokens = tokenize(text.trim());
  if (!CLAUDE_PREFIX.test(text.trim())) invalid("not a claude mcp add command");
  const state = readClaudePaste(tokens.slice(3));
  const name = state.positional[0];
  if (!name || name.trim().length === 0) invalid("claude mcp add requires a server name");
  const id = slugify(name);

  const config: McpServerConfig = { id, name: name.trim(), transport: "stdio" };
  if (state.transport) config.transport = state.transport;
  if (Object.keys(state.env).length > 0) config.env = { ...state.env };
  if (Object.keys(state.headers).length > 0) config.headers = { ...state.headers };

  if (state.sawSeparator) {
    if (config.transport !== "stdio") {
      invalid("claude mcp add -- is only valid for stdio servers");
    }
    const command = state.commandTokens[0];
    if (!command) invalid("claude mcp add -- requires a command");
    config.command = command;
    config.args = state.commandTokens.slice(1);
    return [config];
  }

  const target = state.positional[1];
  if (!target) invalid("claude mcp add requires a command or url");
  if (isHttpUrl(target)) {
    if (!config.transport || config.transport === "stdio") config.transport = "streamableHttp";
    config.url = target;
    return [config];
  }
  if (config.transport && config.transport !== "stdio") {
    invalid(`claude mcp ${config.transport} server requires an http(s) url`);
  }
  config.transport = "stdio";
  config.command = target;
  config.args = state.positional.slice(2);
  return [config];
}

export function detectMcpPasteFormat(text: string): McpPasteFormat {
  const trimmed = text.trim();
  if (CLAUDE_PREFIX.test(trimmed)) return "claude-cli";
  if (/^https?:\/\/\S+$/.test(trimmed)) return "url";
  const sanitized = sanitizeJsonc(trimmed).trim();
  if (sanitized.startsWith("{") || sanitized.startsWith("[")) return "jsonc";
  return "command";
}

function parseByFormat(text: string, format: McpPasteFormat): McpServerConfig[] {
  switch (format) {
    case "url":
      return parseUrlPaste(text);
    case "jsonc":
      return parseJsoncPaste(text);
    case "claude-cli":
      return parseClaudePaste(text);
    case "command":
      return parseCommandPaste(text);
  }
}

export function parseMcpPaste(
  text: string,
  vault?: McpSecretVault,
): McpPasteResult {
  if (typeof text !== "string" || text.trim().length === 0) {
    invalid("paste is empty");
  }
  const trimmed = text.trim();
  if (/^[a-z][a-z0-9+.-]*:\/\/\S+$/i.test(trimmed) && !/^https?:\/\//i.test(trimmed)) {
    invalid("pasted MCP URL must use http or https");
  }
  const format = detectMcpPasteFormat(text);
  const parsed = parseByFormat(text, format);

  if (!vault) return { format, configs: parsed, extracted: [] };

  const configs: McpServerConfig[] = [];
  const extracted: McpPastedSecret[] = [];
  for (const config of parsed) {
    const result = protectConfigSecrets(config, vault);
    configs.push(result.config);
    if (result.extracted.length > 0) {
      extracted.push({ serverId: config.id, fields: result.extracted });
    }
  }
  return { format, configs, extracted };
}
