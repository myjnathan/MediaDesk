import type {
  RemoteBriefing,
  RemoteDraft,
} from "../../core/src/contracts/remote-api.ts";
import type { McpDraftRequest } from "../../core/src/mcp-client/types.ts";

export const DSH_TOOL_NAMES = [
  "mediadesk_sync",
  "mediadesk_import_mcp",
  "mediadesk_briefing",
  "mediadesk_push_draft",
] as const;

export type DshToolName = (typeof DSH_TOOL_NAMES)[number];

export interface DshRuntimePort {
  syncPlatforms(platforms?: string[]): Promise<Array<{ platform: string }>>;
  importMcpDraft(input: McpDraftRequest): Promise<RemoteDraft>;
  generateBriefing(): Promise<RemoteBriefing>;
  pushDraft(draftId: string): Promise<RemoteDraft>;
}

export interface DshToolResult {
  content: Array<{ type: "text"; text: string }>;
  isError?: boolean;
}

export type DshToolHandler = (
  input: Record<string, unknown>,
) => Promise<DshToolResult>;

export interface DshToolManifest {
  name: DshToolName;
  description: string;
  inputSchema: {
    type: "object";
    properties: Record<string, unknown>;
    required?: string[];
  };
}

export interface DshManifest {
  id: string;
  name: string;
  version: string;
  description: string;
  tools: DshToolManifest[];
}

export const manifest: DshManifest = {
  id: "mediadesk",
  name: "MediaDesk",
  version: "0.1.101",
  description: "Drive MediaDesk briefings, MCP imports, drafts, and platform sync.",
  tools: [
    {
      name: "mediadesk_sync",
      description: "Sync social platform metrics.",
      inputSchema: {
        type: "object",
        properties: {
          platforms: { type: "array", items: { type: "string" } },
        },
      },
    },
    {
      name: "mediadesk_import_mcp",
      description: "Pull a Notion or Google Docs document into the local draft box.",
      inputSchema: {
        type: "object",
        properties: {
          serverId: { type: "string" },
          documentId: { type: "string" },
        },
        required: ["serverId", "documentId"],
      },
    },
    {
      name: "mediadesk_briefing",
      description: "Generate the daily briefing.",
      inputSchema: {
        type: "object",
        properties: {},
      },
    },
    {
      name: "mediadesk_push_draft",
      description: "Mark a local draft as pushed.",
      inputSchema: {
        type: "object",
        properties: {
          draftId: { type: "string" },
        },
        required: ["draftId"],
      },
    },
  ],
};

function ok(value: unknown): DshToolResult {
  return { content: [{ type: "text", text: JSON.stringify(value) }] };
}

function fail(message: string): DshToolResult {
  return { isError: true, content: [{ type: "text", text: message }] };
}

function nonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function isPlatform(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9_-]+$/.test(value);
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export interface DshPlugin {
  manifest: DshManifest;
  handlers: Record<DshToolName, DshToolHandler>;
}

export function createDshPlugin(runtime: DshRuntimePort): DshPlugin {
  const handlers: Record<DshToolName, DshToolHandler> = {
    async mediadesk_sync(input) {
      const requested = input.platforms;
      if (
        requested !== undefined &&
        (!Array.isArray(requested) || !requested.every(isPlatform))
      ) {
        return fail("platforms must be an array of platform identifiers");
      }
      try {
        const items = await runtime.syncPlatforms(requested as string[] | undefined);
        return ok({ synced: items.length, items });
      } catch (error) {
        return fail(errorMessage(error));
      }
    },
    async mediadesk_import_mcp(input) {
      const serverId = input.serverId;
      const documentId = input.documentId;
      if (!nonEmptyString(serverId) || !nonEmptyString(documentId)) {
        return fail("serverId and documentId are required");
      }
      try {
        return ok(await runtime.importMcpDraft({ serverId, documentId }));
      } catch (error) {
        return fail(errorMessage(error));
      }
    },
    async mediadesk_briefing() {
      try {
        return ok(await runtime.generateBriefing());
      } catch (error) {
        return fail(errorMessage(error));
      }
    },
    async mediadesk_push_draft(input) {
      const draftId = input.draftId;
      if (!nonEmptyString(draftId)) {
        return fail("draftId is required");
      }
      try {
        return ok(await runtime.pushDraft(draftId));
      } catch (error) {
        return fail(errorMessage(error));
      }
    },
  };

  return { manifest, handlers };
}
