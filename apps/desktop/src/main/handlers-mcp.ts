import { isDeepStrictEqual } from "node:util";
import { protectConfigSecrets } from "../../../../packages/core/src/mcp-client/config.ts";
import { parseMcpPaste } from "../../../../packages/core/src/mcp-client/bot-tool-paste.ts";
import { McpClientError } from "../../../../packages/core/src/mcp-client/errors.ts";
import { validateConfig } from "../../../../packages/core/src/mcp-client/manager-support.ts";
import { listServerPresets } from "../../../../packages/core/src/mcp-client/server-presets.ts";
import type {
  McpServerConfig,
  McpToolDescriptor,
} from "../../../../packages/core/src/mcp-client/types.ts";
import { persistMcpConfigs } from "./mcp-config-file.ts";
import type { DesktopIpcDependencies, IpcHandlers } from "./ipc-types.ts";
import { fail, isRecord, nonEmptyString, ok } from "./ipc-result.ts";

type McpManager = NonNullable<DesktopIpcDependencies["mcp"]>;
type McpVault = DesktopIpcDependencies["vault"];

function restoreMcpConfigs(mcp: McpManager, previous: McpServerConfig[]): void {
  const previousById = new Map(previous.map((config) => [config.id, config]));
  for (const current of mcp.listConfigs()) {
    if (!previousById.has(current.id)) mcp.removeServer(current.id);
  }
  for (const config of previous) {
    const current = mcp.listConfigs().find((entry) => entry.id === config.id);
    if (!current || !isDeepStrictEqual(current, config)) mcp.upsertServer(config);
  }
}

function createSerialQueue(): <T>(task: () => Promise<T>) => Promise<T> {
  let tail: Promise<void> = Promise.resolve();
  return function run<T>(task: () => Promise<T>): Promise<T> {
    const result = tail.then(task);
    tail = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  };
}

function stageConfigSecrets(
  config: McpServerConfig,
  staged: Map<string, string>,
): McpServerConfig {
  return protectConfigSecrets(config, {
    setSecret: (keyId, value) => {
      staged.set(keyId, value);
    },
  }).config;
}

function restoreVaultSecrets(
  vault: McpVault,
  previous: Map<string, string | null>,
): void {
  for (const [keyId, value] of previous) {
    if (value === null) vault.deleteSecret(keyId);
    else vault.setSecret(keyId, value);
  }
}

async function flushRestoredVault(vault: McpVault): Promise<void> {
  try {
    await vault.flush();
  } catch {
    console.warn("Unable to persist restored MCP credential vault state.");
  }
}

async function commitMcpMutation<T>(
  mcp: McpManager,
  vault: McpVault,
  dataDir: string | undefined,
  previousConfigs: McpServerConfig[],
  staged: Map<string, string>,
  commit: () => T,
): Promise<T> {
  const previousVault = new Map<string, string | null>();
  for (const keyId of staged.keys()) previousVault.set(keyId, vault.getSecret(keyId));
  let vaultFlushed = false;
  try {
    for (const [keyId, value] of staged) vault.setSecret(keyId, value);
    const result = commit();
    await vault.flush();
    vaultFlushed = true;
    if (dataDir) persistMcpConfigs(dataDir, mcp.listConfigs());
    return result;
  } catch (error) {
    restoreMcpConfigs(mcp, previousConfigs);
    restoreVaultSecrets(vault, previousVault);
    if (vaultFlushed && previousVault.size > 0) await flushRestoredVault(vault);
    throw error;
  }
}

export function createMcpHandlers(
  deps: DesktopIpcDependencies,
): Partial<IpcHandlers> {
  const serializeMutation = createSerialQueue();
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
      const mcp = deps.mcp;
      if (!mcp) return fail("MCP_NOT_CONFIGURED");
      return serializeMutation(async () => {
        const previous = mcp.listConfigs();
        try {
          const staged = new Map<string, string>();
          const protectedConfigs = configs.map((config) =>
            stageConfigSecrets(config, staged),
          );
          for (const config of protectedConfigs) validateConfig(config);
          await commitMcpMutation(
            mcp,
            deps.vault,
            deps.dataDir,
            previous,
            staged,
            () => {
              for (const config of protectedConfigs) mcp.upsertServer(config);
            },
          );
          return ok({ imported: mcp.listServers() });
        } catch (error) {
          if (error instanceof McpClientError && error.code === "invalid_config") {
            return fail("MCP_INVALID_JSON");
          }
          return fail("INTERNAL_ERROR");
        }
      });
    },

    "mcp:save-server": async (payload) => {
      if (!isRecord(payload) || !isRecord(payload.server)) return fail("INVALID_PAYLOAD");
      const mcp = deps.mcp;
      if (!mcp) return fail("MCP_NOT_CONFIGURED");
      return serializeMutation(async () => {
        const previous = mcp.listConfigs();
        try {
          const server = payload.server as unknown as McpServerConfig;
          validateConfig(server);
          const staged = new Map<string, string>();
          const protectedConfig = stageConfigSecrets(server, staged);
          validateConfig(protectedConfig);
          const summary = await commitMcpMutation(
            mcp,
            deps.vault,
            deps.dataDir,
            previous,
            staged,
            () => mcp.upsertServer(protectedConfig),
          );
          return ok({ server: summary });
        } catch (error) {
          if (error instanceof McpClientError) return fail("INVALID_PAYLOAD");
          return fail("INTERNAL_ERROR");
        }
      });
    },

    "mcp:remove-server": async (payload) => {
      if (!isRecord(payload)) return fail("INVALID_PAYLOAD");
      const id = nonEmptyString(payload.id);
      if (!id) return fail("INVALID_PAYLOAD");
      const mcp = deps.mcp;
      if (!mcp) return fail("MCP_NOT_CONFIGURED");
      return serializeMutation(async () => {
        const previous = mcp.listConfigs();
        const removed = mcp.removeServer(id);
        if (deps.dataDir) {
          try {
            persistMcpConfigs(deps.dataDir, mcp.listConfigs());
          } catch {
            restoreMcpConfigs(mcp, previous);
            return fail("INTERNAL_ERROR");
          }
        }
        return ok({ id, removed });
      });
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
