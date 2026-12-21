import { readFileSync } from "node:fs";

export type DeepSeekLocalConfig = {
  apiKey: string;
  baseUrl: string;
  model: string;
};

const DEFAULT_BASE_URL = "https://api.deepseek.com/v1";
const RECOGNIZED_KEYS = new Set(["api_key", "apiKey", "base_url", "baseUrl", "model"]);
const MULTI_WORD_KEYS = new Set(["model", "base_url", "baseUrl"]);
const HTTP_AUTHORITY = /^https?:\/\/[^/\s@#?]+/i;
const KEY_PREFIX = /^(?:api_key|apiKey|base_url|baseUrl|model)(?:\s|$)/;

type ParsedScalar = { value: string; quoted: boolean };

function parseQuoted(value: string, quote: string): string | null {
  let out = "";
  for (let index = 1; index < value.length; index += 1) {
    const char = value[index]!;
    if (quote === '"' && char === "\\") {
      const next = value[index + 1];
      if (next === undefined) return null;
      index += 1;
      out += next === "n" ? "\n" : next === "r" ? "\r" : next === "t" ? "\t" : next;
      continue;
    }
    if (quote === "'" && char === "'" && value[index + 1] === "'") {
      out += "'";
      index += 1;
      continue;
    }
    if (char === quote) {
      const rest = value.slice(index + 1).trim();
      return rest.length === 0 || rest.startsWith("#") ? out.trim() : null;
    }
    out += char;
  }
  return null;
}

function parseValue(raw: string): ParsedScalar | null {
  const value = raw.trim();
  if (value.length === 0) return { value: "", quoted: false };
  if (value[0] === '"' || value[0] === "'") {
    const parsed = parseQuoted(value, value[0]);
    return parsed === null ? null : { value: parsed, quoted: true };
  }
  return { value: value.replace(/\s+#.*$/, "").trim(), quoted: false };
}

function isHttpBaseUrl(value: string): boolean {
  if (!HTTP_AUTHORITY.test(value) || /\s/.test(value)) return false;
  try {
    const url = new URL(value);
    return (url.protocol === "http:" || url.protocol === "https:") &&
      url.hostname.length > 0 && !url.username && !url.password;
  } catch {
    return false;
  }
}

export function loadDeepSeekLocalConfig(filePath: string): DeepSeekLocalConfig | null {
  let raw: string;
  try {
    raw = readFileSync(filePath, "utf8");
  } catch {
    return null;
  }
  const fields: Record<string, string> = {};
  let malformed = false;
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const colon = trimmed.indexOf(":");
    if (colon <= 0) {
      if (KEY_PREFIX.test(trimmed)) malformed = true;
      continue;
    }
    const key = trimmed.slice(0, colon).trim();
    const value = parseValue(trimmed.slice(colon + 1));
    if (value === null) {
      if (RECOGNIZED_KEYS.has(key)) malformed = true;
      continue;
    }
    if (RECOGNIZED_KEYS.has(key) && value.value.length === 0) malformed = true;
    if (!value.quoted && /\s/.test(value.value) && MULTI_WORD_KEYS.has(key)) malformed = true;
    if (value.value) fields[key] = value.value;
  }
  if (malformed) return null;
  const apiKey = fields.api_key ?? fields.apiKey ?? "";
  const model = fields.model ?? "";
  if (!apiKey || !model) return null;
  const configuredBaseUrl = fields.base_url ?? fields.baseUrl;
  if (configuredBaseUrl !== undefined && !isHttpBaseUrl(configuredBaseUrl)) return null;
  return { apiKey, baseUrl: configuredBaseUrl ?? DEFAULT_BASE_URL, model };
}

export function maskApiKey(apiKey: string): string {
  const value = apiKey.trim();
  if (!value) return "";
  if (value.length <= 7) return "****";
  return value.slice(0, 4) + "****";
}
