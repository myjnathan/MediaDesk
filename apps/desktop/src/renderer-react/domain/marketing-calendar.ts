import type { MarketingNodeKind, MarketingNodeStatus } from "../../shared/ipc-calendar-types.ts";

export const NODE_KIND_LABEL: Record<MarketingNodeKind, string> = {
  festival: "节日",
  lunar: "农历",
  "solar-term": "节气",
};

const STATUS_TONE: Record<MarketingNodeStatus, string> = {
  今天: "brand",
  准备中: "ok",
  未开始: "muted",
  已过: "error",
};

export function nodeStatusTone(status: MarketingNodeStatus): string {
  return STATUS_TONE[status] ?? "muted";
}

export function formatCountdown(days: number): string {
  if (days === 0) return "今天";
  if (days < 0) return `已过 ${Math.abs(days)} 天`;
  return `${days} 天`;
}
