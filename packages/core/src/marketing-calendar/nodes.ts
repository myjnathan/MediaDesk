// Local marketing-node calendar: fixed festivals, Chinese lunar festivals via
// the built-in Intl Chinese calendar, and the bundled 二十四节气 table. Everything
// is computed on device in the configured IANA timezone — no network, no
// astronomical dependency, and never a push or publish.
import { isValidTimeZone, resolveZonedInstant } from "../schedule/queue-slots.ts";
import { SOLAR_TERMS } from "./solar-terms.ts";

export type MarketingNodeKind = "festival" | "lunar" | "solar-term";
export type MarketingNodeStatus = "未开始" | "准备中" | "今天" | "已过";
export type MarketingCalendarErrorCode = "INVALID_TIMEZONE" | "INVALID_RANGE" | "INVALID_DATE";

export const DEFAULT_CALENDAR_TIMEZONE = "Asia/Shanghai";
export const DEFAULT_LEAD_DAYS = 7;
export const MAX_LEAD_DAYS = 90;
export const MAX_RANGE_DAYS = 800;

interface FestivalSpec {
  name: string;
  month: number;
  day: number;
}

export const FIXED_FESTIVALS: readonly FestivalSpec[] = [
  { name: "元旦", month: 1, day: 1 },
  { name: "情人节", month: 2, day: 14 },
  { name: "妇女节", month: 3, day: 8 },
  { name: "植树节", month: 3, day: 12 },
  { name: "愚人节", month: 4, day: 1 },
  { name: "劳动节", month: 5, day: 1 },
  { name: "青年节", month: 5, day: 4 },
  { name: "儿童节", month: 6, day: 1 },
  { name: "建党节", month: 7, day: 1 },
  { name: "建军节", month: 8, day: 1 },
  { name: "教师节", month: 9, day: 10 },
  { name: "国庆节", month: 10, day: 1 },
  { name: "万圣节", month: 10, day: 31 },
  { name: "双11", month: 11, day: 11 },
  { name: "双12", month: 12, day: 12 },
  { name: "平安夜", month: 12, day: 24 },
  { name: "圣诞节", month: 12, day: 25 },
];

interface LunarFestivalSpec {
  name: string;
  monthLabel: string;
  day: number;
}

export const LUNAR_FESTIVALS: readonly LunarFestivalSpec[] = [
  { name: "春节", monthLabel: "正月", day: 1 },
  { name: "元宵节", monthLabel: "正月", day: 15 },
  { name: "龙抬头", monthLabel: "二月", day: 2 },
  { name: "端午节", monthLabel: "五月", day: 5 },
  { name: "七夕", monthLabel: "七月", day: 7 },
  { name: "中元节", monthLabel: "七月", day: 15 },
  { name: "中秋节", monthLabel: "八月", day: 15 },
  { name: "重阳节", monthLabel: "九月", day: 9 },
  { name: "腊八节", monthLabel: "腊月", day: 8 },
  { name: "小年", monthLabel: "腊月", day: 23 },
];

const LUNAR_DAYS = [
  "初一", "初二", "初三", "初四", "初五", "初六", "初七", "初八", "初九", "初十",
  "十一", "十二", "十三", "十四", "十五", "十六", "十七", "十八", "十九", "二十",
  "廿一", "廿二", "廿三", "廿四", "廿五", "廿六", "廿七", "廿八", "廿九", "三十",
];

export interface MarketingNode {
  id: string;
  name: string;
  kind: MarketingNodeKind;
  date: string;
  month: number;
  day: number;
  leadDays: number;
  lunar?: string;
}

export interface MarketingNodeView extends MarketingNode {
  countdownDays: number;
  status: MarketingNodeStatus;
  targetDate: string;
}

export interface ListUpcomingNodesInput {
  timezone: string;
  now?: Date | string;
  leadDays?: number;
  from?: string;
  to?: string;
}

export type ListUpcomingNodesResult =
  | {
      ok: true;
      timezone: string;
      today: string;
      from: string;
      to: string;
      nodes: MarketingNodeView[];
    }
  | { ok: false; code: MarketingCalendarErrorCode; message: string };

const DATE_KEY_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const DAY_MS = 86_400_000;
const KIND_ORDER: Record<MarketingNodeKind, number> = {
  festival: 0,
  lunar: 1,
  "solar-term": 2,
};

const FESTIVAL_INDEX = new Map<string, FestivalSpec[]>();
for (const festival of FIXED_FESTIVALS) {
  const key = `${festival.month}-${festival.day}`;
  const bucket = FESTIVAL_INDEX.get(key) ?? [];
  bucket.push(festival);
  FESTIVAL_INDEX.set(key, bucket);
}

const SOLAR_TERM_INDEX = new Map<string, readonly string[]>();
for (const term of SOLAR_TERMS) {
  const key = `${term.month}-${term.day}`;
  const bucket = SOLAR_TERM_INDEX.get(key) ?? [];
  SOLAR_TERM_INDEX.set(key, [...bucket, term.name]);
}

const LUNAR_INDEX = new Map<string, LunarFestivalSpec[]>();
for (const festival of LUNAR_FESTIVALS) {
  const key = `${festival.monthLabel}-${festival.day}`;
  const bucket = LUNAR_INDEX.get(key) ?? [];
  bucket.push(festival);
  LUNAR_INDEX.set(key, bucket);
}

const DATE_KEY_FORMATTERS = new Map<string, Intl.DateTimeFormat>();
const LUNAR_FORMATTERS = new Map<string, Intl.DateTimeFormat>();

function dateKeyFormatter(timezone: string): Intl.DateTimeFormat {
  const cached = DATE_KEY_FORMATTERS.get(timezone);
  if (cached) return cached;
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  DATE_KEY_FORMATTERS.set(timezone, formatter);
  return formatter;
}

function lunarFormatter(timezone: string): Intl.DateTimeFormat {
  const cached = LUNAR_FORMATTERS.get(timezone);
  if (cached) return cached;
  const formatter = new Intl.DateTimeFormat("zh-CN-u-ca-chinese", {
    timeZone: timezone,
    month: "long",
    day: "numeric",
  });
  LUNAR_FORMATTERS.set(timezone, formatter);
  return formatter;
}

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

/** Local calendar date (YYYY-MM-DD) of an instant in the given IANA zone. */
export function localDateKey(value: Date | string, timezone: string): string | null {
  if (!isValidTimeZone(timezone)) return null;
  const date = typeof value === "string" ? new Date(value) : value;
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) return null;
  const parts = dateKeyFormatter(timezone).formatToParts(date);
  const read = (type: string): string => parts.find((part) => part.type === type)?.value ?? "";
  const year = read("year");
  const month = read("month");
  const day = read("day");
  if (!year || !month || !day) return null;
  return `${year}-${month}-${day}`;
}

/** Validate a YYYY-MM-DD date key and return it unchanged, or null. */
export function normalizeDateKey(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const match = DATE_KEY_PATTERN.exec(value);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const probe = new Date(Date.UTC(year, month - 1, day));
  if (
    probe.getUTCFullYear() !== year ||
    probe.getUTCMonth() !== month - 1 ||
    probe.getUTCDate() !== day
  ) {
    return null;
  }
  return value;
}

function splitDateKey(dateKey: string): [number, number, number] {
  const [year, month, day] = dateKey.split("-").map(Number);
  return [year!, month!, day!];
}

/** Add calendar days to a date key without ever shifting across a zone. */
export function addDaysToDateKey(dateKey: string, days: number): string {
  const [year, month, day] = splitDateKey(dateKey);
  const date = new Date(Date.UTC(year, month - 1, day));
  date.setUTCDate(date.getUTCDate() + days);
  return `${date.getUTCFullYear()}-${pad2(date.getUTCMonth() + 1)}-${pad2(date.getUTCDate())}`;
}

function diffDays(later: string, earlier: string): number {
  const [ly, lm, ld] = splitDateKey(later);
  const [ey, em, ed] = splitDateKey(earlier);
  return Math.round((Date.UTC(ly, lm - 1, ld) - Date.UTC(ey, em - 1, ed)) / DAY_MS);
}

/** Days from `today` until `date` (negative when the node has passed). */
export function countdownDays(date: string, today: string): number {
  return diffDays(date, today);
}

export function prepareStatus(countdown: number, leadDays: number): MarketingNodeStatus {
  if (countdown < 0) return "已过";
  if (countdown === 0) return "今天";
  if (countdown <= leadDays) return "准备中";
  return "未开始";
}

export function lunarDayLabel(day: number): string {
  return LUNAR_DAYS[day - 1] ?? String(day);
}

interface LunarDate {
  monthLabel: string;
  day: number;
  leap: boolean;
}

function lunarDateFor(dateKey: string, timezone: string): LunarDate | null {
  const [year, month, day] = splitDateKey(dateKey);
  const noonIso = resolveZonedInstant(year, month, day, 12, 0, timezone);
  const instant = noonIso ? new Date(noonIso) : new Date(Date.UTC(year, month - 1, day, 12));
  if (Number.isNaN(instant.getTime())) return null;
  const parts = lunarFormatter(timezone).formatToParts(instant);
  const monthText = parts.find((part) => part.type === "month")?.value ?? "";
  const dayText = parts.find((part) => part.type === "day")?.value ?? "";
  const lunarDay = Number(dayText);
  if (!monthText || !Number.isInteger(lunarDay) || lunarDay < 1 || lunarDay > 30) return null;
  const leap = monthText.startsWith("闰");
  return { monthLabel: leap ? monthText.slice(1) : monthText, day: lunarDay, leap };
}

function clampLeadDays(value: number | undefined): number {
  if (value === undefined) return DEFAULT_LEAD_DAYS;
  if (!Number.isFinite(value)) return DEFAULT_LEAD_DAYS;
  return Math.min(MAX_LEAD_DAYS, Math.max(0, Math.trunc(value)));
}

function compareNodes(a: MarketingNode, b: MarketingNode): number {
  if (a.date !== b.date) return a.date < b.date ? -1 : 1;
  const kind = KIND_ORDER[a.kind] - KIND_ORDER[b.kind];
  if (kind !== 0) return kind;
  return a.name.localeCompare(b.name, "zh-CN");
}

/**
 * List every marketing node whose local date falls inside `[from, to]`, with
 * its countdown and 未开始/准备中/今天/已过 status derived from `now` in the zone.
 */
export function listUpcomingNodes(input: ListUpcomingNodesInput): ListUpcomingNodesResult {
  const { timezone } = input;
  if (!isValidTimeZone(timezone)) {
    return { ok: false, code: "INVALID_TIMEZONE", message: `无效的时区：${String(timezone)}` };
  }
  const nowDate = input.now === undefined ? new Date() : new Date(input.now);
  if (Number.isNaN(nowDate.getTime())) {
    return { ok: false, code: "INVALID_DATE", message: "now 必须是有效时间" };
  }
  const today = localDateKey(nowDate, timezone);
  if (!today) {
    return { ok: false, code: "INVALID_DATE", message: "无法解析当前本地日期" };
  }
  const from = input.from === undefined ? today : normalizeDateKey(input.from);
  const to = input.to === undefined ? addDaysToDateKey(today, 365) : normalizeDateKey(input.to);
  if (!from || !to) {
    return { ok: false, code: "INVALID_RANGE", message: "日期范围必须是 YYYY-MM-DD" };
  }
  const rangeDays = diffDays(to, from);
  if (rangeDays < 0) {
    return { ok: false, code: "INVALID_RANGE", message: "起始日期不能晚于结束日期" };
  }
  if (rangeDays > MAX_RANGE_DAYS) {
    return { ok: false, code: "INVALID_RANGE", message: `日期范围不能超过 ${MAX_RANGE_DAYS} 天` };
  }
  const leadDays = clampLeadDays(input.leadDays);
  const nodes: MarketingNode[] = [];
  for (let offset = 0; offset <= rangeDays; offset += 1) {
    const dateKey = addDaysToDateKey(from, offset);
    const [, month, day] = splitDateKey(dateKey);
    const idSuffix = `${dateKey}:`;
    for (const festival of FESTIVAL_INDEX.get(`${month}-${day}`) ?? []) {
      nodes.push({
        id: `festival:${idSuffix}${festival.name}`,
        name: festival.name,
        kind: "festival",
        date: dateKey,
        month,
        day,
        leadDays,
      });
    }
    for (const name of SOLAR_TERM_INDEX.get(`${month}-${day}`) ?? []) {
      nodes.push({
        id: `solar-term:${idSuffix}${name}`,
        name,
        kind: "solar-term",
        date: dateKey,
        month,
        day,
        leadDays,
      });
    }
    const lunar = lunarDateFor(dateKey, timezone);
    if (lunar && !lunar.leap) {
      const festivals = LUNAR_INDEX.get(`${lunar.monthLabel}-${lunar.day}`) ?? [];
      for (const festival of festivals) {
        nodes.push({
          id: `lunar:${idSuffix}${festival.name}`,
          name: festival.name,
          kind: "lunar",
          date: dateKey,
          month,
          day,
          leadDays,
          lunar: `${festival.monthLabel}${lunarDayLabel(festival.day)}`,
        });
      }
    }
  }
  const views = nodes
    .map((node): MarketingNodeView => {
      const countdown = countdownDays(node.date, today);
      return {
        ...node,
        countdownDays: countdown,
        status: prepareStatus(countdown, node.leadDays),
        targetDate: addDaysToDateKey(node.date, -node.leadDays),
      };
    })
    .sort(compareNodes);
  return { ok: true, timezone, today, from, to, nodes: views };
}
