import { readFileSync } from "node:fs";

export type DeepSeekLocalConfig = {
  apiKey: string;
  baseUrl: string;
  model: string;
};

const DEFAULT_BASE_URL = "https://api.deepseek.com/v1";

function parseValue(raw: string): string {
  const value = raw.trim();
  if (value.length >= 2 && (value[0] === '"' || value[0] === "'")) {
    const end = value.indexOf(value[0], 1);
    if (end > 0) return value.slice(1, end).trim();
  }
  return value.replace(/\s+#.*$/, "").trim().replace(/^(["'])(.*)\1$/, "$2");
}

export function loadDeepSeekLocalConfig(filePath: string): DeepSeekLocalConfig | null {
  let raw: string;
  try {
    raw = readFileSync(filePath, "utf8");
  } catch {
    return null;
  }
  const fields: Record<string, string> = {};
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const colon = trimmed.indexOf(":");
    if (colon <= 0) continue;
    const key = trimmed.slice(0, colon).trim();
    const value = parseValue(trimmed.slice(colon + 1));
    if (value) fields[key] = value;
  }
  const apiKey = fields.api_key ?? fields.apiKey ?? "";
  const model = fields.model ?? "";
  if (!apiKey || !model) return null;
  return { apiKey, baseUrl: fields.base_url ?? fields.baseUrl ?? DEFAULT_BASE_URL, model };
}

export function maskApiKey(apiKey: string): string {
  const value = apiKey.trim();
  if (!value) return "";
  if (value.length <= 7) return "****";
  return value.slice(0, 4) + "****";
}
