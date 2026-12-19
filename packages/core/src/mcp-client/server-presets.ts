import type { McpTransportKind } from "./types.ts";

export interface McpServerPresetField {
  key: string;
  label: string;
  kind: "text" | "secret" | "path";
  required: boolean;
  placeholder?: string;
}

export interface McpServerPresetView {
  id: string;
  label: string;
  transport: McpTransportKind;
  fields: McpServerPresetField[];
}

export const MCP_SERVER_PRESETS: readonly McpServerPresetView[] = [
  {
    id: "notion-remote",
    label: "Notion（Remote HTTP）",
    transport: "streamableHttp",
    fields: [
      {
        key: "url",
        label: "MCP 地址",
        kind: "text",
        required: true,
        placeholder: "https://mcp.notion.com/mcp",
      },
      {
        key: "Authorization",
        label: "Authorization",
        kind: "secret",
        required: true,
        placeholder: "Bearer ntn_...",
      },
    ],
  },
  {
    id: "notion-stdio",
    label: "Notion（官方 stdio）",
    transport: "stdio",
    fields: [
      {
        key: "NOTION_API_KEY",
        label: "Notion API Key",
        kind: "secret",
        required: true,
        placeholder: "ntn_...",
      },
    ],
  },
  {
    id: "google-docs",
    label: "Google Docs",
    transport: "stdio",
    fields: [
      {
        key: "GOOGLE_OAUTH_TOKEN",
        label: "Google OAuth Token",
        kind: "secret",
        required: true,
        placeholder: "ya29....",
      },
    ],
  },
  {
    id: "filesystem",
    label: "Filesystem",
    transport: "stdio",
    fields: [
      {
        key: "path",
        label: "目录路径",
        kind: "path",
        required: true,
        placeholder: "/Users/you/Documents",
      },
    ],
  },
  {
    id: "videohot",
    label: "VideoHot（本地对标雷达 · 只读）",
    transport: "stdio",
    fields: [
      {
        key: "binaryPath",
        label: "VideoHot 可执行文件路径",
        kind: "path",
        required: true,
        placeholder: "C:\\Program Files\\VideoHot\\VideoHot.exe",
      },
    ],
  },
];

export function listServerPresets(): McpServerPresetView[] {
  return MCP_SERVER_PRESETS.map((preset) => ({
    ...preset,
    fields: preset.fields.map((field) => ({ ...field })),
  }));
}
