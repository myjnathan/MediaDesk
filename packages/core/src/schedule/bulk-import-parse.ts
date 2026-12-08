// Parsing and normalization for the local bulk scheduler. Accepts either a
// Markdown pipe table or RFC 4180 CSV, maps friendly column aliases onto the
// canonical columns, and turns platform/date/time cells into validated values.
// Purely local: nothing here schedules, pushes or publishes.
import { parseBulkCsv } from "../studio/bulk-create.ts";
import { DRAFT_TARGETS } from "../studio/draft-first.ts";
import type { DraftTargetPlatform } from "../studio/draft-first.ts";

export const BULK_COLUMNS = [
  { key: "date", label: "日期" },
  { key: "time", label: "时间" },
  { key: "platform", label: "平台" },
  { key: "title", label: "标题" },
  { key: "body", label: "正文" },
  { key: "category", label: "分类" },
  { key: "tags", label: "标签" },
  { key: "cover", label: "封面" },
  { key: "externalId", label: "外部ID" },
] as const;

export type BulkImportColumnKey = (typeof BULK_COLUMNS)[number]["key"];

export type BulkImportColumnMap = Record<BulkImportColumnKey, string | null>;

export interface BulkTable {
  headers: string[];
  rows: string[][];
}

export interface BulkRow {
  /** 1-based data row number (header excluded). */
  row: number;
  values: Record<BulkImportColumnKey, string>;
}

export type BulkImportErrorCode = "INVALID_CSV" | "BULK_MISSING_COLUMN";

export const BULK_MAX_TEXT = 200_000;

export class BulkImportError extends Error {
  readonly code: BulkImportErrorCode;
  readonly detail: string;

  constructor(code: BulkImportErrorCode, message: string) {
    super(`BulkImportError: ${code}: ${message}`);
    this.name = "BulkImportError";
    this.code = code;
    this.detail = message;
  }
}

const ALIASES: Record<BulkImportColumnKey, readonly string[]> = {
  date: ["日期", "date", "日", "day", "发布日期", "publish date"],
  time: ["时间", "time", "时刻", "发布时间", "publish time"],
  platform: ["平台", "platform", "渠道", "channel"],
  title: ["标题", "title", "题目", "name", "主题"],
  body: ["正文", "body", "内容", "content", "markdown"],
  category: ["分类", "category", "类别", "栏目"],
  tags: ["标签", "tags", "tag"],
  cover: ["封面", "cover", "封面图", "cover image"],
  externalId: ["外部id", "externalid", "external id", "id", "外部编号", "编号"],
};

function normalizeToken(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, "");
}

function splitTableRow(line: string): string[] {
  let trimmed = line.trim();
  if (trimmed.startsWith("|")) trimmed = trimmed.slice(1);
  if (trimmed.endsWith("|")) trimmed = trimmed.slice(0, -1);
  return trimmed.split("|").map((cell) => cell.trim());
}

const MARKDOWN_SEPARATOR = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)+\|?\s*$/;

function parseMarkdownTable(text: string): BulkTable | null {
  const lines = text.split(/\r?\n/);
  const separatorIndex = lines.findIndex((line) => MARKDOWN_SEPARATOR.test(line));
  if (separatorIndex <= 0) return null;
  const headers = splitTableRow(lines[separatorIndex - 1]!);
  if (headers.every((header) => header.length === 0)) return null;
  const rows: string[][] = [];
  for (let index = separatorIndex + 1; index < lines.length; index += 1) {
    const line = lines[index]!;
    if (line.trim().length === 0) continue;
    if (!line.includes("|")) break;
    rows.push(splitTableRow(line));
  }
  if (rows.length === 0) {
    throw new BulkImportError("INVALID_CSV", "表格没有数据行");
  }
  return { headers, rows };
}

/** Parse a Markdown pipe table or CSV. Throws BulkImportError on malformed input. */
export function parseBulkTable(text: string): BulkTable {
  if (typeof text !== "string" || text.trim().length === 0) {
    throw new BulkImportError("INVALID_CSV", "内容为空");
  }
  if (text.length > BULK_MAX_TEXT) {
    throw new BulkImportError("INVALID_CSV", `内容超过 ${BULK_MAX_TEXT} 字符上限`);
  }
  const markdown = parseMarkdownTable(text);
  if (markdown) return markdown;
  const parsed = parseBulkCsv(text);
  if (!parsed.ok) throw new BulkImportError("INVALID_CSV", parsed.message);
  if (parsed.rows.length === 0) {
    throw new BulkImportError("INVALID_CSV", "表格没有数据行");
  }
  return { headers: parsed.headers, rows: parsed.rows };
}

/** Best-effort mapping from canonical columns to the table's header names. */
export function detectColumnMap(headers: readonly string[]): BulkImportColumnMap {
  const normalized = headers.map((header) => normalizeToken(header));
  const map = {} as BulkImportColumnMap;
  for (const { key } of BULK_COLUMNS) {
    const aliases = ALIASES[key].map((alias) => normalizeToken(alias));
    const index = normalized.findIndex((header) => aliases.includes(header));
    map[key] = index >= 0 ? headers[index]!.trim() : null;
  }
  return map;
}

/** Project each table row onto the canonical columns using the header mapping. */
export function toBulkRows(
  headers: readonly string[],
  rows: readonly (readonly string[])[],
  map: BulkImportColumnMap,
): BulkRow[] {
  const indices = new Map<BulkImportColumnKey, number>();
  for (const { key } of BULK_COLUMNS) {
    indices.set(key, map[key] === null ? -1 : headers.indexOf(map[key]!));
  }
  return rows.map((row, position) => {
    const values = {} as Record<BulkImportColumnKey, string>;
    for (const { key } of BULK_COLUMNS) {
      const index = indices.get(key)!;
      values[key] = index >= 0 ? (row[index] ?? "").trim() : "";
    }
    return { row: position + 1, values };
  });
}

const PLATFORM_ALIASES: Record<DraftTargetPlatform, readonly string[]> = {
  "wechat-mp": ["公众号", "微信公众号", "微信公众平台", "公众平台", "微信", "wechat", "wechat-mp", "wechatmp"],
  xiaohongshu: ["小红书", "红书", "xiaohongshu", "xhs", "red", "rednote"],
  douyin: ["抖音", "douyin", "dy", "tiktok"],
  "wechat-channels": ["视频号", "微信视频号", "wechat-channels", "channels", "wechat channels"],
  sspai: ["少数派", "sspai"],
  woshipm: ["人人都是产品经理", "产品经理", "woshipm"],
  uisdc: ["优设", "优设网", "uisdc"],
  x: ["x", "推特", "twitter", "x(twitter)", "x.com"],
};

export function resolvePlatformAlias(raw: string): DraftTargetPlatform | null {
  const value = normalizeToken(raw);
  if (value.length === 0) return null;
  for (const platform of DRAFT_TARGETS) {
    if (normalizeToken(platform) === value) return platform;
    if (PLATFORM_ALIASES[platform].some((alias) => normalizeToken(alias) === value)) return platform;
  }
  return null;
}

export interface BulkDateParts {
  year: number;
  month: number;
  day: number;
}

const DATE_PATTERNS = [
  /^(\d{4})-(\d{1,2})-(\d{1,2})$/,
  /^(\d{4})\/(\d{1,2})\/(\d{1,2})$/,
  /^(\d{4})年(\d{1,2})月(\d{1,2})日$/,
];

/** Parse YYYY-MM-DD / YYYY/MM/DD / YYYY年MM月DD日 as a real calendar date. */
export function parseBulkDate(raw: string): BulkDateParts | null {
  const value = raw.trim();
  for (const pattern of DATE_PATTERNS) {
    const match = value.match(pattern);
    if (!match) continue;
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    if (month < 1 || month > 12 || day < 1 || day > 31) return null;
    const check = new Date(Date.UTC(year, month - 1, day));
    if (
      check.getUTCFullYear() !== year ||
      check.getUTCMonth() !== month - 1 ||
      check.getUTCDate() !== day
    ) {
      return null;
    }
    return { year, month, day };
  }
  return null;
}

export interface BulkTimeParts {
  hour: number;
  minute: number;
}

const TIME_PATTERN = /^(\d{1,2}):(\d{2})$/;

/** Parse H:MM / HH:MM (24-hour) into hour and minute. */
export function parseBulkTime(raw: string): BulkTimeParts | null {
  const match = raw.trim().match(TIME_PATTERN);
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour > 23 || minute > 59) return null;
  return { hour, minute };
}

export function normalizeBulkTitle(title: string): string {
  return title.trim().replace(/\s+/g, " ").toLowerCase();
}

export function splitBulkTags(raw: string): string[] {
  return raw
    .split(/[,，;；、|]+/)
    .map((tag) => tag.trim())
    .filter((tag) => tag.length > 0);
}
