// 图文拼版 (collage) layout core: a deterministic grid places 2–9 images into
// non-overlapping cells inside a padded canvas. The math never reads the clock
// or random state, so identical inputs produce an identical layout. Per-cell
// cover/contain crops reuse the WeChat cover focal-point math.
import { computeCrop, type CoverCrop, type CoverFocus } from "./cover.ts";
import type { StudioTheme } from "./tokens.ts";

export const COLLAGE_PRESETS = {
  "grid-3x3": { label: "九宫格 3×3", columns: 3, kind: "grid" },
  "grid-2x2": { label: "四宫格 2×2", columns: 2, kind: "grid" },
  "two-column": { label: "双列", columns: 2, kind: "grid" },
  "three-column": { label: "三列", columns: 3, kind: "grid" },
  row: { label: "横排", columns: 0, kind: "row" },
  column: { label: "竖排长图", columns: 1, kind: "column" },
} as const;

export type CollagePreset = keyof typeof COLLAGE_PRESETS;

export const COLLAGE_CANVAS_RATIOS = {
  xhs: { label: "小红书 3:4 · 1080×1440", width: 1080, height: 1440 },
  square: { label: "方形 1:1 · 1080×1080", width: 1080, height: 1080 },
  auto: { label: "自适应长图", width: 1080, height: 0 },
} as const;

export type CollageCanvasRatio = keyof typeof COLLAGE_CANVAS_RATIOS;

export const COLLAGE_GUTTER_BOUNDS = { min: 0, max: 80 } as const;
export const COLLAGE_PADDING_BOUNDS = { min: 0, max: 120 } as const;
export const COLLAGE_DEFAULT_GUTTER = 16;
export const COLLAGE_DEFAULT_PADDING = 24;
export const COLLAGE_MIN_IMAGES = 2;
export const COLLAGE_MAX_IMAGES = 9;

const COLLAGE_FITS = ["cover", "contain"] as const;
export type CollageFit = (typeof COLLAGE_FITS)[number];

export type CollageFocus = CoverFocus;

export type CollageErrorCode = "COLLAGE_INVALID_OPTION";

export interface CollageRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface CollageLayoutInput {
  images: number;
  preset: CollagePreset;
  canvasRatio: CollageCanvasRatio;
  gutter?: number;
  padding?: number;
}

export interface CollageLayout {
  images: number;
  preset: CollagePreset;
  canvasRatio: CollageCanvasRatio;
  width: number;
  height: number;
  gutter: number;
  padding: number;
  columns: number;
  rows: number;
  cells: CollageRect[];
}

export type CollageLayoutResult =
  | { ok: true; layout: CollageLayout }
  | { ok: false; code: CollageErrorCode; message: string };

export interface CollageImageSource {
  dataUrl: string;
  width: number;
  height: number;
  fit?: CollageFit;
  focus?: CollageFocus;
  caption?: string;
}

export interface CollageCrop extends CoverCrop {
  offsetX: number;
  offsetY: number;
}

export interface CollageCell extends CollageRect {
  index: number;
  fit: CollageFit;
  focus: CollageFocus;
  caption: string;
  crop: CollageCrop;
  source: CollageImageSource;
}

export interface Collage {
  width: number;
  height: number;
  preset: CollagePreset;
  canvasRatio: CollageCanvasRatio;
  gutter: number;
  padding: number;
  columns: number;
  rows: number;
  theme: StudioTheme;
  cells: CollageCell[];
}

export interface CollageBuildOptions extends Omit<CollageLayoutInput, "images"> {
  images: CollageImageSource[];
  theme: StudioTheme;
}

export type CollageBuildResult =
  | { ok: true; collage: Collage }
  | { ok: false; code: CollageErrorCode; message: string };

const FOCUS_BOUNDS = { min: 0, max: 1 } as const;
const DEFAULT_FOCUS: CollageFocus = { x: 0.5, y: 0.5 };

function fail(message: string): { ok: false; code: CollageErrorCode; message: string } {
  return { ok: false, code: "COLLAGE_INVALID_OPTION", message };
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function isCollagePreset(value: unknown): value is CollagePreset {
  return typeof value === "string" && Object.hasOwn(COLLAGE_PRESETS, value);
}

function isCollageCanvasRatio(value: unknown): value is CollageCanvasRatio {
  return typeof value === "string" && Object.hasOwn(COLLAGE_CANVAS_RATIOS, value);
}

function isCollageFit(value: unknown): value is CollageFit {
  return typeof value === "string" && (COLLAGE_FITS as readonly string[]).includes(value);
}

type LengthResult =
  | { ok: true; value: number }
  | { ok: false; message: string };

function readLength(
  value: unknown,
  fallback: number,
  bounds: { min: number; max: number },
  label: string,
): LengthResult {
  if (value === undefined) return { ok: true, value: fallback };
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return { ok: false, message: `${label} must be a finite number` };
  }
  return { ok: true, value: clamp(value, bounds.min, bounds.max) };
}

function readFocus(value: unknown): { ok: true; focus: CollageFocus } | { ok: false; message: string } {
  if (value === undefined) return { ok: true, focus: { ...DEFAULT_FOCUS } };
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return { ok: false, message: "focus must be an object with x and y" };
  }
  const record = value as Record<string, unknown>;
  if (typeof record.x !== "number" || !Number.isFinite(record.x)) {
    return { ok: false, message: "focus.x must be a finite number" };
  }
  if (typeof record.y !== "number" || !Number.isFinite(record.y)) {
    return { ok: false, message: "focus.y must be a finite number" };
  }
  return {
    ok: true,
    focus: {
      x: clamp(record.x, FOCUS_BOUNDS.min, FOCUS_BOUNDS.max),
      y: clamp(record.y, FOCUS_BOUNDS.min, FOCUS_BOUNDS.max),
    },
  };
}

export function readSource(
  value: unknown,
  index: number,
): { ok: true; source: CollageImageSource } | { ok: false; message: string } {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return { ok: false, message: `image ${index} must be an object` };
  }
  const record = value as Record<string, unknown>;
  if (typeof record.dataUrl !== "string" || record.dataUrl.length === 0) {
    return { ok: false, message: `image ${index} must carry a data URL` };
  }
  if (typeof record.width !== "number" || !Number.isFinite(record.width) || record.width <= 0) {
    return { ok: false, message: `image ${index} width must be positive` };
  }
  if (typeof record.height !== "number" || !Number.isFinite(record.height) || record.height <= 0) {
    return { ok: false, message: `image ${index} height must be positive` };
  }
  if (record.fit !== undefined && !isCollageFit(record.fit)) {
    return { ok: false, message: `image ${index} fit must be cover or contain` };
  }
  if (record.caption !== undefined && typeof record.caption !== "string") {
    return { ok: false, message: `image ${index} caption must be a string` };
  }
  const focus = readFocus(record.focus);
  if (!focus.ok) return { ok: false, message: `image ${index}: ${focus.message}` };
  const source: CollageImageSource = {
    dataUrl: record.dataUrl,
    width: record.width,
    height: record.height,
    fit: isCollageFit(record.fit) ? record.fit : "cover",
    focus: focus.focus,
    caption: typeof record.caption === "string" ? record.caption : "",
  };
  return { ok: true, source };
}

export function computeCollageLayout(input: CollageLayoutInput): CollageLayoutResult {
  if (!Number.isInteger(input.images) || input.images < COLLAGE_MIN_IMAGES || input.images > COLLAGE_MAX_IMAGES) {
    return fail(`images must be an integer between ${COLLAGE_MIN_IMAGES} and ${COLLAGE_MAX_IMAGES}`);
  }
  if (!isCollagePreset(input.preset)) return fail(`unknown preset: ${String(input.preset)}`);
  if (!isCollageCanvasRatio(input.canvasRatio)) {
    return fail(`unknown canvasRatio: ${String(input.canvasRatio)}`);
  }
  const gutter = readLength(input.gutter, COLLAGE_DEFAULT_GUTTER, COLLAGE_GUTTER_BOUNDS, "gutter");
  if (!gutter.ok) return fail(gutter.message);
  const padding = readLength(input.padding, COLLAGE_DEFAULT_PADDING, COLLAGE_PADDING_BOUNDS, "padding");
  if (!padding.ok) return fail(padding.message);

  const count = input.images;
  const spec = COLLAGE_PRESETS[input.preset];
  let columns: number;
  let rows: number;
  if (spec.kind === "row") {
    columns = count;
    rows = 1;
  } else if (spec.kind === "column") {
    columns = 1;
    rows = count;
  } else {
    columns = spec.columns;
    rows = Math.ceil(count / columns);
  }

  const canvas = COLLAGE_CANVAS_RATIOS[input.canvasRatio];
  const width = canvas.width;
  const innerWidth = width - padding.value * 2;
  let height: number;
  let cellHeight: number;
  if (input.canvasRatio === "auto") {
    const baseCellWidth = (innerWidth - (columns - 1) * gutter.value) / columns;
    cellHeight = baseCellWidth;
    height = padding.value * 2 + rows * cellHeight + (rows - 1) * gutter.value;
  } else {
    height = canvas.height;
    cellHeight = (height - padding.value * 2 - (rows - 1) * gutter.value) / rows;
  }
  const innerHeight = height - padding.value * 2;

  const cells: CollageRect[] = [];
  let placed = 0;
  for (let row = 0; row < rows; row += 1) {
    const inRow = Math.min(columns, count - row * columns);
    const baseCellWidth = (innerWidth - (inRow - 1) * gutter.value) / inRow;
    const y = padding.value + row * (cellHeight + gutter.value);
    const rowHeight = row === rows - 1 ? innerHeight - row * (cellHeight + gutter.value) : cellHeight;
    for (let col = 0; col < inRow; col += 1) {
      const x = padding.value + col * (baseCellWidth + gutter.value);
      const cellWidth =
        col === inRow - 1 ? padding.value + innerWidth - x : baseCellWidth;
      cells.push({ x, y, width: cellWidth, height: rowHeight });
      placed += 1;
    }
  }
  if (placed !== count) return fail("layout placed the wrong number of cells");

  return {
    ok: true,
    layout: {
      images: count,
      preset: input.preset,
      canvasRatio: input.canvasRatio,
      width,
      height,
      gutter: gutter.value,
      padding: padding.value,
      columns,
      rows,
      cells,
    },
  };
}

export function computeContainCrop(
  sourceWidth: number,
  sourceHeight: number,
  targetWidth: number,
  targetHeight: number,
): CollageCrop {
  const scale = Math.min(targetWidth / sourceWidth, targetHeight / sourceHeight);
  const scaledWidth = sourceWidth * scale;
  const scaledHeight = sourceHeight * scale;
  return {
    x: 0,
    y: 0,
    width: sourceWidth,
    height: sourceHeight,
    scale,
    scaledWidth,
    scaledHeight,
    offsetX: (targetWidth - scaledWidth) / 2,
    offsetY: (targetHeight - scaledHeight) / 2,
  };
}

export function computeCollageCrop(
  sourceWidth: number,
  sourceHeight: number,
  targetWidth: number,
  targetHeight: number,
  fit: CollageFit,
  focus: CollageFocus,
): CollageCrop {
  if (fit === "contain") {
    return computeContainCrop(sourceWidth, sourceHeight, targetWidth, targetHeight);
  }
  const crop = computeCrop(sourceWidth, sourceHeight, targetWidth, targetHeight, focus);
  return {
    ...crop,
    offsetX: -crop.x * crop.scale,
    offsetY: -crop.y * crop.scale,
  };
}
