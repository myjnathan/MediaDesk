export type {
  McpTransport,
  McpTransportOptions,
  TransportSecret,
} from "./transport-contracts.ts";

import { HttpMcpTransport } from "./http-transport.ts";
import { StdioMcpTransport } from "./stdio-transport.ts";
import type { McpTransport, McpTransportOptions, TransportSecret } from "./transport-contracts.ts";
import type { McpServerConfig } from "./types.ts";

export function createMcpTransport(
  config: McpServerConfig,
  secret: TransportSecret,
  options: McpTransportOptions,
): McpTransport {
  if (config.transport === "stdio") {
    return new StdioMcpTransport(config, secret, options);
  }
  return new HttpMcpTransport(config, secret, options);
}
