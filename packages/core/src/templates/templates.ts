// Draft template variable expansion. Borrows the shape of Obsidian's Templates
// core plugin: a saved snippet is expanded with {{title}}, {{date}}, {{time}},
// {{weekday}}, {{platform}}, {{selection}} and a cursor marker, with a small
// local Moment-style date-token subset for custom date formats. Everything here
// is pure and deterministic for a fixed clock and IANA timezone: no dependency,
// no network and no DOM. It only produces text; it never schedules, pushes or
// publishes a draft.

export const DEFAULT_TEMPLATE_TIMEZONE = "Asia/Shanghai";
export const MAX_TEMPLATE_BODY = 20000;
export const MAX_TEMPLATE_NAME = 200;
export const MAX_TEMPLATE_DESCRIPTION = 2000;

const WEEKDAYS = ["星期日", "星期一", "星期二", "星期三", "星期四", "星期五", "星期六"];
const TOKEN = /\{\{([^{}]*)\}\}/g;
const DATE_TOKEN = /dddd|ddd|YYYY|YY|MM|M|DD|D|HH|H|mm|m|ss|s/g;

export type TemplateResolveErrorCode = "INVALID_PAYLOAD";

export interface ResolveTemplateInput {
  template: string;
  variables?: Record<string, unknown>;
  now: Date | number | string;
  timeZone?: string;
}

export type TemplateResolveResult =
  | {
      ok: true;
      text: string;
      unknownVariables: string[];
      cursorOffset: number | null;
      timeZone: string;
    }
  | { ok: false; code: TemplateResolveErrorCode; message: string };

interface ZonedParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  weekday: number;
}

function toDate(value: Date | number | string): Date | null {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  if (typeof value === "number") {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? null : date;
  }
  if (typeof value === "string") {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? null : date;
  }
  return null;
}

// Reads the wall-clock fields of an instant in a named IANA zone. Intl throws a
// RangeError for an unknown zone, which becomes a structured failure upstream.
function zonedParts(now: Date, timeZone: string): ZonedParts | null {
  let parts: Intl.DateTimeFormatPart[];
  try {
    parts = new Intl.DateTimeFormat("en-US", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
      weekday: "short",
    }).formatToParts(now);
  } catch {
    return null;
  }
  const fields: Record<string, string> = {};
  for (const part of parts) {
    if (part.type !== "literal") fields[part.type] = part.value;
  }
  const year = Number(fields.year);
  const month = Number(fields.month);
  const day = Number(fields.day);
  const hour = Number(fields.hour);
  const minute = Number(fields.minute);
  const second = Number(fields.second);
  if (![year, month, day, hour, minute, second].every(Number.isFinite)) return null;
  // The weekday follows the zoned calendar date, so a DST shift that crosses
  // midnight (or skips an hour) still reports the correct local day.
  const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  return { year, month, day, hour, minute, second, weekday };
}

function pad(value: number, width = 2): string {
  return String(value).padStart(width, "0");
}

function formatPattern(parts: ZonedParts, pattern: string): string {
  return pattern.replace(DATE_TOKEN, (token) => {
    switch (token) {
      case "YYYY":
        return pad(parts.year, 4);
      case "YY":
        return pad(parts.year % 100);
      case "MM":
        return pad(parts.month);
      case "M":
        return String(parts.month);
      case "DD":
        return pad(parts.day);
      case "D":
        return String(parts.day);
      case "HH":
        return pad(parts.hour);
      case "H":
        return String(parts.hour);
      case "mm":
        return pad(parts.minute);
      case "m":
        return String(parts.minute);
      case "ss":
        return pad(parts.second);
      case "s":
        return String(parts.second);
      case "dddd":
        return WEEKDAYS[parts.weekday]!;
      case "ddd":
        return WEEKDAYS[parts.weekday]!.slice(-2);
      default:
        return token;
    }
  });
}

function invalid(message: string): { ok: false; code: TemplateResolveErrorCode; message: string } {
  return { ok: false, code: "INVALID_PAYLOAD", message };
}

function readVariable(
  variables: Record<string, unknown>,
  name: string,
): string {
  const value = variables[name];
  return typeof value === "string" ? value : "";
}

export function resolveTemplate(input: ResolveTemplateInput): TemplateResolveResult {
  if (typeof input.template !== "string") return invalid("template must be a string");
  if (input.template.length > MAX_TEMPLATE_BODY) {
    return invalid(`template exceeds ${MAX_TEMPLATE_BODY} characters`);
  }
  if (input.variables !== undefined && (typeof input.variables !== "object" || input.variables === null || Array.isArray(input.variables))) {
    return invalid("variables must be an object of strings");
  }
  const variables = input.variables ?? {};
  for (const [name, value] of Object.entries(variables)) {
    if (value !== undefined && typeof value !== "string") {
      return invalid(`variable ${name} must be a string`);
    }
  }
  const now = toDate(input.now);
  if (!now) return invalid("now must be a valid date");
  const timeZone =
    typeof input.timeZone === "string" && input.timeZone.trim().length > 0
      ? input.timeZone.trim()
      : DEFAULT_TEMPLATE_TIMEZONE;
  const parts = zonedParts(now, timeZone);
  if (!parts) return invalid(`unknown time zone: ${timeZone}`);

  const unknownVariables: string[] = [];
  const seenUnknown = new Set<string>();
  let text = "";
  let cursorOffset: number | null = null;
  let lastIndex = 0;
  TOKEN.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = TOKEN.exec(input.template)) !== null) {
    text += input.template.slice(lastIndex, match.index);
    lastIndex = match.index + match[0].length;
    const raw = match[1] ?? "";
    const name = raw.trim();
    if (name === "cursor") {
      if (cursorOffset === null) cursorOffset = text.length;
      continue;
    }
    if (name === "title") {
      text += readVariable(variables, "title");
      continue;
    }
    if (name === "platform") {
      text += readVariable(variables, "platform");
      continue;
    }
    if (name === "selection") {
      text += readVariable(variables, "selection");
      continue;
    }
    if (name === "weekday") {
      text += WEEKDAYS[parts.weekday]!;
      continue;
    }
    if (name === "date") {
      text += formatPattern(parts, "YYYY-MM-DD");
      continue;
    }
    if (name === "time") {
      text += formatPattern(parts, "HH:mm");
      continue;
    }
    if (name.startsWith("date:")) {
      text += formatPattern(parts, name.slice("date:".length));
      continue;
    }
    // An unknown token is left byte for byte and reported once, so the preview
    // can warn about it instead of silently swallowing it.
    text += match[0];
    if (name.length > 0 && !seenUnknown.has(name)) {
      seenUnknown.add(name);
      unknownVariables.push(name);
    }
  }
  text += input.template.slice(lastIndex);
  return { ok: true, text, unknownVariables, cursorOffset, timeZone };
}
