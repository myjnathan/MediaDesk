// CSV-driven bulk card generation (Canva Bulk Create model). Pure and local:
// a spreadsheet row becomes one deterministic card spec, and the same input
// always produces byte-identical HTML and ZIP output. Nothing here uploads,
// pushes, schedules or publishes.
import { renderBlockListHtml } from "./card-renderer.ts";
import { countChars, escapeHtml, parseMarkdown } from "./markdown.ts";
import { slugifyFileName } from "./export.ts";
import { fitQuoteText } from "./quote-card.ts";
import { STUDIO_TOKEN_NAMES, type StudioTheme, type TokenMap } from "./tokens.ts";
import { createZipArchive } from "./zip.ts";

export const BULK_RATIOS = {
  "3:4": { width: 1080, height: 1440, label: "小红书 3:4" },
  "1:1": { width: 1080, height: 1080, label: "方形 1:1" },
  "4:5": { width: 1080, height: 1350, label: "竖版 4:5" },
  "9:16": { width: 1080, height: 1920, label: "长图 9:16" },
} as const;

export type BulkRatio = keyof typeof BULK_RATIOS;

export const BULK_MAX_ROWS = 200;
export const BULK_MANIFEST_NAME = "manifest.json";

// The fixed DOS timestamp keeps the archive byte-identical across runs.
const BULK_ZIP_DATE = new Date(2000, 0, 1, 0, 0, 0);

export const BULK_COLUMN_FIELDS = [
  { key: "title", label: "标题", required: true },
  { key: "body", label: "正文", required: true },
  { key: "byline", label: "署名", required: false },
] as const;

export type BulkColumnField = (typeof BULK_COLUMN_FIELDS)[number]["key"];

export interface BulkColumnMap {
  title: string;
  body: string;
  byline?: string;
}

export type BulkErrorCode =
  | "INVALID_CSV"
  | "BULK_MISSING_COLUMN"
  | "BULK_ROW_LIMIT"
  | "INVALID_BULK_OPTIONS";

export interface BulkCsvTable {
  headers: string[];
  rows: string[][];
}

export type BulkCsvResult =
  | ({ ok: true } & BulkCsvTable)
  | { ok: false; code: "INVALID_CSV"; message: string };

export interface BulkCardSpec {
  index: number;
  row: number;
  title: string;
  body: string;
  byline: string;
  width: number;
  height: number;
  fileName: string;
}

export interface BulkManifestRow {
  row: number;
  title: string;
  body: string;
  byline: string;
  file: string;
}

export interface BulkManifest {
  version: 1;
  ratio: BulkRatio;
  width: number;
  height: number;
  count: number;
  rows: BulkManifestRow[];
}

export interface BulkBuildInput {
  csv: string;
  map: BulkColumnMap;
  ratio: BulkRatio;
  maxRows?: number;
}

export type BulkBuildResult =
  | {
      ok: true;
      headers: string[];
      cards: BulkCardSpec[];
      manifest: BulkManifest;
    }
  | { ok: false; code: BulkErrorCode; message: string };

export interface BulkRenderOptions {
  theme: StudioTheme;
  tokens: TokenMap;
}

export interface BulkRenderedCard {
  spec: BulkCardSpec;
  png: Uint8Array;
}

function csvError(message: string): BulkCsvResult {
  return { ok: false, code: "INVALID_CSV", message };
}

export function parseBulkCsv(input: string): BulkCsvResult {
  if (typeof input !== "string") return csvError("csv input must be a string");
  const text = input.charCodeAt(0) === 0xfeff ? input.slice(1) : input;
  const records: string[][] = [];
  let record: string[] = [];
  let field = "";
  let inQuotes = false;
  let quoteClosed = false;
  let index = 0;

  while (index < text.length) {
    const char = text[index]!;
    if (inQuotes) {
      if (char === '"') {
        if (text[index + 1] === '"') {
          field += '"';
          index += 2;
          continue;
        }
        inQuotes = false;
        quoteClosed = true;
        index += 1;
        continue;
      }
      // Quoted fields may contain embedded newlines; normalise CRLF to LF.
      if (char === "\r") {
        field += "\n";
        index += text[index + 1] === "\n" ? 2 : 1;
        continue;
      }
      field += char;
      index += 1;
      continue;
    }
    if (quoteClosed && char !== "," && char !== "\r" && char !== "\n") {
      return csvError("unexpected character after closing quote");
    }
    if (char === '"') {
      if (field.length > 0) return csvError("unexpected quote in unquoted field");
      inQuotes = true;
      index += 1;
      continue;
    }
    if (char === ",") {
      record.push(field);
      field = "";
      quoteClosed = false;
      index += 1;
      continue;
    }
    if (char === "\r" || char === "\n") {
      record.push(field);
      records.push(record);
      record = [];
      field = "";
      quoteClosed = false;
      index += text[index] === "\r" && text[index + 1] === "\n" ? 2 : 1;
      continue;
    }
    field += char;
    index += 1;
  }

  if (inQuotes) return csvError("unbalanced quote");
  if (field.length > 0 || record.length > 0) {
    record.push(field);
    records.push(record);
  }

  const cleaned = records.filter((row) => !(row.length === 1 && row[0] === ""));
  if (cleaned.length === 0) return csvError("csv has no rows");
  const headers = cleaned[0]!.map((header) => header.trim());
  if (headers.every((header) => header.length === 0)) return csvError("csv has no header row");
  return { ok: true, headers, rows: cleaned.slice(1) };
}

function isBlankRow(row: string[]): boolean {
  return row.every((cell) => cell.trim().length === 0);
}

function cell(row: string[], index: number): string {
  return index >= 0 && index < row.length ? (row[index] ?? "") : "";
}

function uniqueFileNames(titles: string[]): string[] {
  const used = new Set<string>();
  return titles.map((title, index) => {
    const base = slugifyFileName(title, `card-${index + 1}`);
    let suffix = 1;
    let name = `${base}.png`;
    while (used.has(name)) {
      suffix += 1;
      name = `${base}-${suffix}.png`;
    }
    used.add(name);
    return name;
  });
}

function buildError(code: BulkErrorCode, message: string): BulkBuildResult {
  return { ok: false, code, message };
}

export function buildBulkCards(input: BulkBuildInput): BulkBuildResult {
  if (!Object.hasOwn(BULK_RATIOS, input.ratio)) {
    return buildError("INVALID_BULK_OPTIONS", `unknown ratio: ${String(input.ratio)}`);
  }
  const parsed = parseBulkCsv(input.csv);
  if (!parsed.ok) return buildError(parsed.code, parsed.message);

  const { headers } = parsed;
  const titleIndex = headers.indexOf(input.map.title);
  const bodyIndex = headers.indexOf(input.map.body);
  const bylineName = typeof input.map.byline === "string" ? input.map.byline : "";
  const bylineIndex = bylineName.length > 0 ? headers.indexOf(bylineName) : -1;
  if (titleIndex < 0 || bodyIndex < 0 || (bylineName.length > 0 && bylineIndex < 0)) {
    return buildError("BULK_MISSING_COLUMN", "a mapped column is missing from the CSV header");
  }

  const rows = parsed.rows.filter((row) => !isBlankRow(row));
  const limit = input.maxRows ?? BULK_MAX_ROWS;
  if (rows.length === 0) return buildError("BULK_ROW_LIMIT", "the table has no data rows");
  if (rows.length > limit) {
    return buildError("BULK_ROW_LIMIT", `the table has ${rows.length} rows; the limit is ${limit}`);
  }

  const spec = BULK_RATIOS[input.ratio];
  const titles = rows.map((row) => cell(row, titleIndex).trim());
  const fileNames = uniqueFileNames(titles);
  const cards: BulkCardSpec[] = rows.map((row, index) => ({
    index,
    row: index + 1,
    title: titles[index]!,
    body: cell(row, bodyIndex).trim(),
    byline: bylineIndex >= 0 ? cell(row, bylineIndex).trim() : "",
    width: spec.width,
    height: spec.height,
    fileName: fileNames[index]!,
  }));
  const manifest: BulkManifest = {
    version: 1,
    ratio: input.ratio,
    width: spec.width,
    height: spec.height,
    count: cards.length,
    rows: cards.map((card) => ({
      row: card.row,
      title: card.title,
      body: card.body,
      byline: card.byline,
      file: card.fileName,
    })),
  };
  return { ok: true, headers, cards, manifest };
}

function serializeBulkManifest(manifest: BulkManifest): Uint8Array {
  return new TextEncoder().encode(`${JSON.stringify(manifest, null, 2)}\n`);
}

// The manifest is always the last entry, so PNGs keep stable row order.
export function buildBulkZip(
  cards: BulkRenderedCard[],
  manifest: BulkManifest,
): Uint8Array {
  const entries = cards.map((card) => ({
    name: card.spec.fileName,
    data: card.png,
    date: BULK_ZIP_DATE,
  }));
  entries.push({
    name: BULK_MANIFEST_NAME,
    data: serializeBulkManifest(manifest),
    date: BULK_ZIP_DATE,
  });
  return createZipArchive(entries);
}

function tokenDeclaration(tokens: TokenMap): string {
  const declarations: string[] = [];
  for (const name of STUDIO_TOKEN_NAMES) {
    const value = tokens[name];
    if (typeof value === "string" && value.length > 0) declarations.push(`${name}: ${value};`);
  }
  return `:root { ${declarations.join(" ")} }`;
}

// CJK-aware auto-fit: size the body down as the character count grows so a
// long cell still stays inside the card without any measurement clock.
export function fitBodyFontSize(charCount: number, contentWidth: number, contentHeight: number): number {
  const area = Math.max(1, contentWidth * contentHeight);
  const estimate = Math.sqrt(area / Math.max(1, charCount * 1.7));
  return Math.min(40, Math.max(22, Math.round(estimate)));
}

export function renderBulkCardHtml(spec: BulkCardSpec, options: BulkRenderOptions): string {
  const px = (value: number): string => `${value}px`;
  const padding = 88;
  const contentWidth = spec.width - padding * 2;
  const titleFit = fitQuoteText({
    text: spec.title.length > 0 ? spec.title : "未命名",
    width: contentWidth,
    height: 260,
    maxFontSize: 76,
    minFontSize: 34,
    lineHeightRatio: 1.25,
    maxLines: 3,
  });
  const bodyFont = fitBodyFontSize(
    countChars(spec.body),
    contentWidth,
    spec.height - (padding * 2 + 300 + 80),
  );
  const bodyHtml =
    spec.body.length > 0 ? renderBlockListHtml(parseMarkdown(spec.body)) : "";
  const titleText = titleFit.lines.map((line) => escapeHtml(line)).join("\n");
  const byline =
    spec.byline.length > 0
      ? [`<footer class="bulk-byline">— ${escapeHtml(spec.byline)}</footer>`]
      : [];

  return [
    "<!doctype html>",
    '<html lang="zh-CN">',
    "<head>",
    '<meta charset="utf-8" />',
    '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; img-src data:" />',
    "<style>",
    tokenDeclaration(options.tokens),
    "* { box-sizing: border-box; }",
    "html, body { margin: 0; padding: 0; }",
    `body { width: ${px(spec.width)}; height: ${px(spec.height)}; overflow: hidden;`,
    "  background: var(--studio-bg); color: var(--studio-fg);",
    '  font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Segoe UI", "Microsoft YaHei", sans-serif; }',
    `.bulk-card { display: flex; flex-direction: column; gap: ${px(24)}; width: ${px(spec.width)};`,
    `  height: ${px(spec.height)}; padding: ${px(padding)}; overflow: hidden; }`,
    `.bulk-title { margin: 0; color: var(--studio-title); font-weight: 700; white-space: pre-wrap; }`,
    `.bulk-body { flex: 1 1 auto; overflow: hidden; }`,
    `.bulk-body .card-heading { margin: 0 0 ${px(10)}; color: var(--studio-accent); font-size: var(--bulk-font); line-height: 1.25; }`,
    `.bulk-body .card-paragraph { margin: 0 0 ${px(12)}; font-size: var(--bulk-font); line-height: 1.55; white-space: pre-wrap; }`,
    `.bulk-body .card-list { margin: 0 0 ${px(12)}; padding-left: ${px(44)}; font-size: var(--bulk-font); line-height: 1.55; }`,
    `.bulk-body .card-quote { margin: 0 0 ${px(12)}; padding: ${px(18)} ${px(24)}; border-left: ${px(6)} solid var(--studio-accent);`,
    `  background: var(--studio-quote-bg); color: var(--studio-muted); font-size: var(--bulk-font); line-height: 1.5; }`,
    `.bulk-body .card-code { margin: 0 0 ${px(12)}; padding: ${px(20)} ${px(24)}; background: var(--studio-code-bg); font-size: var(--bulk-font); line-height: 1.45; }`,
    `.bulk-body .card-divider { border: none; border-top: ${px(2)} solid var(--studio-rule); margin: ${px(10)} 0; }`,
    `.bulk-byline { margin-top: auto; color: var(--studio-muted); font-size: ${px(30)}; }`,
    "</style>",
    "</head>",
    `<body class="studio-theme-${options.theme}">`,
    `<main class="bulk-card" data-row="${spec.row}" data-file="${escapeHtml(spec.fileName)}"`,
    `  data-width="${spec.width}" data-height="${spec.height}" data-title="${escapeHtml(spec.title)}">`,
    `<h1 class="bulk-title" style="font-size: ${px(titleFit.fontSize)}; line-height: ${px(titleFit.lineHeight)};">${titleText}</h1>`,
    `<div class="bulk-body" style="--bulk-font: ${px(bodyFont)};">${bodyHtml}</div>`,
    ...byline,
    "</main>",
    "</body>",
    "</html>",
  ].join("\n");
}
