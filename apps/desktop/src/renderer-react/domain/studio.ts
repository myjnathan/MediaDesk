import type { McpConnectionStatus } from "../../shared/ipc-contract.ts";
import { CONNECTION_STATUS_TEXT } from "./labels.ts";
function connectionStatusText(status: McpConnectionStatus): string {
  return CONNECTION_STATUS_TEXT[status] ?? status;
}

export function mcpConnectionResultText(status: McpConnectionStatus, toolCount: number): string {
  return status === "connected"
    ? `已连接 · 发现 ${toolCount} 个只读工具`
    : connectionStatusText(status);
}

export function mcpToolLabel(tool: { name: string; enabled?: boolean }): string {
  return tool.enabled === false ? `${tool.name}（Pull-Only 阻断）` : tool.name;
}
