import { isDeepStrictEqual } from "node:util";
import { protectConfigSecrets } from "../../../../packages/core/src/mcp-client/config.ts";
import { parseMcpPaste } from "../../../../packages/core/src/mcp-client/bot-tool-paste.ts";
import { McpClientError } from "../../../../packages/core/src/mcp-client/errors.ts";
import { listServerPresets } from "../../../../packages/core/src/mcp-client/server-presets.ts";
import type {
  McpServerConfig,
  McpToolDescriptor,
} from "../../../../packages/core/src/mcp-client/types.ts";
import { persistMcpConfigs } from "./mcp-config-file.ts";
import type { DesktopIpcDependencies, IpcHandlers } from "./ipc-types.ts";
import { fail, isRecord, nonEmptyString, ok } from "./ipc-result.ts";


function restoreMcpConfigs(mcp: NonNullable<DesktopIpcDependencies["mcp"]>, previous: McpServerConfig[]): void {
  const previousById = new Map(previous.map((config) => [config.id, config]));
  for (const current of mcp.listConfigs()) {
    if (!previousById.has(current.id)) mcp.removeServer(current.id);
  }
  for (const config of previous) {
    const current = mcp.listConfigs().find((entry) => entry.id === config.id);
    if (!current || !isDeepStrictEqual(current, config)) mcp.upsertServer(config);
  }
}

export function createMcpHandlers(
  deps: DesktopIpcDependencies,
): Partial<IpcHandlers> {
  return {
    "mcp:list-servers": async () => {
      if (!deps.mcp) return fail("MCP_NOT_CONFIGURED");
      return ok({ servers: deps.mcp.listServers(), presets: listServerPresets() });
    },

    "mcp:import-json": async (payload) => {
      if (!isRecord(payload) || typeof payload.json !== "string") {
        return fail("INVALID_PAYLOAD");
      }
      let configs: McpServerConfig[];
      try {
        configs = parseMcpPaste(payload.json).configs;
      } catch {
        return fail("MCP_INVALID_JSON");
      }
      if (!deps.mcp) return fail("MCP_NOT_CONFIGURED");
      const previous = deps.mcp.listConfigs();
      try {
        for (const config of configs) {
          const { config: protectedConfig } = protectConfigSecrets(config, deps.vault);
          deps.mcp.upsertServer(protectedConfig);
        }
        if (deps.dataDir) persistMcpConfigs(deps.dataDir, deps.mcp.listConfigs());
        await deps.vault.flush();
        return ok({ imported: deps.mcp.listServers() });
      } catch (error) {
        restoreMcpConfigs(deps.mcp, previous);
        if (error instanceof McpClientError && error.code === "invalid_config") {
          return fail("MCP_INVALID_JSON");
        }
        return fail("INTERNAL_ERROR");
      }
    },

    "mcp:save-server": async (payload) => {
      if (!isRecord(payload) || !isRecord(payload.server)) return fail("INVALID_PAYLOAD");
      if (!deps.mcp) return fail("MCP_NOT_CONFIGURED");
      const previous = deps.mcp.listConfigs();
      try {
        const { config } = protectConfigSecrets(
          payload.server as unknown as McpServerConfig,
          deps.vault,
        );
        const summary = deps.mcp.upsertServer(config);
        if (deps.dataDir) persistMcpConfigs(deps.dataDir, deps.mcp.listConfigs());
        await deps.vault.flush();
        return ok({ server: summary });
      } catch (error) {
        restoreMcpConfigs(deps.mcp, previous);
        if (error instanceof McpClientError) return fail("INVALID_PAYLOAD");
        return fail("INTERNAL_ERROR");
      }
    },

    "mcp:remove-server": async (payload) => {
      if (!isRecord(payload)) return fail("INVALID_PAYLOAD");
      const id = nonEmptyString(payload.id);
      if (!id) return fail("INVALID_PAYLOAD");
      if (!deps.mcp) return fail("MCP_NOT_CONFIGURED");
      const previous = deps.mcp.listConfigs();
      const removed = deps.mcp.removeServer(id);
      if (deps.dataDir) {
        try {
          persistMcpConfigs(deps.dataDir, deps.mcp.listConfigs());
        } catch {
          restoreMcpConfigs(deps.mcp, previous);
          return fail("INTERNAL_ERROR");
        }
      }
      return ok({ id, removed });
    },

    "mcp:test-connection": async (payload) => {
      if (!isRecord(payload)) return fail("INVALID_PAYLOAD");
      const id = nonEmptyString(payload.id);
      if (!id) return fail("INVALID_PAYLOAD");
      if (!deps.mcp) return fail("MCP_NOT_CONFIGURED");
      try {
        return ok(await deps.mcp.testConnection(id));
      } catch (error) {
        if (error instanceof McpClientError && error.code === "unknown_server") {
          return fail("MCP_UNKNOWN_SERVER");
        }
        return fail("INTERNAL_ERROR");
      }
    },

    "mcp:list-tools": async (payload) => {
      if (!isRecord(payload)) return fail("INVALID_PAYLOAD");
      const id = nonEmptyString(payload.id);
      if (!id) return fail("INVALID_PAYLOAD");
      if (!deps.mcp) return fail("MCP_NOT_CONFIGURED");
      try {
        const tools: McpToolDescriptor[] = await deps.mcp.listTools(id);
        return ok({ serverId: id, tools });
      } catch (error) {
        if (error instanceof McpClientError) {
          if (error.code === "unknown_server") return fail("MCP_UNKNOWN_SERVER");
          if (error.code === "missing_credential") return fail("MCP_SECRET_MISSING");
        }
        return fail("INTERNAL_ERROR");
      }
    },
  };
}
