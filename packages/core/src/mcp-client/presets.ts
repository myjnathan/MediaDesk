import { McpClientError } from "./errors.ts";
import type { McpDraft, McpPresetId } from "./types.ts";

export interface McpPresetContext {
  serverId: string;
  documentId: string;
  fetchedAt: string;
  fallbackTitle?: string;
}

export interface McpPreset {
  id: McpPresetId;
  displayName: string;
  fetchTool: string;
  buildFetchArguments(input: { documentId: string; title?: string }): Record<string, unknown>;
  parseDraft(result: unknown, context: McpPresetContext): McpDraft;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function richText(value: unknown): string {
  if (typeof value === "string") return value;
  if (Array.isArray(value)) return value.map((item) => richText(item)).join("");
  if (!isRecord(value)) return "";
  if (typeof value.plain_text === "string") return value.plain_text;
  if (typeof value.content === "string") return value.content;
  if (typeof value.text === "string") return value.text;
  if (isRecord(value.text)) return richText(value.text);
  if (Array.isArray(value.title)) return richText(value.title);
  return "";
}

function unwrapToolResult(result: unknown): unknown {
  if (isRecord(result) && isRecord(result.structuredContent)) {
    return result.structuredContent;
  }
  if (isRecord(result) && Array.isArray(result.content)) {
    for (const block of result.content) {
      if (isRecord(block) && typeof block.text === "string") {
        try {
          const parsed: unknown = JSON.parse(block.text);
          if (isRecord(parsed) || Array.isArray(parsed)) return parsed;
        } catch {
          return { markdown: block.text };
        }
        return { markdown: block.text };
      }
    }
  }
  return result;
}

function blockToMarkdown(block: unknown): string {
  if (!isRecord(block)) return "";
  const type = typeof block.type === "string" ? block.type : "";
  const payload = isRecord(block[type]) ? (block[type] as Record<string, unknown>) : block;
  const text = richText(payload.rich_text);
  if (text.trim().length === 0) {
    return type === "divider" ? "---" : "";
  }
  switch (type) {
    case "heading_1":
      return `# ${text}`;
    case "heading_2":
      return `## ${text}`;
    case "heading_3":
      return `### ${text}`;
    case "bulleted_list_item":
      return `- ${text}`;
    case "numbered_list_item":
      return `1. ${text}`;
    case "quote":
      return `> ${text}`;
    case "code": {
      const language = typeof payload.language === "string" ? payload.language : "";
      return `\`\`\`${language}\n${text}\n\`\`\``;
    }
    default:
      return text;
  }
}

function blocksToMarkdown(blocks: unknown): string {
  if (!Array.isArray(blocks)) return "";
  return blocks
    .map((block) => blockToMarkdown(block))
    .filter((part) => part.trim().length > 0)
    .join("\n\n");
}

function notionMarkdown(root: Record<string, unknown>): string {
  if (typeof root.markdown === "string") return root.markdown;
  if (typeof root.text === "string") return root.text;
  if (typeof root.content === "string") return root.content;
  const blocks = root.blocks ?? root.children;
  return blocksToMarkdown(blocks);
}

function googleBodyToMarkdown(body: unknown): string {
  if (typeof body === "string") return body;
  if (!isRecord(body) || !Array.isArray(body.content)) return "";
  const paragraphs: string[] = [];
  for (const element of body.content) {
    if (!isRecord(element) || !isRecord(element.paragraph)) continue;
    const runs = Array.isArray(element.paragraph.elements) ? element.paragraph.elements : [];
    const text = runs
      .map((run) => (isRecord(run) && isRecord(run.textRun) ? richText(run.textRun.content) : ""))
      .join("");
    const trimmed = text.replace(/\n+$/, "").trim();
    if (trimmed.length > 0) paragraphs.push(trimmed);
  }
  return paragraphs.join("\n\n");
}

function googleMarkdown(root: Record<string, unknown>): string {
  if (typeof root.markdown === "string") return root.markdown;
  if (typeof root.text === "string") return root.text;
  return googleBodyToMarkdown(root.body);
}

function toolText(result: unknown): string {
  if (isRecord(result) && Array.isArray(result.content)) {
    for (const block of result.content) {
      if (isRecord(block) && typeof block.text === "string") return block.text;
    }
  }
  if (isRecord(result) && typeof result.markdown === "string") return result.markdown;
  if (typeof result === "string") return result;
  return "";
}

function draftId(context: McpPresetContext): string {
  return `${context.serverId}:${context.documentId}`;
}

function titleOf(
  root: Record<string, unknown>,
  context: McpPresetContext,
): string {
  const candidate =
    richText(root.title) || richText(root.name) || context.fallbackTitle || "";
  return candidate.trim().length > 0 ? candidate : "Untitled";
}

function urlOf(root: Record<string, unknown>): string | undefined {
  if (typeof root.url === "string" && root.url.length > 0) return root.url;
  if (typeof root.public_url === "string" && root.public_url.length > 0) return root.public_url;
  return undefined;
}

export const MCP_PRESETS: Record<McpPresetId, McpPreset> = {
  notion: {
    id: "notion",
    displayName: "Notion",
    fetchTool: "notion_fetch_page",
    buildFetchArguments: ({ documentId }) => ({ page_id: documentId, include_markdown: true }),
    parseDraft(result, context) {
      const root = unwrapToolResult(result);
      if (typeof root === "string") {
        return {
          id: draftId(context),
          serverId: context.serverId,
          source: "notion",
          sourceDocumentId: context.documentId,
          title: context.fallbackTitle ?? "Untitled",
          markdown: root,
          fetchedAt: context.fetchedAt,
        };
      }
      if (!isRecord(root)) {
        throw new McpClientError("invalid_payload", "Notion tool returned an invalid payload");
      }
      const markdown = notionMarkdown(root);
      if (markdown.trim().length === 0) {
        throw new McpClientError("invalid_payload", "Notion page did not contain markdown content");
      }
      return {
        id: draftId(context),
        serverId: context.serverId,
        source: "notion",
        sourceDocumentId: context.documentId,
        title: titleOf(root, context),
        markdown,
        url: urlOf(root),
        fetchedAt: context.fetchedAt,
      };
    },
  },
  filesystem: {
    id: "filesystem",
    displayName: "Filesystem",
    fetchTool: "read_text_file",
    buildFetchArguments: ({ documentId }) => ({ path: documentId }),
    parseDraft(result, context) {
      const markdown = toolText(result);
      if (markdown.trim().length === 0) {
        throw new McpClientError(
          "invalid_payload",
          "Filesystem tool returned no text content",
        );
      }
      const fallback = context.documentId.split(/[\\/]/).filter(Boolean).pop() ?? "";
      const fileTitle = context.fallbackTitle?.trim() || fallback.replace(/\.[^.]+$/, "");
      return {
        id: draftId(context),
        serverId: context.serverId,
        source: "filesystem",
        sourceDocumentId: context.documentId,
        title: fileTitle.trim().length > 0 ? fileTitle : "Untitled",
        markdown,
        fetchedAt: context.fetchedAt,
      };
    },
  },
  "google-docs": {
    id: "google-docs",
    displayName: "Google Docs",
    fetchTool: "google_docs_get_document",
    buildFetchArguments: ({ documentId }) => ({ document_id: documentId }),
    parseDraft(result, context) {
      const root = unwrapToolResult(result);
      if (typeof root === "string") {
        return {
          id: draftId(context),
          serverId: context.serverId,
          source: "google-docs",
          sourceDocumentId: context.documentId,
          title: context.fallbackTitle ?? "Untitled",
          markdown: root,
          fetchedAt: context.fetchedAt,
        };
      }
      if (!isRecord(root)) {
        throw new McpClientError("invalid_payload", "Google Docs tool returned an invalid payload");
      }
      const markdown = googleMarkdown(root);
      if (markdown.trim().length === 0) {
        throw new McpClientError(
          "invalid_payload",
          "Google Docs document did not contain markdown content",
        );
      }
      return {
        id: draftId(context),
        serverId: context.serverId,
        source: "google-docs",
        sourceDocumentId: context.documentId,
        title: titleOf(root, context),
        markdown,
        url: urlOf(root),
        fetchedAt: context.fetchedAt,
      };
    },
  },
};

export function resolvePreset(
  presetId: McpPresetId | undefined,
  serverId: string,
  serverName = "",
): McpPreset | null {
  if (presetId === "notion" || presetId === "google-docs" || presetId === "filesystem") {
    return MCP_PRESETS[presetId];
  }
  const haystack = `${serverId} ${serverName}`.toLowerCase();
  if (haystack.includes("google-docs") || haystack.includes("googledocs") || haystack.includes("gdocs")) {
    return MCP_PRESETS["google-docs"];
  }
  if (haystack.includes("filesystem") || haystack.includes("file-system")) {
    return MCP_PRESETS.filesystem;
  }
  if (haystack.includes("notion")) return MCP_PRESETS.notion;
  return null;
}
