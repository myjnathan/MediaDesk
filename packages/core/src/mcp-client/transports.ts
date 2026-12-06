export type {
  McpTransport,
  McpTransportOptions,
  TransportSecret,
} from "./transport-contracts.ts";
export { HttpMcpTransport } from "./http-transport.ts";
export { StdioMcpTransport } from "./stdio-transport.ts";
export { SseMcpTransport } from "./sse-transport.ts";

import { HttpMcpTransport } from "./http-transport.ts";
import { StdioMcpTransport } from "./stdio-transport.ts";
import { SseMcpTransport } from "./sse-transport.ts";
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
  if (config.transport === "sse") {
    return new SseMcpTransport(config, secret, options);
  }
  return new HttpMcpTransport(config, secret, options);
}
