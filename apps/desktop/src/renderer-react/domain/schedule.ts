import type { ScheduleItem } from "../../shared/ipc-contract.ts";
import type { DraftBatchStatus, StudioPushBatchResult } from "../../shared/ipc-studio-types.ts";
import type { WorkspaceDraft } from "../../shared/ipc-workspace-types.ts";

export type ScheduleItemView = ScheduleItem & { title?: string };

export interface ScheduleDayGroup {
  dateKey: string;
  items: ScheduleItem[];
}

export interface ScheduleGrouping {
  days: ScheduleDayGroup[];
  unscheduled: ScheduleItem[];
}

export interface ScheduleWeekDay {
  dateKey: string;
  weekday: string;
  dateLabel: string;
  items: ScheduleItem[];
}

export interface ScheduleWeekView {
  weekStart: string;
  label: string;
  days: ScheduleWeekDay[];
}

export interface ScheduleCatchUp {
  count: number;
  message: string | null;
}

const SCHEDULE_STATUS_TEXT: Record<string, string> = {
  draft: "草稿",
  scheduled: "已排期",
  ready_in_draftbox: "已入草稿箱",
  completed: "已完成",
  attention_needed: "需处理",
};

const SCHEDULE_STATUS_TONE: Record<string, string> = {
  draft: "muted",
  scheduled: "brand",
  ready_in_draftbox: "ok",
  completed: "muted",
  attention_needed: "error",
};

const DRAFT_BATCH_TEXT: Record<string, string> = {
  pushed: "已入草稿箱",
  copy_required: "需复制到 X",
  guardrail_blocked: "合规阻断",
  session_expired: "会话过期",
  human_action_required: "需人工验证",
  session_not_ready: "会话未就绪",
  push_not_configured: "未配置草稿箱",
  draft_unsupported: "平台不支持",
  unknown: "送达未确认，请先核对平台草稿箱，勿重复提交",
  failed: "失败",
};

const DRAFT_BATCH_TONE: Record<string, string> = {
  pushed: "ok",
  copy_required: "muted",
  guardrail_blocked: "error",
  session_expired: "error",
  human_action_required: "error",
  session_not_ready: "error",
  push_not_configured: "error",
  draft_unsupported: "error",
  unknown: "error",
  failed: "error",
};

const WEEKDAYS = ["周一", "周二", "周三", "周四", "周五", "周六", "周日"];

export function scheduleStatusLabel(status: string): string {
  return SCHEDULE_STATUS_TEXT[status] ?? "未知状态";
}

export function scheduleStatusTone(status: string): string {
  return SCHEDULE_STATUS_TONE[status] ?? "muted";
}

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

function localDateKey(value: string | Date): string {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

function startOfLocalDay(value: string | Date): Date {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return new Date();
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

function parseTime(value: string | null | undefined): number {
  if (typeof value !== "string" || value.length === 0) return Number.POSITIVE_INFINITY;
  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? Number.POSITIVE_INFINITY : parsed;
}

function compareScheduleItems(a: ScheduleItem, b: ScheduleItem): number {
  const left = parseTime(a.plannedAt);
  const right = parseTime(b.plannedAt);
  if (left !== right) return left < right ? -1 : 1;
  return (a.createdAt ?? "").localeCompare(b.createdAt ?? "");
}

export function formatScheduleTime(value: string | null): string {
  if (typeof value !== "string" || value.length === 0) return "未设时间";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "未设时间";
  return `${pad2(date.getMonth() + 1)}/${pad2(date.getDate())} ${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}

export function toDateTimeLocal(value: string | null): string {
  if (typeof value !== "string" || value.length === 0) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}T${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}

export function groupScheduleItems(items: ScheduleItem[]): ScheduleGrouping {
  const list = Array.isArray(items) ? items.filter((item) => item && typeof item === "object") : [];
  const planned: ScheduleItem[] = [];
  const unscheduled: ScheduleItem[] = [];
  for (const item of list) {
    if (typeof item.plannedAt === "string" && Number.isFinite(Date.parse(item.plannedAt))) {
      planned.push(item);
    } else {
      unscheduled.push(item);
    }
  }
  planned.sort(compareScheduleItems);
  unscheduled.sort(compareScheduleItems);
  const days: ScheduleDayGroup[] = [];
  const byKey = new Map<string, ScheduleDayGroup>();
  for (const item of planned) {
    const dateKey = localDateKey(item.plannedAt as string);
    let group = byKey.get(dateKey);
    if (!group) {
      group = { dateKey, items: [] };
      byKey.set(dateKey, group);
      days.push(group);
    }
    group.items.push(item);
  }
  days.sort((a, b) => a.dateKey.localeCompare(b.dateKey));
  return { days, unscheduled };
}

export function buildScheduleWeek(anchorIso: string, items: ScheduleItem[]): ScheduleWeekView {
  const anchor = startOfLocalDay(anchorIso);
  const offset = (anchor.getDay() + 6) % 7;
  const monday = new Date(anchor.getFullYear(), anchor.getMonth(), anchor.getDate() - offset);
  const grouped = groupScheduleItems(items);
  const byKey = new Map(grouped.days.map((group) => [group.dateKey, group.items]));
  const days: ScheduleWeekDay[] = [];
  for (let index = 0; index < 7; index += 1) {
    const date = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + index);
    const dateKey = localDateKey(date);
    days.push({
      dateKey,
      weekday: WEEKDAYS[index]!,
      dateLabel: `${pad2(date.getMonth() + 1)}/${pad2(date.getDate())}`,
      items: byKey.get(dateKey) ?? [],
    });
  }
  const end = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + 6);
  const label =
    monday.getMonth() === end.getMonth()
      ? `${monday.getFullYear()}年${monday.getMonth() + 1}月${monday.getDate()}日 – ${end.getDate()}日`
      : `${monday.getFullYear()}年${monday.getMonth() + 1}月${monday.getDate()}日 – ${end.getMonth() + 1}月${end.getDate()}日`;
  return { weekStart: localDateKey(monday), label, days };
}

export function scheduleTitle(item: ScheduleItemView): string {
  if (typeof item.title === "string" && item.title.length > 0) return item.title;
  if (typeof item.draftId === "string" && item.draftId.length > 0) return item.draftId;
  return "未命名草稿";
}

export function enrichScheduleItems(items: ScheduleItem[], drafts: WorkspaceDraft[]): ScheduleItemView[] {
  return items.map((item) => {
    const draft = drafts.find((entry) => entry.id === item.draftId);
    return { ...item, title: draft && typeof draft.title === "string" ? draft.title : "" };
  });
}

export function scheduleCatchUpSummary(
  items: ScheduleItem[],
  nowIso: string,
  windowMs = 24 * 60 * 60 * 1000,
): ScheduleCatchUp {
  const now = Date.parse(nowIso);
  if (!Number.isFinite(now)) return { count: 0, message: null };
  let count = 0;
  for (const item of Array.isArray(items) ? items : []) {
    if (!item || item.status !== "scheduled") continue;
    const planned = parseTime(item.plannedAt);
    if (!Number.isFinite(planned)) continue;
    const overdueMs = now - planned;
    if (overdueMs >= 0 && overdueMs <= windowMs) count += 1;
  }
  return { count, message: count > 0 ? `您有 ${count} 条定时创作计划已到时间` : null };
}

export function draftBatchSummary(results: StudioPushBatchResult[]): string {
  const pushed = results.filter((result) => result.status === "pushed").length;
  return results.length === 0 ? "尚未批量推送。" : `批量结果：成功 ${pushed} / 共 ${results.length}`;
}

export function draftBatchTone(results: StudioPushBatchResult[]): string {
  return results.length > 0 && results.every((result) => result.status === "pushed") ? "ok" : "error";
}

export function draftBatchStatus(status: DraftBatchStatus): { text: string; tone: string } {
  return {
    text: DRAFT_BATCH_TEXT[status] ?? "未知结果",
    tone: DRAFT_BATCH_TONE[status] ?? "muted",
  };
}
