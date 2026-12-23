export interface ScheduleRow {
  id: string;
  draftId: string;
  platform: string;
  plannedAt: string | null;
  status: string;
  lastError?: string;
  guardrailPassed: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface DelegateRow {
  id: string;
  draftId: string;
  platform: string;
  status: string;
  candidateAlerts: boolean;
  createdAt: string;
  updatedAt: string;
  candidateTitle?: string;
  candidateSummary?: string;
  lastError?: string;
  scheduleItemId?: string;
  harness?: {
    status: string | null;
    steps: Array<{ id: string; title: string; status: string; attempts: number; unknown: boolean }>;
    unavailable?: string;
  } | null;
}

export const SCHEDULE_STATUS_LABELS: Record<string, string> = {
  draft: "草稿",
  scheduled: "已排期",
  ready_in_draftbox: "草稿箱已就绪",
  completed: "已完成",
  attention_needed: "需要处理",
};

export const DELEGATE_STATUS_LABELS: Record<string, string> = {
  active: "运行中",
  paused: "已暂停",
  revoked: "已撤权",
  completed: "已完成",
  stopped: "已停止",
};

export function isNativePausePending(harness: DelegateRow["harness"]): boolean {
  return Boolean(harness && !harness.unavailable && harness.status === "paused" &&
    harness.steps.some((step) => step.status === "running"));
}

export function delegateStatusText(row: Pick<DelegateRow, "status" | "harness">): string {
  if (row.status === "paused" && isNativePausePending(row.harness)) return "暂停请求已接收 · 等待当前步骤完成";
  return DELEGATE_STATUS_LABELS[row.status] ?? row.status;
}

const HARNESS_STATUS_LABELS: Record<string, string> = {
  running: "运行中", paused: "已暂停", blocked: "阻塞待确认", completed: "已完成", cancelled: "已取消",
};

const HARNESS_STEP_LABELS: Record<string, string> = {
  queued: "排队", running: "执行中", completed: "完成", failed: "已知失败", unknown: "结果未知",
};

export function harnessObservationText(harness: DelegateRow["harness"]): string {
  if (harness === undefined) return "Harness 状态未提供";
  if (harness === null) return "Harness 尚无会话记录";
  if (harness.unavailable) return `Harness 日志不可读（${harness.unavailable}）`;
  const status = HARNESS_STATUS_LABELS[harness.status ?? ""] ?? harness.status ?? "未知";
  const steps = harness.steps.map((step) =>
    `${step.title} ${HARNESS_STEP_LABELS[step.status] ?? step.status}${step.unknown ? "（未确认付费）" : ""}`).join(" → ");
  return `Harness ${status}${isNativePausePending(harness) ? "（等待当前步骤完成）" : ""}${steps ? ` · ${steps}` : ""}`;
}

export function formatPlanTime(value: string | null): string {
  if (!value) return "未设置时间";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString("zh-CN", { hour12: false });
}

export function isCompletableSchedule(status: string): boolean {
  return status === "scheduled" || status === "ready_in_draftbox" || status === "attention_needed";
}
