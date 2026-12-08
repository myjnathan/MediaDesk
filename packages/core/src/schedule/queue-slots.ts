import { ScheduleError } from "./schedule-store.ts";
import type { UpcomingSlot, WeeklySlot } from "./types.ts";

export const DEFAULT_HORIZON_DAYS = 84;

const MINUTE_MS = 60_000;
const DAY_MS = 86_400_000;
const FORMATTERS = new Map<string, Intl.DateTimeFormat>();

interface ZonedParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

export function isValidTimeZone(timezone: string): boolean {
  if (typeof timezone !== "string" || timezone.trim().length === 0) return false;
  try {
    getFormatter(timezone);
    return true;
  } catch {
    return false;
  }
}

function getFormatter(timezone: string): Intl.DateTimeFormat {
  const cached = FORMATTERS.get(timezone);
  if (cached) return cached;
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
  FORMATTERS.set(timezone, formatter);
  return formatter;
}

function partsAt(utcMs: number, timezone: string): ZonedParts {
  const parts = getFormatter(timezone).formatToParts(new Date(utcMs));
  const read = (type: string): number => {
    const found = parts.find((part) => part.type === type);
    return found ? Number(found.value) : 0;
  };
  return {
    year: read("year"),
    month: read("month"),
    day: read("day"),
    hour: read("hour"),
    minute: read("minute"),
    second: read("second"),
  };
}

function zoneOffsetMs(utcMs: number, timezone: string): number {
  const parts = partsAt(utcMs, timezone);
  const wallAsUtc = Date.UTC(
    parts.year,
    parts.month - 1,
    parts.day,
    parts.hour,
    parts.minute,
    parts.second,
  );
  return wallAsUtc - Math.floor(utcMs / 1000) * 1000;
}

/**
 * Convert a wall-clock time in an IANA zone to a UTC instant. Returns NaN for a
 * local time skipped by a DST spring-forward gap.
 */
function zonedWallTimeToUtc(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  timezone: string,
): number {
  const guess = Date.UTC(year, month - 1, day, hour, minute, 0, 0);
  const firstOffset = zoneOffsetMs(guess, timezone);
  let candidate = guess - firstOffset;
  const secondOffset = zoneOffsetMs(candidate, timezone);
  if (secondOffset !== firstOffset) candidate = guess - secondOffset;
  const check = partsAt(candidate, timezone);
  if (
    check.year !== year ||
    check.month !== month ||
    check.day !== day ||
    check.hour !== hour ||
    check.minute !== minute
  ) {
    return Number.NaN;
  }
  return candidate;
}

/**
 * Resolve a wall-clock time in an IANA zone to an ISO instant, or null when the
 * local time does not exist (a DST spring-forward gap).
 */
export function resolveZonedInstant(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  timezone: string,
): string | null {
  if (!isValidTimeZone(timezone)) return null;
  const utcMs = zonedWallTimeToUtc(year, month, day, hour, minute, timezone);
  return Number.isFinite(utcMs) ? new Date(utcMs).toISOString() : null;
}

function isoWeekday(year: number, month: number, day: number): number {
  const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  return ((weekday + 6) % 7) + 1;
}

function minuteKey(utcMs: number): number {
  return Math.floor(utcMs / MINUTE_MS);
}

export interface ComputeNextSlotInput {
  timezone: string;
  slots: readonly WeeklySlot[];
  occupied?: ReadonlyArray<string | null | undefined>;
  now: Date;
  count?: number;
  horizonDays?: number;
}

/**
 * Resolve the next `count` open slots at or after `now`, skipping any slot whose
 * minute is already occupied and converting each wall-clock slot to an exact UTC
 * instant in the configured zone (so DST shifts are honoured).
 */
export function listOpenSlots(input: ComputeNextSlotInput): UpcomingSlot[] {
  const nowMs = input.now instanceof Date ? input.now.getTime() : Number.NaN;
  if (!Number.isFinite(nowMs)) {
    throw new ScheduleError("invalid_input", "now must be a valid date");
  }
  if (!isValidTimeZone(input.timezone)) {
    throw new ScheduleError("invalid_input", "timezone must be a valid IANA zone");
  }
  if (!Array.isArray(input.slots) || input.slots.length === 0) return [];
  const count = Math.max(1, Math.floor(input.count ?? 1));
  const horizonDays = Math.max(1, Math.floor(input.horizonDays ?? DEFAULT_HORIZON_DAYS));
  const occupied = new Set<number>();
  for (const value of input.occupied ?? []) {
    if (typeof value !== "string") continue;
    const parsed = Date.parse(value);
    if (Number.isFinite(parsed)) occupied.add(minuteKey(parsed));
  }

  const startParts = partsAt(nowMs, input.timezone);
  const startDayUtc = Date.UTC(startParts.year, startParts.month - 1, startParts.day);
  const candidates: Array<{ utcMs: number; slot: WeeklySlot }> = [];
  for (let offset = 0; offset <= horizonDays; offset += 1) {
    const cursor = new Date(startDayUtc + offset * DAY_MS);
    const year = cursor.getUTCFullYear();
    const month = cursor.getUTCMonth() + 1;
    const day = cursor.getUTCDate();
    const weekday = isoWeekday(year, month, day);
    for (const slot of input.slots) {
      if (slot.dayOfWeek !== weekday) continue;
      const utcMs = zonedWallTimeToUtc(year, month, day, slot.hour, slot.minute, input.timezone);
      if (!Number.isFinite(utcMs) || utcMs <= nowMs) continue;
      if (occupied.has(minuteKey(utcMs))) continue;
      candidates.push({ utcMs, slot });
    }
  }
  candidates.sort((a, b) => a.utcMs - b.utcMs);
  const open: UpcomingSlot[] = [];
  for (const entry of candidates) {
    open.push({
      plannedAt: new Date(entry.utcMs).toISOString(),
      dayOfWeek: entry.slot.dayOfWeek,
      hour: entry.slot.hour,
      minute: entry.slot.minute,
      timezone: input.timezone,
    });
    if (open.length >= count) break;
  }
  return open;
}

export function computeNextOpenSlot(input: Omit<ComputeNextSlotInput, "count">): UpcomingSlot | null {
  return listOpenSlots({ ...input, count: 1 })[0] ?? null;
}
