// Selection-based "金句" share cards. Pure, deterministic layout: text wrapping
// and font auto-fit depend only on the input bytes, never on a canvas or the
// clock, so the renderer and the PNG capture always agree. All colors come from
// the studio token map; this module introduces none of its own.
import { escapeHtml } from "./markdown.ts";
import {
  STUDIO_TOKEN_NAMES,
  STUDIO_THEMES,
  type StudioTheme,
  type TokenMap,
} from "./tokens.ts";

export const QUOTE_CARD_RATIOS = {
  square: { width: 1080, height: 1080, label: "方形 1:1" },
  xhs: { width: 1080, height: 1440, label: "小红书 3:4" },
  portrait: { width: 1080, height: 1350, label: "竖版 4:5" },
  story: { width: 1080, height: 1920, label: "长图 9:16" },
  link: { width: 1200, height: 630, label: "链接 1.91:1" },
} as const;

export type QuoteCardRatio = keyof typeof QUOTE_CARD_RATIOS;

export const QUOTE_CARD_ALIGNS = ["left", "center", "right"] as const;
export type QuoteCardAlign = (typeof QUOTE_CARD_ALIGNS)[number];

export const QUOTE_CARD_PADDING_BOUNDS = { min: 48, max: 200 } as const;
export const QUOTE_CARD_PADDING_PRESETS = {
  compact: 56,
  regular: 96,
  roomy: 140,
} as const;
export const QUOTE_CARD_DEFAULT_PADDING = QUOTE_CARD_PADDING_PRESETS.regular;

export type QuoteCardErrorCode = "QUOTE_CARD_INVALID_OPTION" | "QUOTE_CARD_EMPTY_TEXT";

export interface QuoteCardOptions {
  text: string;
  ratio: QuoteCardRatio;
  theme: StudioTheme;
  align: QuoteCardAlign;
  padding?: number;
  author?: string;
  source?: string;
}

export interface QuoteCard {
  text: string;
  ratio: QuoteCardRatio;
  theme: StudioTheme;
  align: QuoteCardAlign;
  padding: number;
  width: number;
  height: number;
  contentWidth: number;
  contentHeight: number;
  fontSize: number;
  lineHeight: number;
  lines: string[];
  lineCount: number;
  truncated: boolean;
  author: string;
  source: string;
  attribution: string;
}

export type QuoteCardBuildResult =
  | { ok: true; card: QuoteCard }
  | { ok: false; code: QuoteCardErrorCode; message: string };

export interface FitQuoteTextInput {
  text: string;
  width: number;
  height: number;
  maxFontSize: number;
  minFontSize: number;
  lineHeightRatio?: number;
  maxLines?: number;
}

export interface FitQuoteTextResult {
  fontSize: number;
  lineHeight: number;
  lines: string[];
  lineCount: number;
  truncated: boolean;
}

const DEFAULT_LINE_HEIGHT_RATIO = 1.4;
const ATTRIBUTION_RESERVE = 72;
const MIN_FONT_FLOOR = 24;

function isQuoteCardRatio(value: unknown): value is QuoteCardRatio {
  return typeof value === "string" && Object.hasOwn(QUOTE_CARD_RATIOS, value);
}

function isQuoteCardAlign(value: unknown): value is QuoteCardAlign {
  return typeof value === "string" && (QUOTE_CARD_ALIGNS as readonly string[]).includes(value);
}

function clampQuoteCardPadding(value: number): number {
  if (!Number.isFinite(value)) return QUOTE_CARD_DEFAULT_PADDING;
  const rounded = Math.round(value);
  return Math.min(QUOTE_CARD_PADDING_BOUNDS.max, Math.max(QUOTE_CARD_PADDING_BOUNDS.min, rounded));
}

function formatQuoteAttribution(input: { author?: string; source?: string }): string {
  const author = typeof input.author === "string" ? input.author.trim() : "";
  const source = typeof input.source === "string" ? input.source.trim() : "";
  const parts: string[] = [];
  if (author.length > 0) parts.push(author);
  if (source.length > 0) parts.push(`《${source}》`);
  return parts.length > 0 ? `— ${parts.join(" · ")}` : "";
}

// Full-width CJK, kana, hangul and CJK punctuation break between characters.
function isCjk(char: string): boolean {
  const code = char.codePointAt(0) ?? 0;
  return (
    (code >= 0x1100 && code <= 0x11ff) ||
    (code >= 0x2e80 && code <= 0x303f) ||
    (code >= 0x3040 && code <= 0x33ff) ||
    (code >= 0x3400 && code <= 0x4dbf) ||
    (code >= 0x4e00 && code <= 0x9fff) ||
    (code >= 0xac00 && code <= 0xd7a3) ||
    (code >= 0xf900 && code <= 0xfaff) ||
    (code >= 0xfe30 && code <= 0xfe4f) ||
    (code >= 0xff00 && code <= 0xffef)
  );
}

function charEm(char: string): number {
  if (isCjk(char)) return 1;
  if (char === " ") return 0.28;
  if ("ilI.,:;'!|`".includes(char)) return 0.28;
  if ("mwMW@%".includes(char)) return 0.92;
  if (char >= "A" && char <= "Z") return 0.66;
  if (char >= "0" && char <= "9") return 0.56;
  return 0.55;
}

function textEm(text: string): number {
  let width = 0;
  for (const char of text) width += charEm(char);
  return width;
}

// A Latin word is one atomic token, so it can never be split mid-word; each CJK
// character is its own token, so a line may break between any two of them.
function tokenize(text: string): string[] {
  const tokens: string[] = [];
  let latin = "";
  const flush = (): void => {
    if (latin.length > 0) {
      tokens.push(latin);
      latin = "";
    }
  };
  for (const char of text) {
    if (char === "\n") {
      flush();
      tokens.push("\n");
    } else if (/\s/u.test(char)) {
      flush();
      tokens.push(" ");
    } else if (isCjk(char)) {
      flush();
      tokens.push(char);
    } else {
      latin += char;
    }
  }
  flush();
  return tokens;
}

function wrapTokens(tokens: readonly string[], fontSize: number, maxWidth: number): string[] {
  const lines: string[] = [];
  let current = "";
  let width = 0;
  const flush = (): void => {
    lines.push(current.replace(/\s+$/u, ""));
    current = "";
    width = 0;
  };
  for (const token of tokens) {
    if (token === "\n") {
      flush();
      continue;
    }
    const tokenWidth = textEm(token) * fontSize;
    if (token === " ") {
      if (current.length === 0) continue;
      current += " ";
      width += tokenWidth;
      continue;
    }
    if (current.length > 0 && width + tokenWidth > maxWidth) flush();
    current += token;
    width += tokenWidth;
  }
  if (current.length > 0 || lines.length === 0) flush();
  return lines;
}

function ellipsize(line: string): string {
  return `${line.replace(/[\s…]+$/u, "")}…`;
}

export function fitQuoteText(input: FitQuoteTextInput): FitQuoteTextResult {
  const ratio = input.lineHeightRatio ?? DEFAULT_LINE_HEIGHT_RATIO;
  const maxFont = Math.max(1, Math.floor(input.maxFontSize));
  const minFont = Math.max(1, Math.min(Math.floor(input.minFontSize), maxFont));
  const lineLimit = input.maxLines && input.maxLines > 0 ? input.maxLines : Number.POSITIVE_INFINITY;
  const tokens = tokenize(input.text);

  for (let size = maxFont; size >= minFont; size -= 1) {
    const lineHeight = Math.round(size * ratio);
    const allowed = Math.min(Math.max(1, Math.floor(input.height / lineHeight)), lineLimit);
    const lines = wrapTokens(tokens, size, input.width);
    if (lines.length <= allowed) {
      return { fontSize: size, lineHeight, lines, lineCount: lines.length, truncated: false };
    }
  }

  const lineHeight = Math.round(minFont * ratio);
  const allowed = Math.min(Math.max(1, Math.floor(input.height / lineHeight)), lineLimit);
  const wrapped = wrapTokens(tokens, minFont, input.width);
  const keep = Number.isFinite(allowed) ? Math.max(1, Math.floor(allowed)) : wrapped.length;
  const truncated = wrapped.length > keep;
  const lines = truncated ? wrapped.slice(0, keep) : wrapped;
  if (truncated && lines.length > 0) lines[lines.length - 1] = ellipsize(lines[lines.length - 1]!);
  return { fontSize: minFont, lineHeight, lines, lineCount: lines.length, truncated };
}

export function buildQuoteCard(options: QuoteCardOptions): QuoteCardBuildResult {
  const fail = (code: QuoteCardErrorCode, message: string): QuoteCardBuildResult => ({
    ok: false,
    code,
    message,
  });
  if (typeof options.text !== "string") {
    return fail("QUOTE_CARD_INVALID_OPTION", "quote text must be a string");
  }
  if (options.text.trim().length === 0) {
    return fail("QUOTE_CARD_EMPTY_TEXT", "quote text is empty");
  }
  if (!isQuoteCardRatio(options.ratio)) {
    return fail("QUOTE_CARD_INVALID_OPTION", `unknown ratio: ${String(options.ratio)}`);
  }
  if (!(STUDIO_THEMES as readonly string[]).includes(options.theme)) {
    return fail("QUOTE_CARD_INVALID_OPTION", `unknown theme: ${String(options.theme)}`);
  }
  if (!isQuoteCardAlign(options.align)) {
    return fail("QUOTE_CARD_INVALID_OPTION", `unknown align: ${String(options.align)}`);
  }
  if (options.padding !== undefined && typeof options.padding !== "number") {
    return fail("QUOTE_CARD_INVALID_OPTION", "padding must be a number");
  }
  if (options.author !== undefined && typeof options.author !== "string") {
    return fail("QUOTE_CARD_INVALID_OPTION", "author must be a string");
  }
  if (options.source !== undefined && typeof options.source !== "string") {
    return fail("QUOTE_CARD_INVALID_OPTION", "source must be a string");
  }

  const preset = QUOTE_CARD_RATIOS[options.ratio];
  const padding = clampQuoteCardPadding(options.padding ?? QUOTE_CARD_DEFAULT_PADDING);
  const attribution = formatQuoteAttribution({ author: options.author, source: options.source });
  const width = preset.width;
  const height = preset.height;
  const contentWidth = width - padding * 2;
  const contentHeight = height - padding * 2 - (attribution.length > 0 ? ATTRIBUTION_RESERVE : 0);
  const maxFontSize = Math.min(120, Math.max(40, Math.round(Math.min(contentWidth, contentHeight) / 7)));
  const fit = fitQuoteText({
    text: options.text,
    width: contentWidth,
    height: contentHeight,
    maxFontSize,
    minFontSize: MIN_FONT_FLOOR,
  });

  return {
    ok: true,
    card: {
      text: options.text,
      ratio: options.ratio,
      theme: options.theme,
      align: options.align,
      padding,
      width,
      height,
      contentWidth,
      contentHeight,
      fontSize: fit.fontSize,
      lineHeight: fit.lineHeight,
      lines: fit.lines,
      lineCount: fit.lineCount,
      truncated: fit.truncated,
      author: typeof options.author === "string" ? options.author.trim() : "",
      source: typeof options.source === "string" ? options.source.trim() : "",
      attribution,
    },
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

function quoteMarkPosition(align: QuoteCardAlign, padding: number): string {
  const top = `${Math.round(padding * 0.35)}px`;
  if (align === "right") return `top: ${top}; right: ${padding}px;`;
  if (align === "center") return `top: ${top}; left: 50%; transform: translateX(-50%);`;
  return `top: ${top}; left: ${padding}px;`;
}

export interface RenderQuoteCardOptions {
  theme: StudioTheme;
  tokens: TokenMap;
  fonts?: { title?: string; body?: string };
}

const QUOTE_CARD_BODY_FONT =
  '-apple-system, BlinkMacSystemFont, "PingFang SC", "Segoe UI", "Microsoft YaHei", sans-serif';

export function renderQuoteCardHtml(card: QuoteCard, options: RenderQuoteCardOptions): string {
  const px = (value: number): string => `${value}px`;
  const bodyFont = options.fonts?.body ?? QUOTE_CARD_BODY_FONT;
  const text = card.lines.map((line) => escapeHtml(line)).join("\n");
  const attribution =
    card.attribution.length > 0
      ? [
          `<footer class="quote-card-attribution" data-attribution="${escapeHtml(card.attribution)}">` +
            `${escapeHtml(card.attribution)}</footer>`,
        ]
      : [];

  return [
    "<!doctype html>",
    '<html lang="zh-CN">',
    "<head>",
    '<meta charset="utf-8" />',
    '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; img-src data:" />',
    "<style>",
    tokenDeclarations(options.tokens),
    "* { box-sizing: border-box; }",
    "html, body { margin: 0; padding: 0; }",
    `body { width: ${px(card.width)}; height: ${px(card.height)}; overflow: hidden;`,
    "  background: var(--studio-bg); color: var(--studio-fg);",
    '  font-family: ' + bodyFont + '; }',
    `.quote-card { position: relative; width: ${px(card.width)}; height: ${px(card.height)}; overflow: hidden;`,
    `  padding: ${px(card.padding)}; display: flex; flex-direction: column; justify-content: center; }`,
    `.quote-card-mark { position: absolute; ${quoteMarkPosition(card.align, card.padding)}`,
    "  color: var(--studio-accent); font-family: Georgia, serif; font-size: 128px; line-height: 1; }",
    `.quote-card-text { margin: 0; color: var(--studio-fg); font-size: ${px(card.fontSize)};`,
    `  line-height: ${px(card.lineHeight)}; text-align: ${card.align}; white-space: pre-wrap; }`,
    `.quote-card-attribution { margin: ${px(28)} 0 0; color: var(--studio-muted);`,
    `  font-size: 34px; line-height: 1.3; text-align: ${card.align}; }`,
    "</style>",
    "</head>",
    `<body class="studio-theme-${card.theme}">`,
    `<main class="quote-card" data-ratio="${card.ratio}" data-align="${card.align}"`,
    `  data-width="${card.width}" data-height="${card.height}" data-truncated="${String(card.truncated)}"`,
    `  data-font-size="${card.fontSize}" data-line-count="${card.lineCount}">`,
    '<span class="quote-card-mark" aria-hidden="true">“</span>',
    `<p class="quote-card-text">${text}</p>`,
    ...attribution,
    "</main>",
    "</body>",
    "</html>",
  ].join("\n");
}
