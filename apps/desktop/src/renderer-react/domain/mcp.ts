import type { McpServerConfig, McpServerPresetView } from "../../shared/ipc-contract.ts";

export function buildPresetConfig(
  preset: McpServerPresetView,
  values: Record<string, string>,
): McpServerConfig {
  const config: McpServerConfig = {
    id: preset.id,
    name: preset.label || preset.id,
    transport: preset.transport,
  };
  if (preset.id === "notion-remote") {
    config.url = values.url ?? "";
    config.headers = { Authorization: values.Authorization ?? "" };
  } else if (preset.id === "notion-stdio") {
    config.command = "npx";
    config.args = ["-y", "@notionhq/notion-mcp-server"];
    config.env = { NOTION_API_KEY: values.NOTION_API_KEY ?? "" };
  } else if (preset.id === "google-docs") {
    config.command = "npx";
    config.args = ["-y", "@modelcontextprotocol/server-gdrive"];
    config.env = { GOOGLE_OAUTH_TOKEN: values.GOOGLE_OAUTH_TOKEN ?? "" };
  } else if (preset.id === "filesystem") {
    config.command = "npx";
    config.args = ["-y", "@modelcontextprotocol/server-filesystem", values.path ?? ""];
  } else if (preset.id === "videohot") {
    config.command = (values.binaryPath ?? "").trim() || "VideoHot.exe";
    config.args = ["--mcp"];
  }
  return config;
}

export function missingPresetField(
  preset: McpServerPresetView,
  values: Record<string, string>,
): string | null {
  for (const field of preset.fields) {
    if (field.required && (values[field.key] ?? "").length === 0) return field.label || field.key;
  }
  return null;
}

export function mcpServerSummaryLabel(server: { name: string; transport: string; configured: boolean }): string {
  return `${server.name} · ${server.transport} · ${server.configured ? "已配置" : "未配置"}`;
}
