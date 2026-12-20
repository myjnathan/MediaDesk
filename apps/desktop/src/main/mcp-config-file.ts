import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import {
  MCP_SERVERS_FILE,
  parseMcpServersDocument,
  serializeMcpServers,
} from "../../../../packages/core/src/mcp-client/config.ts";
import type { McpServerConfig } from "../../../../packages/core/src/mcp-client/types.ts";
import { isRecord } from "./ipc-result.ts";

function isMcpServerConfigEntry(value: unknown): value is McpServerConfig {
  if (!isRecord(value)) return false;
  const transport = value.transport ?? value.type;
  return (
    transport === undefined ||
    transport === "stdio" ||
    transport === "http" ||
    transport === "sse" ||
    transport === "streamableHttp"
  );
}

export function persistMcpConfigs(dataDir: string, configs: McpServerConfig[]): string {
  const filePath = path.join(dataDir, MCP_SERVERS_FILE);
  fs.mkdirSync(dataDir, { recursive: true });
  const tempPath = `${filePath}.${process.pid}.${randomUUID()}.tmp`;
  try {
    fs.writeFileSync(tempPath, serializeMcpServers(configs), {
      encoding: "utf8",
      mode: 0o600,
      flag: "wx",
    });
    if (process.platform !== "win32") fs.chmodSync(tempPath, 0o600);
    fs.renameSync(tempPath, filePath);
  } catch (error) {
    try {
      fs.rmSync(tempPath, { force: true });
    } catch {
      // Preserve the original write/rename error when cleaning up a temp file fails.
    }
    throw error;
  }
  return filePath;
}

export function readMcpServerConfigs(filePath: string): McpServerConfig[] {
  let raw: string;
  try {
    raw = fs.readFileSync(filePath, "utf8");
  } catch {
    return [];
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    console.warn("mcp-servers.json is not valid JSON; skipping MCP server registration.");
    return [];
  }

  let entries: Array<[string | undefined, unknown]>;
  if (Array.isArray(parsed)) {
    entries = parsed.map((item) => [undefined, item]);
  } else if (isRecord(parsed) && isRecord(parsed.mcpServers)) {
    entries = Object.entries(parsed.mcpServers);
  } else {
    console.warn("mcp-servers.json must contain an mcpServers map or an array; skipping.");
    return [];
  }

  const configs: McpServerConfig[] = [];
  for (const [id, entry] of entries) {
    if (!isMcpServerConfigEntry(entry)) {
      console.warn(`Skipping invalid MCP server config: ${id ?? "?"}`);
      continue;
    }
    try {
      const document =
        id === undefined
          ? JSON.stringify([entry])
          : JSON.stringify({ mcpServers: { [id]: entry } });
      configs.push(...parseMcpServersDocument(document));
    } catch {
      console.warn(`Skipping invalid MCP server config: ${id ?? "?"}`);
    }
  }
  return configs;
}
