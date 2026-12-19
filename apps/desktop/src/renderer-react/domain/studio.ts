import type {
  StudioCardRenderResponse,
  StudioExportCardsResponse,
  StudioGuardrailResponse,
  StudioWechatRenderResponse,
} from "../../shared/ipc-studio-types.ts";
import type { McpConnectionStatus } from "../../shared/ipc-contract.ts";
import { CONNECTION_STATUS_TEXT } from "./labels.ts";

export function guardrailTone(finding: { severity?: string }): "block" | "warn" {
  return finding && finding.severity === "block" ? "block" : "warn";
}

export function guardrailSummary(report: StudioGuardrailResponse): { text: string; tone: string } {
  return {
    text: `阻断 ${report.counts.block} 项，提醒 ${report.counts.warn} 项。`,
    tone: report.ok ? "ok" : "error",
  };
}

export function cardRenderStatus(result: StudioCardRenderResponse): { text: string; tone: string } {
  const suffix = result.captured ? "已生成 PNG" : "PNG 需桌面运行";
  return {
    text: `共 ${result.pages.length} 页，${suffix}。`,
    tone: result.captured ? "ok" : "",
  };
}

export function wechatSourceStatus(_result: StudioWechatRenderResponse): { text: string; tone: string } {
  return { text: "已生成公众号 HTML。", tone: "ok" };
}

export function wechatCopyStatus(warnings: unknown[]): { text: string; tone: string } {
  const count = Array.isArray(warnings) ? warnings.length : 0;
  const missing = Array.isArray(warnings) ? warnings.filter(item => item && typeof item === "object" &&
    "code" in item && item.code === "IMAGE_UNRESOLVED").length : 0;
  if (missing) return { text: `已复制公众号排版，仍有 ${missing} 张图片需在公众号编辑器中补齐。`, tone: "warn" };
  return {
    text:
      count > 0
        ? `已复制公众号排版（${count} 条提示）。`
        : "已复制公众号排版，请到公众号后台按 Cmd+V / Ctrl+V 粘贴。",
    tone: "ok",
  };
}

export function exportStatus(result: StudioExportCardsResponse): {
  text: string;
  tone: string;
  path: string | null;
} {
  if (result.cancelled) return { text: "已取消导出。", tone: "", path: null };
  return {
    text: `已导出 ${result.pageCount} 页到 ${result.directory}`,
    tone: "ok",
    path: result.zipPath ?? result.directory,
  };
}

export function connectionStatusText(status: McpConnectionStatus): string {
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
