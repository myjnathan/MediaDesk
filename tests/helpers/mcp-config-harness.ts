import { fileURLToPath } from "node:url";
import type { McpTransport } from "../../packages/core/src/mcp-client/index.ts";
import type { McpServerConfig } from "../../packages/core/src/mcp-client/types.ts";

export const AUTH_SECRET = "Bearer ntn_live_secret_1234";
export const GOOGLE_SECRET = "ya29.secret-google-token";
export const STDIO_SCRIPT = fileURLToPath(
  new URL("../fixtures/mcp/mock-stdio-server.mjs", import.meta.url),
);

export interface FakeTransport {
  transport: McpTransport;
  state: { closed: boolean; calls: string[] };
}

export function makeFakeTransport(tools: Array<{ name: string }> = [{ name: "search" }]): FakeTransport {
  const state = { closed: false, calls: [] as string[] };
  const transport: McpTransport = {
    request: async (method: string) => {
      state.calls.push(method);
      if (method === "initialize") return { protocolVersion: "2024-11-05" };
      if (method === "tools/list") return { tools };
      return {};
    },
    notify: () => undefined,
    close: () => {
      state.closed = true;
    },
  };
  return { transport, state };
}

export function baseConfig(overrides: Partial<McpServerConfig> = {}): McpServerConfig {
  return {
    id: "notion",
    name: "Notion",
    transport: "streamableHttp",
    url: "https://mcp.notion.com/mcp",
    ...overrides,
  };
}
