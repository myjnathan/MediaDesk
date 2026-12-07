// 互动组件 (WeChat interactive blocks). Deterministic, script-free HTML: a
// scroll-snap 滑动图集 plus inline SVG/SMIL 点击展开 and 点击弹窗 cards whose
// colours resolve only from StudioTheme tokens and whose text is escaped.
// The composer validates/persists drafts per draft elsewhere; compileWechatHtml
// appends renderInteractiveBlocks after the body.
import { escapeHtml } from "./markdown.ts";
import type { StudioTheme, TokenMap } from "./tokens.ts";

export const INTERACTIVE_MIN_SLIDES = 2;
export const INTERACTIVE_MAX_SLIDES = 9;
export const INTERACTIVE_MAX_BLOCKS = 6;
const INTERACTIVE_CAPTION_MAX = 80;
const INTERACTIVE_TITLE_MAX = 60;
const INTERACTIVE_BODY_MAX = 400;
const INTERACTIVE_PADDING_BOUNDS = { min: 0, max: 48 } as const;
const INTERACTIVE_RADIUS_BOUNDS = { min: 0, max: 32 } as const;
export const INTERACTIVE_DEFAULT_PADDING = 16;
export const INTERACTIVE_DEFAULT_RADIUS = 12;

export type InteractiveKind = "gallery" | "reveal" | "popup";

export interface InteractiveSlideDraft {
  assetId: string;
  caption?: string;
}

export interface InteractiveGalleryDraft {
  kind: "gallery";
  slides: InteractiveSlideDraft[];
  padding?: number;
  radius?: number;
}

export interface InteractiveTextDraft {
  kind: "reveal" | "popup";
  title: string;
  body: string;
}

export type WechatInteractiveDraft = InteractiveGalleryDraft | InteractiveTextDraft;

export interface InteractiveResolvedSlide {
  assetId?: string;
  src: string;
  alt?: string;
  caption?: string;
}

export interface InteractiveGalleryBlock {
  kind: "gallery";
  slides: InteractiveResolvedSlide[];
  padding: number;
  radius: number;
}

export interface InteractiveTextBlock {
  kind: "reveal" | "popup";
  title: string;
  body: string;
}

export type WechatInteractiveBlock = InteractiveGalleryBlock | InteractiveTextBlock;

export type InteractiveBuildResult =
  | { ok: true; drafts: WechatInteractiveDraft[] }
  | { ok: false; code: "INTERACTIVE_INVALID_BLOCK"; message: string };

function invalid(message: string): InteractiveBuildResult {
  return { ok: false, code: "INTERACTIVE_INVALID_BLOCK", message };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function clampInt(
  value: unknown,
  bounds: { min: number; max: number },
  fallback: number,
): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.min(bounds.max, Math.max(bounds.min, Math.round(value)));
}

function clampText(value: string, max: number): string {
  const trimmed = value.trim();
  return trimmed.length > max ? trimmed.slice(0, max) : trimmed;
}

function readGallery(
  item: Record<string, unknown>,
  index: number,
): InteractiveBuildResult {
  if (!Array.isArray(item.slides)) {
    return invalid(`block ${index} slides must be an array`);
  }
  if (
    item.slides.length < INTERACTIVE_MIN_SLIDES ||
    item.slides.length > INTERACTIVE_MAX_SLIDES
  ) {
    return invalid(
      `block ${index} needs between ${INTERACTIVE_MIN_SLIDES} and ${INTERACTIVE_MAX_SLIDES} slides`,
    );
  }
  const slides: InteractiveSlideDraft[] = [];
  for (const [slideIndex, value] of item.slides.entries()) {
    if (!isRecord(value)) return invalid(`block ${index} slide ${slideIndex} must be an object`);
    if (typeof value.assetId !== "string" || value.assetId.trim().length === 0) {
      return invalid(`block ${index} slide ${slideIndex} needs an assetId`);
    }
    const slide: InteractiveSlideDraft = { assetId: value.assetId.trim() };
    if (value.caption !== undefined) {
      if (typeof value.caption !== "string") {
        return invalid(`block ${index} slide ${slideIndex} caption must be a string`);
      }
      const caption = clampText(value.caption, INTERACTIVE_CAPTION_MAX);
      if (caption.length > 0) slide.caption = caption;
    }
    slides.push(slide);
  }
  return {
    ok: true,
    drafts: [
      {
        kind: "gallery",
        slides,
        padding: clampInt(item.padding, INTERACTIVE_PADDING_BOUNDS, INTERACTIVE_DEFAULT_PADDING),
        radius: clampInt(item.radius, INTERACTIVE_RADIUS_BOUNDS, INTERACTIVE_DEFAULT_RADIUS),
      },
    ],
  };
}

function readText(
  item: Record<string, unknown>,
  index: number,
  kind: "reveal" | "popup",
): InteractiveBuildResult {
  if (typeof item.title !== "string") return invalid(`block ${index} title must be a string`);
  const title = clampText(item.title, INTERACTIVE_TITLE_MAX);
  if (title.length === 0) return invalid(`block ${index} title must not be empty`);
  if (typeof item.body !== "string") return invalid(`block ${index} body must be a string`);
  const body = clampText(item.body, INTERACTIVE_BODY_MAX);
  if (body.length === 0) return invalid(`block ${index} body must not be empty`);
  return { ok: true, drafts: [{ kind, title, body }] };
}

/** Validate and clamp a composer payload. Gallery slide counts are enforced,
 *  captions/titles/bodies are trimmed and truncated, and padding/radius are
 *  clamped into the documented bounds instead of rejected. */
export function buildInteractiveBlocks(value: unknown): InteractiveBuildResult {
  if (!Array.isArray(value)) return invalid("blocks must be an array");
  if (value.length > INTERACTIVE_MAX_BLOCKS) {
    return invalid(`blocks must contain at most ${INTERACTIVE_MAX_BLOCKS} entries`);
  }
  const drafts: WechatInteractiveDraft[] = [];
  for (const [index, item] of value.entries()) {
    if (!isRecord(item)) return invalid(`block ${index} must be an object`);
    if (item.kind === "gallery") {
      const result = readGallery(item, index);
      if (!result.ok) return result;
      drafts.push(...result.drafts);
    } else if (item.kind === "reveal" || item.kind === "popup") {
      const result = readText(item, index, item.kind);
      if (!result.ok) return result;
      drafts.push(...result.drafts);
    } else {
      return invalid(`block ${index} has an unknown kind`);
    }
  }
  return { ok: true, drafts };
}

function px(value: number): string {
  return `${Math.round(value * 100) / 100}px`;
}

/** Colours are inlined as concrete StudioTheme token values (never `var(...)`
 *  or a `<style>`/`:root` block) so pasted WeChat HTML stays correct after
 *  WeChat strips stylesheets. */
function tokenValue(tokens: TokenMap, name: string): string {
  const value = tokens[name];
  return escapeHtml(typeof value === "string" ? value : "");
}

function renderGallery(
  block: InteractiveGalleryBlock,
  index: number,
  tokens: TokenMap,
): string {
  const radius = px(block.radius);
  const muted = tokenValue(tokens, "--studio-muted");
  const accent = tokenValue(tokens, "--studio-accent");
  const slides = block.slides.map((slide, slideIndex) => {
    const caption = slide.caption?.trim() ?? "";
    const alt = slide.alt?.trim();
    return [
      `<figure class="interactive-slide" data-slide="${slideIndex}" style="flex:0 0 100%;margin:0;scroll-snap-align:start;">`,
      `<img class="interactive-image" src="${escapeHtml(slide.src)}" alt="${escapeHtml(alt && alt.length > 0 ? alt : caption.length > 0 ? caption : "图 " + (slideIndex + 1))}" style="display:block;width:100%;height:auto;border-radius:${radius};" />`,
      caption.length > 0
        ? `<figcaption style="margin-top:6px;font-size:13px;line-height:1.5;text-align:center;color:${muted};">${escapeHtml(caption)}</figcaption>`
        : "",
      "</figure>",
    ].join("");
  });
  const dots = block.slides.map(
    (_slide, dotIndex) =>
      `<span class="interactive-dot" data-index="${dotIndex}" style="width:6px;height:6px;border-radius:3px;background:${accent};opacity:${dotIndex === 0 ? "1" : "0.35"};"></span>`,
  );
  return [
    `<div class="interactive-block" data-interactive="slide-gallery" data-block="${index}" data-slides="${block.slides.length}" data-padding="${block.padding}" data-radius="${block.radius}" style="padding:${px(block.padding)};">`,
    `<div class="interactive-track" style="display:flex;overflow-x:auto;scroll-snap-type:x mandatory;gap:8px;border-radius:${radius};">`,
    ...slides,
    "</div>",
    `<div class="interactive-dots" style="display:flex;justify-content:center;gap:6px;margin-top:8px;">`,
    ...dots,
    "</div>",
    "</div>",
  ].join("");
}

function renderSmil(
  block: InteractiveTextBlock,
  index: number,
  dataKind: "click-reveal" | "tap-popup",
  hint: string,
  tokens: TokenMap,
): string {
  const fg = tokenValue(tokens, "--studio-fg");
  const bg = tokenValue(tokens, "--studio-bg");
  const rule = tokenValue(tokens, "--studio-rule");
  const quote = tokenValue(tokens, "--studio-quote-bg");
  const title = tokenValue(tokens, "--studio-title");
  const accent = tokenValue(tokens, "--studio-accent");
  const lines = block.body
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
  const bodyTop = block.kind === "popup" ? 96 : 76;
  const height = Math.max(180, bodyTop + lines.length * 24 + 8);
  const bodyText = lines
    .map(
      (line, lineIndex) =>
        `<text x="32" y="${bodyTop + lineIndex * 24}" font-size="15" fill="${fg}">${escapeHtml(line)}</text>`,
    )
    .join("");
  const card =
    block.kind === "popup"
      ? [
          `<rect x="20" y="64" width="560" height="${height - 84}" rx="8" fill="${bg}" stroke="${rule}" />`,
        ]
      : [];
  return [
    `<div class="interactive-block" data-interactive="${dataKind}" data-block="${index}">`,
    `<svg xmlns="http://www.w3.org/2000/svg" class="interactive-svg" viewBox="0 0 600 ${height}" role="img" aria-label="${escapeHtml(block.title)}" style="display:block;width:100%;height:auto;">`,
    `<rect x="0" y="0" width="600" height="${height}" rx="12" fill="${quote}" stroke="${rule}" />`,
    ...card,
    `<text x="24" y="40" font-size="20" font-weight="600" fill="${title}">${escapeHtml(block.title)}</text>`,
    `<rect x="24" y="56" width="552" height="1" fill="${rule}" />`,
    `<g class="interactive-body" opacity="0">`,
    `<set attributeName="opacity" to="1" begin="click" dur="0.2s" fill="freeze" />`,
    bodyText,
    "</g>",
    `<text class="interactive-hint" x="576" y="${height - 14}" text-anchor="end" font-size="13" fill="${accent}">${hint}</text>`,
    "</svg>",
    "</div>",
  ].join("\n");
}

export interface RenderInteractiveOptions {
  theme: StudioTheme;
  tokens: TokenMap;
}

/** Render the interactive section appended after the WeChat body. Returns an
 *  empty string for no blocks so callers can append unconditionally. */
export function renderInteractiveBlocks(
  blocks: WechatInteractiveBlock[],
  options: RenderInteractiveOptions,
): string {
  if (!Array.isArray(blocks) || blocks.length === 0) return "";
  const parts: string[] = [
    `<section class="wechat-interactive studio-theme-${options.theme}" data-interactive-count="${blocks.length}">`,
  ];
  for (const [index, block] of blocks.entries()) {
    if (block.kind === "gallery") {
      parts.push(renderGallery(block, index, options.tokens));
    } else if (block.kind === "reveal") {
      parts.push(renderSmil(block, index, "click-reveal", "点击展开", options.tokens));
    } else {
      parts.push(renderSmil(block, index, "tap-popup", "点击查看", options.tokens));
    }
  }
  parts.push("</section>");
  return parts.join("\n");
}
