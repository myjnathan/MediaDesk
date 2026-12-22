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

export function formatPlanTime(value: string | null): string {
  if (!value) return "未设置时间";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString("zh-CN", { hour12: false });
}

export function isCompletableSchedule(status: string): boolean {
  return status === "scheduled" || status === "ready_in_draftbox" || status === "attention_needed";
}
