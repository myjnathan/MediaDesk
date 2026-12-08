// WeChat MP cover composer: one spec deterministically renders the paired
// 2.35:1 first-image (1080×460) and 1:1 square (1080×1080) covers. The crop is
// anchored on the focal point and clamped to the source bounds; title fitting
// is CJK-aware and depends only on the input bytes (never the clock or random
// state). Every color is a var(--studio-*) reference resolved by tokens.ts.
import { escapeHtml } from "./markdown.ts";
import { fitQuoteText } from "./quote-card.ts";
import {
  STUDIO_TOKEN_NAMES,
  STUDIO_THEMES,
  type StudioTheme,
  type TokenMap,
} from "./tokens.ts";

export const WECHAT_COVER_RATIOS = {
  hero: { width: 1080, height: 460, label: "首图 2.35:1" },
  square: { width: 1080, height: 1080, label: "方形 1:1" },
} as const;

export type WechatCoverRatio = keyof typeof WECHAT_COVER_RATIOS;

export const COVER_ALIGNS = ["left", "center", "right"] as const;
export type CoverAlign = (typeof COVER_ALIGNS)[number];

// Documented clamps. Hero titles cap at 96 and square titles at 128, so every
// fitted font size stays inside these global bounds.
export const COVER_TITLE_FONT_BOUNDS = { min: 40, max: 128 } as const;
export const COVER_SUBTITLE_FONT_BOUNDS = { min: 24, max: 56 } as const;
export const COVER_SCRIM_BOUNDS = { min: 0, max: 0.85 } as const;
export const COVER_DEFAULT_SCRIM = 0.45;
const COVER_FOCUS_BOUNDS = { min: 0, max: 1 } as const;

export type CoverErrorCode = "COVER_INVALID_OPTION";

export interface CoverFocus {
  x: number;
  y: number;
}

export interface CoverSourceImage {
  dataUrl: string;
  width: number;
  height: number;
}

export interface WechatCoverOptions {
  title: string;
  subtitle?: string;
  align: CoverAlign;
  theme: StudioTheme;
  scrimStrength?: number;
  focus: CoverFocus;
  image?: CoverSourceImage;
}

export interface CoverTextFit {
  fontSize: number;
  lineHeight: number;
  lines: string[];
  lineCount: number;
  truncated: boolean;
}

export interface CoverCrop {
  x: number;
  y: number;
  width: number;
  height: number;
  scale: number;
  scaledWidth: number;
  scaledHeight: number;
}

export interface CoverRatioSpec {
  ratio: WechatCoverRatio;
  label: string;
  width: number;
  height: number;
  padding: number;
  title: CoverTextFit;
  subtitle: CoverTextFit | null;
  crop: CoverCrop | null;
}

export interface WechatCover {
  title: string;
  subtitle: string;
  align: CoverAlign;
  theme: StudioTheme;
  scrimStrength: number;
  focus: CoverFocus;
  source: CoverSourceImage | null;
  ratios: Record<WechatCoverRatio, CoverRatioSpec>;
}

export type WechatCoverBuildResult =
  | { ok: true; cover: WechatCover }
  | { ok: false; code: CoverErrorCode; message: string };

interface RatioLayout {
  padding: number;
  titleMax: number;
  titleMin: number;
  titleMaxLines: number;
  subtitleMax: number;
  subtitleMin: number;
}

const RATIO_LAYOUT: Record<WechatCoverRatio, RatioLayout> = {
  hero: {
    padding: 64,
    titleMax: 96,
    titleMin: 40,
    titleMaxLines: 2,
    subtitleMax: 44,
    subtitleMin: 24,
  },
  square: {
    padding: 96,
    titleMax: 128,
    titleMin: 48,
    titleMaxLines: 4,
    subtitleMax: 56,
    subtitleMin: 28,
  },
};

const SUBTITLE_GAP = 18;
const RATIO_KEYS = Object.keys(WECHAT_COVER_RATIOS) as WechatCoverRatio[];

export function coverRatioOrder(): WechatCoverRatio[] {
  return [...RATIO_KEYS];
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function isCoverAlign(value: unknown): value is CoverAlign {
  return typeof value === "string" && (COVER_ALIGNS as readonly string[]).includes(value);
}

function isCoverRatio(value: unknown): value is WechatCoverRatio {
  return typeof value === "string" && Object.hasOwn(WECHAT_COVER_RATIOS, value);
}

function readFocus(value: unknown): CoverFocus | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  if (typeof record.x !== "number" || !Number.isFinite(record.x)) return null;
  if (typeof record.y !== "number" || !Number.isFinite(record.y)) return null;
  return {
    x: clamp(record.x, COVER_FOCUS_BOUNDS.min, COVER_FOCUS_BOUNDS.max),
    y: clamp(record.y, COVER_FOCUS_BOUNDS.min, COVER_FOCUS_BOUNDS.max),
  };
}

function readSource(value: unknown): CoverSourceImage | null | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  if (typeof record.dataUrl !== "string" || record.dataUrl.length === 0) return null;
  if (typeof record.width !== "number" || !Number.isFinite(record.width) || record.width <= 0) {
    return null;
  }
  if (typeof record.height !== "number" || !Number.isFinite(record.height) || record.height <= 0) {
    return null;
  }
  return { dataUrl: record.dataUrl, width: record.width, height: record.height };
}

function fitText(
  text: string,
  width: number,
  height: number,
  maxFontSize: number,
  minFontSize: number,
  maxLines: number,
): CoverTextFit {
  const fit = fitQuoteText({
    text,
    width,
    height,
    maxFontSize,
    minFontSize,
    maxLines,
  });
  return {
    fontSize: fit.fontSize,
    lineHeight: fit.lineHeight,
    lines: fit.lines,
    lineCount: fit.lineCount,
    truncated: fit.truncated,
  };
}

export function computeCrop(
  sourceWidth: number,
  sourceHeight: number,
  targetWidth: number,
  targetHeight: number,
  focus: CoverFocus,
): CoverCrop {
  // "cover" scale: the smaller crop axis exactly fills the target.
  const scale = Math.max(targetWidth / sourceWidth, targetHeight / sourceHeight);
  const cropWidth = Math.min(sourceWidth, targetWidth / scale);
  const cropHeight = Math.min(sourceHeight, targetHeight / scale);
  const focalX = focus.x * sourceWidth;
  const focalY = focus.y * sourceHeight;
  const x = clamp(focalX - cropWidth / 2, 0, Math.max(0, sourceWidth - cropWidth));
  const y = clamp(focalY - cropHeight / 2, 0, Math.max(0, sourceHeight - cropHeight));
  return {
    x,
    y,
    width: cropWidth,
    height: cropHeight,
    scale,
    scaledWidth: sourceWidth * scale,
    scaledHeight: sourceHeight * scale,
  };
}

export function buildWechatCover(options: WechatCoverOptions): WechatCoverBuildResult {
  const fail = (message: string): WechatCoverBuildResult => ({
    ok: false,
    code: "COVER_INVALID_OPTION",
    message,
  });
  if (typeof options.title !== "string") return fail("title must be a string");
  if (options.title.trim().length === 0) return fail("title is empty");
  if (options.subtitle !== undefined && typeof options.subtitle !== "string") {
    return fail("subtitle must be a string");
  }
  if (!isCoverAlign(options.align)) return fail(`unknown align: ${String(options.align)}`);
  if (!(STUDIO_THEMES as readonly string[]).includes(options.theme)) {
    return fail(`unknown theme: ${String(options.theme)}`);
  }
  const focus = readFocus(options.focus);
  if (!focus) return fail("focus must be an object with finite x and y");
  let scrim = COVER_DEFAULT_SCRIM;
  if (options.scrimStrength !== undefined) {
    if (typeof options.scrimStrength !== "number" || !Number.isFinite(options.scrimStrength)) {
      return fail("scrimStrength must be a finite number");
    }
    scrim = clamp(options.scrimStrength, COVER_SCRIM_BOUNDS.min, COVER_SCRIM_BOUNDS.max);
  }
  const source = readSource(options.image);
  if (source === null) return fail("image must carry a data URL and positive dimensions");

  const subtitle = typeof options.subtitle === "string" ? options.subtitle : "";
  const ratios = {} as Record<WechatCoverRatio, CoverRatioSpec>;
  for (const ratio of RATIO_KEYS) {
    if (!isCoverRatio(ratio)) continue;
    const preset = WECHAT_COVER_RATIOS[ratio];
    const layout = RATIO_LAYOUT[ratio];
    const contentWidth = preset.width - layout.padding * 2;
    const contentHeight = preset.height - layout.padding * 2;
    let subtitleFit: CoverTextFit | null = null;
    let titleHeight = contentHeight;
    if (subtitle.length > 0) {
      subtitleFit = fitText(
        subtitle,
        contentWidth,
        contentHeight,
        layout.subtitleMax,
        layout.subtitleMin,
        1,
      );
      titleHeight = Math.max(1, contentHeight - subtitleFit.lineHeight - SUBTITLE_GAP);
    }
    const titleFit = fitText(
      options.title,
      contentWidth,
      titleHeight,
      layout.titleMax,
      layout.titleMin,
      layout.titleMaxLines,
    );
    ratios[ratio] = {
      ratio,
      label: preset.label,
      width: preset.width,
      height: preset.height,
      padding: layout.padding,
      title: titleFit,
      subtitle: subtitleFit,
      crop: source ? computeCrop(source.width, source.height, preset.width, preset.height, focus) : null,
    };
  }

  return {
    ok: true,
    cover: {
      title: options.title,
      subtitle,
      align: options.align,
      theme: options.theme,
      scrimStrength: scrim,
      focus,
      source: source ?? null,
      ratios,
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

export interface RenderWechatCoverOptions {
  theme: StudioTheme;
  tokens: TokenMap;
  fonts?: { title?: string; body?: string };
}

function px(value: number): string {
  return `${Math.round(value * 100) / 100}px`;
}

export function renderWechatCoverHtml(
  cover: WechatCover,
  ratio: WechatCoverRatio,
  options: RenderWechatCoverOptions,
): string {
  const spec = cover.ratios[ratio];
  const bodyFont =
    options.fonts?.body ??
    '-apple-system, BlinkMacSystemFont, "PingFang SC", "Segoe UI", "Microsoft YaHei", sans-serif';
  const titleFont = options.fonts?.title ?? bodyFont;
  const titleHtml = spec.title.lines.map((line) => escapeHtml(line)).join("\n");
  const subtitleHtml = spec.subtitle
    ? spec.subtitle.lines.map((line) => escapeHtml(line)).join("\n")
    : "";
  const imageBlock = cover.source && spec.crop
    ? [
        '<div class="cover-image">',
        `<img alt="" src="${escapeHtml(cover.source.dataUrl)}" style="` +
          `width: ${px(spec.crop.scaledWidth)}; height: ${px(spec.crop.scaledHeight)}; ` +
          `left: ${px(-spec.crop.x * spec.crop.scale)}; top: ${px(-spec.crop.y * spec.crop.scale)};" />`,
        "</div>",
      ]
    : ['<div class="cover-fallback" aria-hidden="true"></div>'];
  const subtitleBlock = spec.subtitle
    ? [`<p class="cover-subtitle">${subtitleHtml}</p>`]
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
    `body { width: ${px(spec.width)}; height: ${px(spec.height)}; overflow: hidden;`,
    "  background: var(--studio-bg); color: var(--studio-bg);",
    '  font-family: ' + bodyFont + '; }',
    ".wechat-cover { position: relative; width: " + px(spec.width) + "; height: " + px(spec.height) + "; overflow: hidden; }",
    ".cover-fallback { position: absolute; inset: 0;",
    "  background: linear-gradient(135deg, var(--studio-accent) 0%, var(--studio-fg) 100%); }",
    ".cover-image { position: absolute; inset: 0; overflow: hidden; }",
    ".cover-image img { position: absolute; display: block; }",
    `.cover-scrim { position: absolute; inset: 0; background: var(--studio-fg); opacity: ${cover.scrimStrength}; }`,
    ".cover-copy { position: absolute; inset: 0; display: flex; flex-direction: column;",
    `  justify-content: flex-end; padding: ${px(spec.padding)}; text-align: ${cover.align}; }`,
    ".cover-title { margin: 0; color: var(--studio-bg); font-family: " + titleFont + "; font-weight: 700;",
    `  font-size: ${px(spec.title.fontSize)}; line-height: ${px(spec.title.lineHeight)}; white-space: pre-wrap; }`,
    ".cover-subtitle { margin: " + px(SUBTITLE_GAP / 2) + " 0 0; color: var(--studio-bg); opacity: 0.86;",
    `  font-size: ${px(spec.subtitle?.fontSize ?? COVER_SUBTITLE_FONT_BOUNDS.min)}; `,
    `  line-height: ${px(spec.subtitle?.lineHeight ?? COVER_SUBTITLE_FONT_BOUNDS.min)}; white-space: pre-wrap; }`,
    "</style>",
    "</head>",
    `<body class="studio-theme-${cover.theme}">`,
    `<main class="wechat-cover" data-ratio="${ratio}" data-width="${spec.width}" data-height="${spec.height}"`,
    `  data-align="${cover.align}" data-focus-x="${cover.focus.x}" data-focus-y="${cover.focus.y}"`,
    `  data-scrim="${cover.scrimStrength}" data-has-image="${cover.source ? "true" : "false"}"`,
    `  data-truncated="${spec.title.truncated ? "true" : "false"}">`,
    ...imageBlock,
    '<div class="cover-scrim" aria-hidden="true"></div>',
    '<div class="cover-copy">',
    `<h1 class="cover-title">${titleHtml}</h1>`,
    ...subtitleBlock,
    "</div>",
    "</main>",
    "</body>",
    "</html>",
  ].join("\n");
}
