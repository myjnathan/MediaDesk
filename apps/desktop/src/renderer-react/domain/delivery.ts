import type { HandoffTarget } from "../../shared/bilingual.ts";
import { sessionPhaseLabel, type SessionStatus } from "./session.ts";

export interface DeliveryTarget {
  target: HandoffTarget;
  platform: "xiaohongshu" | "x";
  label: string;
  edition: "xhs" | "x";
}

export const DELIVERY_TARGETS: DeliveryTarget[] = [
  { target: "xiaohongshu-cn", platform: "xiaohongshu", label: "小红书中文", edition: "xhs" },
  { target: "x-en", platform: "x", label: "X 英文", edition: "x" },
];

export function deliveryEligible(
  approved: boolean,
  session: SessionStatus | null | undefined,
): boolean {
  return approved && session?.state === "authenticated";
}

export function deliveryGateText(
  approved: boolean,
  session: SessionStatus | null | undefined,
): string {
  if (!approved) return "当前版本尚未审核，可点右侧「审核」核对当前版本。";
  if (session?.state !== "authenticated") {
    const label = session ? sessionPhaseLabel(session.state) : "未登录";
    return label === "未登录"
      ? "平台未登录，请先点「去登录」。"
      : `平台未登录（${label}），请先点「去登录」。`;
  }
  return "已审核且已登录，可本地模拟交接。";
}

export function deliveryCtaLabel(
  approvedCount: number,
  loggedInCount: number,
  total: number,
): string {
  if (approvedCount === total && loggedInCount === 0) return "请先登录平台";
  if (approvedCount === 0 && loggedInCount > 0) return "请先审核待分发版本";
  return "请先登录并审核至少一个平台";
}
