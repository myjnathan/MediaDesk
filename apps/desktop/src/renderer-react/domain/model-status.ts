export type LlmStatus = "loading" | "ready" | "error";

export function modelStatusText(status: LlmStatus, label: string): string {
  if (status === "loading") return "正在读取模型…";
  if (status === "error") return "模型配置待重试";
  return label.trim() || "演示模式";
}

export function identityStatusText(status: LlmStatus, activeProviderId: string | null): string {
  if (status === "loading") return "当前创作身份 · 正在读取模型配置";
  if (status === "error") return "当前创作身份 · 模型配置待确认";
  return activeProviderId
    ? "当前创作身份 · 本机工作区，已配置模型"
    : "当前创作身份 · 仅本机演示空间";
}
