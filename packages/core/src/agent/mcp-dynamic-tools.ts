// Pull-Only bridge from discovered external MCP tools into Pi Agent tools.
// Every dynamic tool is filtered twice: once at discovery and again inside
// execute(), so a write-capable remote tool can never be invoked even if the
// cache changed between registration and the model call. No Electron imports.

import { Type } from "@mariozechner/pi-ai";
import type { AgentTool } from "@mariozechner/pi-agent-core";
import { isWriteCapableTool } from "../mcp-client/pull-only.ts";
import type { McpToolDescriptor } from "../mcp-client/types.ts";

export interface DynamicMcpToolSource {
  listServers(): Array<{ id: string; name: string }>;
  listCachedTools(
    serverId?: string,
  ): Array<{ serverId: string; tool: McpToolDescriptor }>;
  listTools?(serverId: string): Promise<McpToolDescriptor[]>;
  callTool(
    serverId: string,
    name: string,
    args?: Record<string, unknown>,
  ): Promise<unknown>;
}

export interface DynamicMcpToolOptions {
  maxTools?: number;
  maxOutputChars?: number;
}

export interface DynamicMcpToolDetails {
  serverId: string;
  toolName: string;
  raw: unknown;
}

const DEFAULT_MAX_TOOLS = 24;
const DEFAULT_MAX_OUTPUT_CHARS = 12_000;
const MAX_TOOL_NAME_LENGTH = 64;

const dynamicParameters = Type.Object({}, { additionalProperties: true });

function normalizeSegment(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

export function formatDynamicMcpToolName(
  serverId: string,
  toolName: string,
): string {
  return `mcp_${normalizeSegment(serverId)}_${normalizeSegment(toolName)}`.slice(
    0,
    MAX_TOOL_NAME_LENGTH,
  );
}

export function filterReadOnlyMcpTools(
  entries: ReadonlyArray<{ serverId: string; tool: McpToolDescriptor }>,
): Array<{ serverId: string; tool: McpToolDescriptor }> {
  return entries.filter((entry) => !isWriteCapableTool(entry.tool));
}

function formatResult(raw: unknown, maxOutputChars: number): string {
  const text = JSON.stringify(raw) ?? "null";
  return text.length > maxOutputChars ? text.slice(0, maxOutputChars) : text;
}

function reserveToolName(used: Set<string>, base: string): string {
  let name = base;
  let suffix = 2;
  while (used.has(name)) {
    name = `${base}_${suffix}`;
    suffix += 1;
  }
  used.add(name);
  return name;
}

export function createDynamicMcpAgentTools(
  source: DynamicMcpToolSource,
  options: DynamicMcpToolOptions = {},
): AgentTool<any, DynamicMcpToolDetails>[] {
  const maxTools = Math.max(0, Math.trunc(options.maxTools ?? DEFAULT_MAX_TOOLS));
  const maxOutputChars = Math.max(
    1,
    Math.trunc(options.maxOutputChars ?? DEFAULT_MAX_OUTPUT_CHARS),
  );
  const used = new Set<string>();
  const tools: AgentTool<any, DynamicMcpToolDetails>[] = [];

  for (const { serverId, tool } of filterReadOnlyMcpTools(source.listCachedTools())) {
    if (tools.length >= maxTools) break;
    const name = reserveToolName(
      used,
      formatDynamicMcpToolName(serverId, tool.name),
    );
    tools.push({
      name,
      label: `${serverId}:${tool.name}`,
      description:
        tool.description ??
        `Read-only MCP tool ${tool.name} discovered on server ${serverId}.`,
      parameters: dynamicParameters,
      execute: async (_toolCallId, args) => {
        if (isWriteCapableTool(tool)) {
          throw new Error(
            `MCP tool ${tool.name} on ${serverId} is write-capable and blocked by pull-only policy`,
          );
        }
        const raw = await source.callTool(
          serverId,
          tool.name,
          (args ?? {}) as Record<string, unknown>,
        );
        return {
          content: [{ type: "text", text: formatResult(raw, maxOutputChars) }],
          details: { serverId, toolName: tool.name, raw },
        };
      },
    });
  }
  return tools;
}

export async function discoverDynamicMcpAgentTools(
  source: DynamicMcpToolSource,
  options: DynamicMcpToolOptions = {},
): Promise<AgentTool<any, DynamicMcpToolDetails>[]> {
  const listTools = source.listTools?.bind(source);
  await Promise.allSettled(
    source.listServers().map((server) =>
      listTools ? listTools(server.id) : Promise.resolve([]),
    ),
  );
  return createDynamicMcpAgentTools(source, options);
}
