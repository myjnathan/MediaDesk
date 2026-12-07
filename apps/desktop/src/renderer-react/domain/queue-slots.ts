import type {
  PlatformSlotConfig,
  UpcomingSlot,
  WeeklySlot,
} from "../../shared/ipc-contract.ts";

export const WEEKDAY_LABELS = ["周一", "周二", "周三", "周四", "周五", "周六", "周日"];

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

export function weekdayLabel(dayOfWeek: number): string {
  return WEEKDAY_LABELS[dayOfWeek - 1] ?? "未知";
}

export function slotClockLabel(slot: Pick<WeeklySlot, "hour" | "minute">): string {
  return `${pad2(slot.hour)}:${pad2(slot.minute)}`;
}

export function slotLabel(slot: WeeklySlot): string {
  return `${weekdayLabel(slot.dayOfWeek)} ${slotClockLabel(slot)}`;
}

export function upcomingSlotLabel(slot: UpcomingSlot): string {
  const date = new Date(slot.plannedAt);
  if (Number.isNaN(date.getTime())) return slotLabel(slot);
  return `${pad2(date.getMonth() + 1)}/${pad2(date.getDate())} ${weekdayLabel(slot.dayOfWeek)} ${slotClockLabel(slot)}`;
}

export function defaultTimezone(): string {
  try {
    const resolved = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return typeof resolved === "string" && resolved.length > 0 ? resolved : "Asia/Shanghai";
  } catch {
    return "Asia/Shanghai";
  }
}

export function addWeeklySlot(slots: WeeklySlot[], candidate: WeeklySlot): WeeklySlot[] {
  const exists = slots.some(
    (slot) =>
      slot.dayOfWeek === candidate.dayOfWeek &&
      slot.hour === candidate.hour &&
      slot.minute === candidate.minute,
  );
  if (exists) return slots;
  return [...slots, candidate].sort(
    (a, b) => a.dayOfWeek - b.dayOfWeek || a.hour - b.hour || a.minute - b.minute,
  );
}

export function removeWeeklySlot(slots: WeeklySlot[], target: WeeklySlot): WeeklySlot[] {
  return slots.filter(
    (slot) =>
      !(
        slot.dayOfWeek === target.dayOfWeek &&
        slot.hour === target.hour &&
        slot.minute === target.minute
      ),
  );
}

export function configForPlatform(
  configs: PlatformSlotConfig[],
  platform: string,
): PlatformSlotConfig | null {
  return configs.find((config) => config.platform === platform) ?? null;
}
