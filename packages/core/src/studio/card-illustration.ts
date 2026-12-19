// Automatic local illustration planning for the first card page. Picks an
// original inline SVG editorial scene from the draft topic only when the
// document has no manual photos and the cover has vertical room left after
// fitting its title and subtitle.

import { renderCardIllustrationSvg } from "./card-illustration-art.ts";

export type CardIllustrationKind =
  | "park-walking"
  | "rainy-cycling"
  | "skydiving"
  | "tech"
  | "generic";

export interface CardCoverIllustration {
  kind: CardIllustrationKind;
  label: string;
  /** Rendered illustration height at 1080×1440, scaled by the page scale. */
  height: number;
}

export interface CoverTypography {
  titleSize: number;
  titleLines: number;
  titleHeight: number;
  subtitleSize: number;
  subtitleLines: number;
  subtitleHeight: number;
}

export interface PlanCardCoverIllustrationInput {
  markdown: string;
  title?: string;
  subtitle?: string;
  hasPhoto: boolean;
}

export const CARD_ILLUSTRATION_LABELS: Record<CardIllustrationKind, string> = {
  "park-walking": "公园散步主题原创编辑插画",
  "rainy-cycling": "雨天骑行主题原创编辑插画",
  skydiving: "高空跳伞主题原创编辑插画",
  tech: "科技与产品主题原创编辑插画",
  generic: "原创几何编辑插画",
};

const SKYDIVE_RE = /跳伞|伞降|自由落体|skydiving|skydive|parachut/i;
const CYCLING_RE = /骑行|骑车|单车|自行车|脚踏车|cycling|cyclist|bicycle|\bbike\b/i;
const PARK_RE = /公园|散步|徒步|步道|遛弯|慢跑|踏青|\bpark\b|walking|stroll|hiking|\btrail\b/i;
const TECH_RE =
  /科技|技术|人工智能|大模型|机器学习|编程|代码|程序|软件|硬件|芯片|算法|数码|互联网|云计算|数据|产品经理|设计系统|机器人|智能|\bai\b|\btech\b|software|programming|coding|developer|computer|device|robot|algorithm|saas|\bapi\b/i;

export function detectCardIllustrationKind(text: string): CardIllustrationKind {
  const source = (typeof text === "string" ? text : "").replace(/\s+/g, " ");
  if (SKYDIVE_RE.test(source)) return "skydiving";
  if (CYCLING_RE.test(source)) return "rainy-cycling";
  if (PARK_RE.test(source)) return "park-walking";
  if (TECH_RE.test(source)) return "tech";
  return "generic";
}

const AVAILABLE_TEXT_WIDTH = 860;
const CARD_HEIGHT_BASE = 1440;
const PAD_TOP = 112;
const PAD_BOTTOM = 88;
const TITLE_GAP = 24;
const SUBTITLE_GAP = 32;
const MIN_ILLUSTRATION_HEIGHT = 360;
const MAX_ILLUSTRATION_HEIGHT = 540;

function widthUnits(text: string): number {
  let units = 0;
  for (const char of text) {
    units += char.charCodeAt(0) > 0x2e7f ? 1 : 0.56;
  }
  return units;
}

function pickSize(units: number, steps: Array<[number, number]>, fallback: number): number {
  for (const [maxUnits, size] of steps) {
    if (units <= maxUnits) return size;
  }
  return fallback;
}

function wrappedLines(text: string | undefined, size: number): number {
  const source = typeof text === "string" ? text.trim() : "";
  if (source.length === 0) return 0;
  const perLine = Math.max(1, Math.floor(AVAILABLE_TEXT_WIDTH / size));
  return source.split("\n").reduce((sum, line) => {
    const units = widthUnits(line.trim());
    return sum + (units > 0 ? Math.ceil(units / perLine) : 1);
  }, 0);
}

export function measureCoverTypography(
  title?: string,
  subtitle?: string,
): CoverTypography {
  const titleUnits = widthUnits(typeof title === "string" ? title.trim() : "");
  const subtitleUnits = widthUnits(typeof subtitle === "string" ? subtitle.trim() : "");
  let titleSize = pickSize(
    titleUnits,
    [
      [16, 84],
      [28, 72],
      [44, 62],
      [64, 54],
      [90, 46],
    ],
    40,
  );
  let subtitleSize = pickSize(
    subtitleUnits,
    [
      [26, 36],
      [52, 32],
      [88, 28],
    ],
    26,
  );

  const measure = (tSize: number, sSize: number) => {
    const tLines = wrappedLines(title, tSize);
    const sLines = wrappedLines(subtitle, sSize);
    return {
      titleLines: tLines,
      titleHeight: tLines * tSize * 1.2,
      subtitleLines: sLines,
      subtitleHeight: sLines * sSize * 1.5,
    };
  };

  let metrics = measure(titleSize, subtitleSize);
  // Keep even very long covers inside the fixed 1080×1440 canvas instead of
  // letting overflow:hidden cut the tail of the title or subtitle off.
  const MAX_COVER_TEXT_HEIGHT = 1180;
  for (let attempt = 0; attempt < 12; attempt += 1) {
    const total = metrics.titleHeight + metrics.subtitleHeight;
    if (total <= MAX_COVER_TEXT_HEIGHT) break;
    if (titleSize <= 28 && subtitleSize <= 20) break;
    titleSize = Math.max(28, Math.floor(titleSize * 0.9));
    subtitleSize = Math.max(20, Math.floor(subtitleSize * 0.9));
    metrics = measure(titleSize, subtitleSize);
  }

  return {
    titleSize,
    titleLines: metrics.titleLines,
    titleHeight: metrics.titleHeight,
    subtitleSize,
    subtitleLines: metrics.subtitleLines,
    subtitleHeight: metrics.subtitleHeight,
  };
}

export function coverVisualHeight(
  title?: string,
  subtitle?: string,
): number | null {
  const typography = measureCoverTypography(title, subtitle);
  const occupied =
    typography.titleHeight +
    (typography.titleHeight > 0 ? TITLE_GAP : 0) +
    typography.subtitleHeight +
    (typography.subtitleHeight > 0 ? SUBTITLE_GAP : 0);
  const remaining = CARD_HEIGHT_BASE - PAD_TOP - PAD_BOTTOM - occupied;
  if (remaining < MIN_ILLUSTRATION_HEIGHT) return null;
  return Math.min(MAX_ILLUSTRATION_HEIGHT, Math.floor(remaining));
}

export function planCardCoverIllustration(
  input: PlanCardCoverIllustrationInput,
): CardCoverIllustration | null {
  if (input.hasPhoto) return null;
  const height = coverVisualHeight(input.title, input.subtitle);
  if (height === null) return null;
  const kind = detectCardIllustrationKind(
    [input.title, input.subtitle, input.markdown].filter(Boolean).join("\n"),
  );
  return { kind, label: CARD_ILLUSTRATION_LABELS[kind], height };
}

export function renderCardIllustration(kind: CardIllustrationKind): string {
  return renderCardIllustrationSvg(kind);
}

const SVG_STROKE_CLASSES = [
  ".ci-s-bg{stroke:var(--studio-bg)}",
  ".ci-s-quote{stroke:var(--studio-quote-bg)}",
  ".ci-s-code{stroke:var(--studio-code-bg)}",
  ".ci-s-fg{stroke:var(--studio-fg)}",
  ".ci-s-muted{stroke:var(--studio-muted)}",
  ".ci-s-accent{stroke:var(--studio-accent)}",
  ".ci-s-rule{stroke:var(--studio-rule)}",
].join("\n");

export const CARD_ILLUSTRATION_CSS = [
  ".ci-bg{fill:var(--studio-bg)}",
  ".ci-quote{fill:var(--studio-quote-bg)}",
  ".ci-code{fill:var(--studio-code-bg)}",
  ".ci-fg{fill:var(--studio-fg)}",
  ".ci-muted{fill:var(--studio-muted)}",
  ".ci-accent{fill:var(--studio-accent)}",
  ".ci-rule{fill:var(--studio-rule)}",
  ".ci-title{fill:var(--studio-title)}",
  SVG_STROKE_CLASSES,
  ".card-title{font-size:var(--card-title-size,84px);overflow-wrap:anywhere;text-wrap:balance;}",
  ".card-subtitle{font-size:var(--card-subtitle-size,36px);overflow-wrap:anywhere;}",
  ".card-cover--illustrated{align-items:stretch;justify-content:center;text-align:left;gap:0;padding:96px 88px 88px;}",
  ".card-cover--illustrated .card-title{margin:0 0 24px;font-size:var(--card-title-size,84px);line-height:1.2;}",
  ".card-cover--illustrated .card-subtitle{margin:0 0 32px;font-size:var(--card-subtitle-size,36px);line-height:1.5;}",
  ".card-illustration{flex:0 0 auto;width:100%;margin:0;border-radius:44px;overflow:hidden;background:var(--studio-quote-bg);box-shadow:inset 0 0 0 2px var(--studio-rule);}",
  ".card-illustration svg{display:block;width:100%;height:100%;}",
].join("\n");
