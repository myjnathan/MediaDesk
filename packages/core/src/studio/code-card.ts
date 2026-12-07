// Ray.so-style code snippet cards. Layout is a pure function of the input
// bytes: the tokenizer, monospace advance and line wrapping never consult the
// clock, a canvas or the DOM, so the exact-size preview and the PNG capture
// always agree. Colors come only from the studio token map.
import { escapeHtml } from "./markdown.ts";
import {
  isCodeLanguage,
  splitTokensIntoLogicalLines,
  tokenizeCode,
  type CodeLanguage,
  type CodeToken,
} from "./code-highlight.ts";
import {
  STUDIO_TOKEN_NAMES,
  STUDIO_THEMES,
  type StudioTheme,
  type TokenMap,
} from "./tokens.ts";

export const CODE_CARD_RATIOS = {
  auto: { width: 0, label: "自适应" },
  medium: { width: 1080, label: "1080 宽" },
  wide: { width: 1440, label: "1440 宽" },
} as const;

export type CodeCardRatio = keyof typeof CODE_CARD_RATIOS;

export const CODE_CARD_PADDING_BOUNDS = { min: 16, max: 120 } as const;
export const CODE_CARD_PADDING_PRESETS = {
  compact: 24,
  regular: 48,
  roomy: 80,
} as const;
export const CODE_CARD_DEFAULT_PADDING = CODE_CARD_PADDING_PRESETS.regular;

export const CODE_CARD_FONT_SIZE = 26;
const CODE_CARD_LINE_HEIGHT = 40;

export type CodeCardErrorCode = "CODE_CARD_INVALID_OPTION" | "CODE_CARD_EMPTY_CODE";

export interface CodeCardOptions {
  code: string;
  language: CodeLanguage;
  ratio: CodeCardRatio;
  theme: StudioTheme;
  padding?: number;
  lineNumbers?: boolean;
  filename?: string;
  windowChrome?: boolean;
}

export interface CodeCardLine {
  text: string;
  tokens: { kind: CodeToken["kind"]; text: string }[];
}

export interface CodeCard {
  code: string;
  language: CodeLanguage;
  ratio: CodeCardRatio;
  theme: StudioTheme;
  padding: number;
  lineNumbers: boolean;
  filename: string;
  windowChrome: boolean;
  width: number;
  height: number;
  contentWidth: number;
  fontSize: number;
  lineHeight: number;
  lineCount: number;
  headerHeight: number;
  lines: CodeCardLine[];
}

export type CodeCardBuildResult =
  | { ok: true; card: CodeCard }
  | { ok: false; code: CodeCardErrorCode; message: string };

const FILLED_CHAR_RATIO = 0.6;
const CHROME_HEIGHT = 52;
const GUTTER_GAP = 24;
const MIN_AUTO_CONTENT = 560;
const MAX_AUTO_CONTENT = 1500;

function isCodeCardRatio(value: unknown): value is CodeCardRatio {
  return typeof value === "string" && Object.hasOwn(CODE_CARD_RATIOS, value);
}

function isCjk(codePoint: number): boolean {
  return (
    (codePoint >= 0x1100 && codePoint <= 0x11ff) ||
    (codePoint >= 0x2e80 && codePoint <= 0x303f) ||
    (codePoint >= 0x3040 && codePoint <= 0x33ff) ||
    (codePoint >= 0x3400 && codePoint <= 0x4dbf) ||
    (codePoint >= 0x4e00 && codePoint <= 0x9fff) ||
    (codePoint >= 0xac00 && codePoint <= 0xd7a3) ||
    (codePoint >= 0xf900 && codePoint <= 0xfaff) ||
    (codePoint >= 0xfe30 && codePoint <= 0xfe4f) ||
    (codePoint >= 0xff00 && codePoint <= 0xffef)
  );
}

function codeTextUnits(text: string): number {
  let units = 0;
  for (const char of text) {
    if (char === "\t") units += 4;
    else units += isCjk(char.codePointAt(0) ?? 0) ? 2 : 1;
  }
  return units;
}

function lineText(tokens: readonly CodeToken[]): string {
  return tokens.map((token) => token.text).join("");
}

// Wrap one logical line into visual lines. A token is atomic: when a single
// token is wider than the content box it occupies a line of its own and is
// never cut mid-token.
function wrapLine(tokens: readonly CodeToken[], maxUnits: number): CodeToken[][] {
  const lines: CodeToken[][] = [];
  let current: CodeToken[] = [];
  let units = 0;
  const flush = (): void => {
    while (current.length > 0) {
      const last = current[current.length - 1]!;
      if (last.kind === "plain" && last.text.trim().length === 0) current.pop();
      else break;
    }
    lines.push(current);
    current = [];
    units = 0;
  };
  for (const token of tokens) {
    const tokenUnits = codeTextUnits(token.text);
    if (current.length === 0 && token.kind === "plain" && token.text.trim().length === 0) {
      current.push(token);
      units += tokenUnits;
      continue;
    }
    if (current.length > 0 && units + tokenUnits > maxUnits) {
      flush();
      if (token.kind === "plain" && token.text.trim().length === 0) continue;
    }
    current.push(token);
    units += tokenUnits;
  }
  flush();
  return lines.length > 0 ? lines : [[]];
}

export function buildCodeCard(options: CodeCardOptions): CodeCardBuildResult {
  const fail = (code: CodeCardErrorCode, message: string): CodeCardBuildResult => ({
    ok: false,
    code,
    message,
  });
  if (typeof options.code !== "string") {
    return fail("CODE_CARD_INVALID_OPTION", "code must be a string");
  }
  if (options.code.trim().length === 0) {
    return fail("CODE_CARD_EMPTY_CODE", "code is empty");
  }
  if (!isCodeCardRatio(options.ratio)) {
    return fail("CODE_CARD_INVALID_OPTION", `unknown ratio: ${String(options.ratio)}`);
  }
  if (!(STUDIO_THEMES as readonly string[]).includes(options.theme)) {
    return fail("CODE_CARD_INVALID_OPTION", `unknown theme: ${String(options.theme)}`);
  }
  if (!isCodeLanguage(options.language)) {
    return fail("CODE_CARD_INVALID_OPTION", `unknown language: ${String(options.language)}`);
  }
  if (options.padding !== undefined) {
    if (
      typeof options.padding !== "number" ||
      !Number.isFinite(options.padding) ||
      options.padding < CODE_CARD_PADDING_BOUNDS.min ||
      options.padding > CODE_CARD_PADDING_BOUNDS.max
    ) {
      return fail("CODE_CARD_INVALID_OPTION", "padding is out of bounds");
    }
  }
  if (options.lineNumbers !== undefined && typeof options.lineNumbers !== "boolean") {
    return fail("CODE_CARD_INVALID_OPTION", "lineNumbers must be a boolean");
  }
  if (options.filename !== undefined && typeof options.filename !== "string") {
    return fail("CODE_CARD_INVALID_OPTION", "filename must be a string");
  }
  if (options.windowChrome !== undefined && typeof options.windowChrome !== "boolean") {
    return fail("CODE_CARD_INVALID_OPTION", "windowChrome must be a boolean");
  }

  const padding = options.padding ?? CODE_CARD_DEFAULT_PADDING;
  const lineNumbers = options.lineNumbers === true;
  const filename = typeof options.filename === "string" ? options.filename.trim() : "";
  const windowChrome = options.windowChrome !== false;
  const charWidth = CODE_CARD_FONT_SIZE * FILLED_CHAR_RATIO;
  const logical = splitTokensIntoLogicalLines(tokenizeCode(options.code, options.language));
  const maxDigits = String(Math.max(1, logical.length)).length;
  const gutterWidth = lineNumbers ? Math.round(maxDigits * charWidth) + GUTTER_GAP : 0;

  let width: number;
  let contentWidth: number;
  if (options.ratio === "auto") {
    const naturalUnits = logical.reduce((max, tokens) => Math.max(max, codeTextUnits(lineText(tokens))), 0);
    const natural = Math.round(naturalUnits * charWidth);
    contentWidth = Math.min(MAX_AUTO_CONTENT, Math.max(MIN_AUTO_CONTENT, natural));
    width = contentWidth + gutterWidth + padding * 2;
  } else {
    width = CODE_CARD_RATIOS[options.ratio].width;
    contentWidth = Math.max(charWidth * 20, width - gutterWidth - padding * 2);
  }

  const maxUnits = Math.max(1, Math.floor(contentWidth / charWidth));
  const visual = logical.flatMap((tokens) => wrapLine(tokens, maxUnits));
  const lines: CodeCardLine[] = visual.map((tokens) => ({
    text: lineText(tokens),
    tokens: tokens.map((token) => ({ kind: token.kind, text: token.text })),
  }));
  const lineCount = Math.max(1, lines.length);
  const headerHeight = windowChrome || filename.length > 0 ? CHROME_HEIGHT : 0;
  const height = padding * 2 + headerHeight + lineCount * CODE_CARD_LINE_HEIGHT;

  return {
    ok: true,
    card: {
      code: options.code,
      language: options.language,
      ratio: options.ratio,
      theme: options.theme,
      padding,
      lineNumbers,
      filename,
      windowChrome,
      width,
      height,
      contentWidth,
      fontSize: CODE_CARD_FONT_SIZE,
      lineHeight: CODE_CARD_LINE_HEIGHT,
      lineCount,
      headerHeight,
      lines,
    },
  };
}

const FENCE_ALIASES: Record<string, CodeLanguage> = {
  ts: "ts",
  typescript: "ts",
  js: "js",
  javascript: "js",
  json: "json",
  css: "css",
  html: "html",
  sh: "shell",
  bash: "shell",
  shell: "shell",
  zsh: "shell",
  py: "python",
  python: "python",
  go: "go",
  golang: "go",
};

const DEFAULT_FILENAMES: Record<CodeLanguage, string> = {
  ts: "snippet.ts",
  js: "snippet.js",
  json: "data.json",
  css: "style.css",
  html: "index.html",
  shell: "run.sh",
  python: "main.py",
  go: "main.go",
  plain: "snippet.txt",
};

export interface CodeCardSelection {
  code: string;
  language: CodeLanguage;
  filename: string;
}

export function parseCodeCardSelection(text: string): CodeCardSelection | null {
  if (typeof text !== "string" || text.trim().length === 0) return null;
  const fenced = text.trim().match(/^```([A-Za-z0-9+#._-]*)[^\n]*\n([\s\S]*?)\n?```$/u);
  if (fenced) {
    const language = FENCE_ALIASES[(fenced[1] ?? "").toLowerCase()] ?? "plain";
    return { code: fenced[2] ?? "", language, filename: DEFAULT_FILENAMES[language] };
  }
  return {
    code: text.replace(/\n+$/u, ""),
    language: "plain",
    filename: DEFAULT_FILENAMES.plain,
  };
}

function tokenDeclarations(tokens: TokenMap): string {
  const declarations: string[] = [];
  for (const name of STUDIO_TOKEN_NAMES) {
    const value = tokens[name];
    if (typeof value === "string" && value.length > 0) declarations.push(`${name}: ${value};`);
  }
  return `:root { ${declarations.join(" ")} }`;
}

export interface RenderCodeCardOptions {
  theme: StudioTheme;
  tokens: TokenMap;
}

function renderTokens(tokens: CodeCardLine["tokens"]): string {
  return tokens
    .map((token) => `<span class="code-token code-token-${token.kind}">${escapeHtml(token.text)}</span>`)
    .join("");
}

export function renderCodeCardHtml(card: CodeCard, options: RenderCodeCardOptions): string {
  const px = (value: number): string => `${value}px`;
  const showHeader = card.windowChrome || card.filename.length > 0;
  const chrome = showHeader
    ? [
        '<header class="code-card-chrome">',
        card.windowChrome
          ? '<span class="code-card-dots" aria-hidden="true">' +
            '<span class="code-card-dot code-card-dot--accent"></span>' +
            '<span class="code-card-dot"></span>' +
            '<span class="code-card-dot"></span></span>'
          : "",
        card.filename.length > 0
          ? `<span class="code-card-filename">${escapeHtml(card.filename)}</span>`
          : "",
        "</header>",
      ].join("")
    : "";
  const body = card.lines
    .map((line, index) => {
      const gutter = card.lineNumbers
        ? `<span class="code-card-gutter">${index + 1}</span>`
        : "";
      return `<div class="code-card-line" data-line="${index + 1}">${gutter}` +
        `<span class="code-card-tokens">${renderTokens(line.tokens)}</span></div>`;
    })
    .join("");

  return [
    "<!doctype html>",
    '<html lang="zh-CN">',
    "<head>",
    '<meta charset="utf-8" />',
    '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'" />',
    "<style>",
    tokenDeclarations(options.tokens),
    "* { box-sizing: border-box; }",
    "html, body { margin: 0; padding: 0; }",
    `body { width: ${px(card.width)}; height: ${px(card.height)}; overflow: hidden;`,
    "  background: var(--studio-bg); color: var(--studio-fg); }",
    `.code-card { width: ${px(card.width)}; height: ${px(card.height)}; padding: ${px(card.padding)};`,
    "  background: var(--studio-bg); }",
    ".code-card-window { display: flex; flex-direction: column; width: 100%; height: 100%;",
    "  overflow: hidden; background: var(--studio-code-bg); border-radius: 16px; }",
    `.code-card-chrome { display: flex; align-items: center; gap: 12px; height: ${px(CHROME_HEIGHT)};`,
    "  padding: 0 20px; border-bottom: 1px solid var(--studio-rule); background: var(--studio-code-bg); }",
    ".code-card-dots { display: inline-flex; gap: 8px; }",
    ".code-card-dot { width: 12px; height: 12px; border-radius: 50%; background: var(--studio-rule); }",
    ".code-card-dot--accent { background: var(--studio-accent); }",
    ".code-card-filename { font-family: ui-monospace, \"SF Mono\", Menlo, Monaco, Consolas, monospace;",
    `  font-size: 16px; color: var(--studio-muted); }`,
    `.code-card-body { flex: 1; overflow: hidden; padding: ${px(20)}; background: var(--studio-code-bg); }`,
    ".code-card-code { display: flex; flex-direction: column;",
    "  font-family: ui-monospace, \"SF Mono\", Menlo, Monaco, Consolas, monospace;",
    `  font-size: ${px(card.fontSize)}; line-height: ${px(card.lineHeight)}; color: var(--studio-fg); }`,
    `.code-card-line { display: flex; align-items: baseline; min-height: ${px(card.lineHeight)}; }`,
    `.code-card-gutter { flex: none; margin-right: ${px(GUTTER_GAP)}; text-align: right;`,
    "  color: var(--studio-muted); user-select: none; }",
    ".code-card-tokens { white-space: pre; }",
    ".code-token-keyword { color: var(--studio-accent); }",
    ".code-token-function { color: var(--studio-accent); }",
    ".code-token-string { color: var(--studio-title); }",
    ".code-token-number { color: var(--studio-title); }",
    ".code-token-comment { color: var(--studio-muted); }",
    ".code-token-operator { color: var(--studio-fg); }",
    ".code-token-punctuation { color: var(--studio-muted); }",
    ".code-token-plain { color: var(--studio-fg); }",
    "</style>",
    "</head>",
    `<body class="studio-theme-${card.theme}">`,
    `<main class="code-card" data-ratio="${card.ratio}" data-language="${card.language}"`,
    `  data-width="${card.width}" data-height="${card.height}" data-font-size="${card.fontSize}"`,
    `  data-line-count="${card.lineCount}" data-line-numbers="${String(card.lineNumbers)}">`,
    '<div class="code-card-window">',
    chrome,
    `<div class="code-card-body"><div class="code-card-code">${body}</div></div>`,
    "</div>",
    "</main>",
    "</body>",
    "</html>",
  ].join("\n");
}
