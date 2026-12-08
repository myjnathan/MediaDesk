// Data chart card model: options, parsing and number formatting. A pure function
// of the input bytes — no clock, no randomness, no network. Series colours are
// blended from the resolved StudioTheme token map at render time, so neither this
// module nor its renderer introduces literal colour constants of its own.
import { parseBulkCsv } from "./bulk-create.ts";
import type { StudioTheme } from "./tokens.ts";

export const CHART_TYPES = ["bar", "horizontal-bar", "line", "pie", "donut"] as const;
export type ChartType = (typeof CHART_TYPES)[number];

export const CHART_TYPE_LABELS: Record<ChartType, string> = {
  bar: "柱状",
  "horizontal-bar": "横向条形",
  line: "折线",
  pie: "饼图",
  donut: "环形",
};

export const CHART_RATIOS = {
  xhs: { width: 1080, height: 1440, label: "小红书 3:4" },
  square: { width: 1080, height: 1080, label: "方形 1:1" },
  wide: { width: 1080, height: 608, label: "16:9" },
} as const;
export type ChartRatio = keyof typeof CHART_RATIOS;

export interface ChartNumberFormat {
  thousands: boolean;
  percent: boolean;
  unit: string;
  decimals: number;
}

const DEFAULT_CHART_FORMAT: ChartNumberFormat = {
  thousands: true,
  percent: false,
  unit: "",
  decimals: 0,
};

export type ChartErrorCode = "CHARTS_INVALID_DATA" | "CHART_EMPTY_DATA" | "CHART_INVALID_OPTION";

export interface ChartCardOptions {
  data: string;
  chartType: ChartType;
  ratio: ChartRatio;
  theme: StudioTheme;
  title?: string;
  subtitle?: string;
  source?: string;
  format?: Partial<ChartNumberFormat>;
}

export interface ChartDatum {
  category: string;
  value: number;
  group: string | null;
}

export interface ChartBar {
  index: number;
  category: string;
  value: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ChartPoint {
  index: number;
  category: string;
  value: number;
  x: number;
  y: number;
}

export interface ChartSlice {
  index: number;
  category: string;
  value: number;
  startAngle: number;
  endAngle: number;
  angle: number;
}

export interface ChartAxis {
  min: number;
  max: number;
  step: number;
  ticks: number[];
  topTick: number;
  zero: number;
}

export interface ChartAxisTick {
  value: number;
  label: string;
  x: number;
  y: number;
}

export interface ChartLegendItem {
  label: string;
  seriesIndex: number;
  x: number;
  y: number;
  row: number;
  width: number;
}

export interface ChartLabel {
  text: string;
  full: string;
  x: number;
  y: number;
}

export interface ChartCard {
  chartType: ChartType;
  ratio: ChartRatio;
  theme: StudioTheme;
  width: number;
  height: number;
  title: string;
  subtitle: string;
  source: string;
  format: ChartNumberFormat;
  data: ChartDatum[];
  total: number;
  plot: { x: number; y: number; width: number; height: number };
  axis: ChartAxis | null;
  axisTicks: ChartAxisTick[];
  bars: ChartBar[];
  points: ChartPoint[];
  slices: ChartSlice[];
  labels: ChartLabel[];
  legend: ChartLegendItem[];
  legendRows: number;
}

export type ChartCardBuildResult =
  | { ok: true; card: ChartCard }
  | { ok: false; code: ChartErrorCode; message: string };

export interface ParsedChartTable {
  headers: string[];
  rows: string[][];
}

export type ChartTableParseResult =
  | { ok: true; table: ParsedChartTable }
  | { ok: false; code: ChartErrorCode; message: string };

const CATEGORY_ALIASES = ["类别", "分类", "名称", "项目", "指标", "category", "name", "label", "item"];
const VALUE_ALIASES = ["数值", "数量", "值", "占比", "value", "amount", "count", "number", "total"];
const GROUP_ALIASES = ["系列", "分组", "组别", "series", "group", "dimension"];

function normalizeHeader(value: string): string {
  return value.trim().toLowerCase();
}

export function findColumn(headers: string[], aliases: readonly string[]): number {
  const normalized = headers.map(normalizeHeader);
  for (const alias of aliases) {
    const index = normalized.indexOf(alias);
    if (index >= 0) return index;
  }
  return -1;
}

function splitMarkdownRow(line: string): string[] {
  const cells = line.split("|");
  if (cells.length > 1 && cells[0]!.trim() === "") cells.shift();
  if (cells.length > 0 && cells[cells.length - 1]!.trim() === "") cells.pop();
  return cells.map((cell) => cell.trim());
}

function isMarkdownSeparator(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed.includes("-")) return false;
  return /^\|?[\s:|-]+\|?$/u.test(trimmed);
}

function parseMarkdownTable(text: string): ParsedChartTable | null {
  const lines = text.split(/\r?\n/u).filter((line) => line.trim().length > 0);
  const tableLines = lines.filter((line) => line.trim().startsWith("|"));
  if (tableLines.length < 2) return null;
  const rows = tableLines.filter((line) => !isMarkdownSeparator(line)).map(splitMarkdownRow);
  if (rows.length < 2) return null;
  const headers = rows[0]!;
  return { headers, rows: rows.slice(1) };
}

function normalizeDelimiter(text: string): string {
  const firstLine = text.split(/\r?\n/u).find((line) => line.trim().length > 0) ?? "";
  if (firstLine.includes("\t") && !firstLine.includes(",")) return text.replace(/\t/gu, ",");
  return text;
}

export function parseChartTable(input: string): ChartTableParseResult {
  if (typeof input !== "string" || input.trim().length === 0) {
    return { ok: false, code: "CHARTS_INVALID_DATA", message: "the table is empty" };
  }
  const markdown = parseMarkdownTable(input);
  if (markdown) return { ok: true, table: markdown };
  const csv = parseBulkCsv(normalizeDelimiter(input));
  if (!csv.ok) return { ok: false, code: "CHARTS_INVALID_DATA", message: csv.message };
  return { ok: true, table: { headers: csv.headers, rows: csv.rows } };
}

export function normalizeFormat(format?: Partial<ChartNumberFormat>): ChartNumberFormat {
  const decimals =
    typeof format?.decimals === "number" && Number.isFinite(format.decimals)
      ? Math.min(4, Math.max(0, Math.round(format.decimals)))
      : DEFAULT_CHART_FORMAT.decimals;
  return {
    thousands: format?.thousands ?? DEFAULT_CHART_FORMAT.thousands,
    percent: format?.percent ?? DEFAULT_CHART_FORMAT.percent,
    unit: typeof format?.unit === "string" ? format.unit.trim() : DEFAULT_CHART_FORMAT.unit,
    decimals,
  };
}

export function formatChartValue(value: number, total: number, format: ChartNumberFormat): string {
  const ratio = format.percent ? (total > 0 ? (value / total) * 100 : 0) : value;
  const fixed = ratio.toFixed(format.decimals);
  const [whole, fraction] = fixed.split(".");
  const grouped =
    format.thousands && !format.percent
      ? (whole ?? "0").replace(/\B(?=(\d{3})+(?!\d))/gu, ",")
      : (whole ?? "0");
  const body = fraction ? `${grouped}.${fraction}` : grouped;
  return format.percent ? `${body}%` : `${body}${format.unit}`;
}

export { CATEGORY_ALIASES, GROUP_ALIASES, VALUE_ALIASES };
