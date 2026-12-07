// 截图样机 (screenshot mockup) geometry core. A deterministic frame (browser,
// iPhone, MacBook, X post, WeChat article) is centred inside a platform canvas;
// the screen rectangle is derived from the frame box, a width-relative bezel and
// a width-relative chrome band, so the same bezel ratio holds across canvases.
// Numeric options are clamped (never rejected) and the math reads no clock or
// random state, so identical inputs produce an identical layout.
import { computeCrop, type CoverCrop } from "./cover.ts";
import type { StudioTheme } from "./tokens.ts";

export const MOCKUP_FRAMES = {
  browser: {
    label: "浏览器窗口",
    aspect: null,
    bezelRatio: 0.012,
    minBezel: 8,
    radiusRatio: 0.02,
    chromeTopRatio: 0.05,
    chromeBottomRatio: 0,
    decoration: "traffic-lights",
  },
  iphone: {
    label: "iPhone",
    aspect: 0.4615,
    bezelRatio: 0.045,
    minBezel: 10,
    radiusRatio: 0.1,
    chromeTopRatio: 0,
    chromeBottomRatio: 0,
    decoration: "island",
  },
  macbook: {
    label: "MacBook",
    aspect: 1.6,
    bezelRatio: 0.01,
    minBezel: 6,
    radiusRatio: 0.02,
    chromeTopRatio: 0,
    chromeBottomRatio: 0.035,
    decoration: "macbook",
  },
  xpost: {
    label: "X 帖子",
    aspect: 1.25,
    bezelRatio: 0,
    minBezel: 0,
    radiusRatio: 0.03,
    chromeTopRatio: 0.08,
    chromeBottomRatio: 0,
    decoration: "xpost",
  },
  wechat: {
    label: "公众号文章",
    aspect: 0.75,
    bezelRatio: 0,
    minBezel: 0,
    radiusRatio: 0.025,
    chromeTopRatio: 0.1,
    chromeBottomRatio: 0,
    decoration: "wechat",
  },
} as const;

export type MockupFrame = keyof typeof MOCKUP_FRAMES;

export type MockupDecoration =
  | "traffic-lights"
  | "island"
  | "macbook"
  | "xpost"
  | "wechat";

export const MOCKUP_CANVASES = {
  square: { label: "方形 1:1 · 1080×1080", width: 1080, height: 1080 },
  xhs: { label: "小红书 3:4 · 1080×1440", width: 1080, height: 1440 },
  story: { label: "故事 9:16 · 1080×1920", width: 1080, height: 1920 },
  link: { label: "X 链接卡 1.91:1 · 1200×628", width: 1200, height: 628 },
} as const;

export type MockupCanvas = keyof typeof MOCKUP_CANVASES;

export const MOCKUP_BACKGROUNDS = ["gradient", "solid"] as const;
export type MockupBackground = (typeof MOCKUP_BACKGROUNDS)[number];

export const MOCKUP_PADDING_BOUNDS = { min: 0, max: 200 } as const;
export const MOCKUP_RADIUS_BOUNDS = { min: 0, max: 80 } as const;
export const MOCKUP_SHADOW_BOUNDS = { min: 0, max: 1 } as const;
export const MOCKUP_TILT_BOUNDS = { min: -15, max: 15 } as const;
export const MOCKUP_DEFAULT_PADDING = 64;
export const MOCKUP_DEFAULT_RADIUS = 24;
export const MOCKUP_DEFAULT_SHADOW = 0.35;
export const MOCKUP_DEFAULT_TILT = 0;

const FOCUS_BOUNDS = { min: 0, max: 1 } as const;
const DEFAULT_FOCUS: MockupFocus = { x: 0.5, y: 0.5 };
const CAPTION_LINE_HEIGHT = 28;

export type MockupErrorCode = "MOCKUP_INVALID_OPTION";

export interface MockupFocus {
  x: number;
  y: number;
}

export interface MockupSource {
  dataUrl: string;
  width: number;
  height: number;
}

export interface MockupRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface MockupGeometry {
  outer: MockupRect;
  screen: MockupRect;
  chrome: MockupRect | null;
  foot: MockupRect | null;
  caption: MockupRect;
  bezel: number;
}

export interface MockupBuildOptions {
  source: MockupSource;
  frame: MockupFrame;
  canvas: MockupCanvas;
  background: MockupBackground;
  theme: StudioTheme;
  padding?: number;
  radius?: number;
  shadow?: number;
  tilt?: number;
  focus?: MockupFocus;
  url?: string;
  caption?: string;
}

export interface Mockup {
  width: number;
  height: number;
  frame: MockupFrame;
  canvas: MockupCanvas;
  background: MockupBackground;
  theme: StudioTheme;
  padding: number;
  radius: number;
  shadow: number;
  tilt: number;
  focus: MockupFocus;
  url: string;
  caption: string;
  geometry: MockupGeometry;
  crop: CoverCrop;
  source: MockupSource;
}

export type MockupBuildResult =
  | { ok: true; mockup: Mockup }
  | { ok: false; code: MockupErrorCode; message: string };

function fail(message: string): { ok: false; code: MockupErrorCode; message: string } {
  return { ok: false, code: "MOCKUP_INVALID_OPTION", message };
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function clampValue(
  value: unknown,
  fallback: number,
  bounds: { min: number; max: number },
): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return clamp(value, bounds.min, bounds.max);
}

function readFocus(value: unknown): MockupFocus {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return { ...DEFAULT_FOCUS };
  }
  const record = value as Record<string, unknown>;
  return {
    x: clampValue(record.x, DEFAULT_FOCUS.x, FOCUS_BOUNDS),
    y: clampValue(record.y, DEFAULT_FOCUS.y, FOCUS_BOUNDS),
  };
}

export function computeMockupGeometry(
  frame: MockupFrame,
  canvas: MockupCanvas,
  padding: number,
): MockupGeometry {
  const spec = MOCKUP_FRAMES[frame];
  const preset = MOCKUP_CANVASES[canvas];
  const contentWidth = Math.max(1, preset.width - padding * 2);
  const contentHeight = Math.max(1, preset.height - padding * 2);
  let width = contentWidth;
  let height = contentHeight;
  if (spec.aspect !== null) {
    height = width / spec.aspect;
    if (height > contentHeight) {
      height = contentHeight;
      width = height * spec.aspect;
    }
  }
  const outer: MockupRect = {
    x: padding + (contentWidth - width) / 2,
    y: padding + (contentHeight - height) / 2,
    width,
    height,
  };
  const bezel = Math.max(spec.minBezel, Math.round(spec.bezelRatio * outer.width));
  const chromeHeight = Math.round(spec.chromeTopRatio * outer.width);
  const footHeight = Math.round(spec.chromeBottomRatio * outer.width);
  const screen: MockupRect = {
    x: outer.x + bezel,
    y: outer.y + bezel + chromeHeight,
    width: Math.max(1, outer.width - bezel * 2),
    height: Math.max(1, outer.height - bezel * 2 - chromeHeight - footHeight),
  };
  const chrome =
    chromeHeight > 0
      ? { x: screen.x, y: outer.y + bezel, width: screen.width, height: chromeHeight }
      : null;
  const foot =
    footHeight > 0
      ? {
          x: screen.x,
          y: outer.y + outer.height - bezel - footHeight,
          width: screen.width,
          height: footHeight,
        }
      : null;
  const captionY = Math.max(
    0,
    preset.height - Math.max(12, padding) - CAPTION_LINE_HEIGHT,
  );
  const caption: MockupRect = {
    x: padding,
    y: captionY,
    width: Math.max(1, preset.width - padding * 2),
    height: CAPTION_LINE_HEIGHT,
  };
  return { outer, screen, chrome, foot, caption, bezel };
}

function isMockupFrame(value: unknown): value is MockupFrame {
  return typeof value === "string" && Object.hasOwn(MOCKUP_FRAMES, value);
}

function isMockupCanvas(value: unknown): value is MockupCanvas {
  return typeof value === "string" && Object.hasOwn(MOCKUP_CANVASES, value);
}

function isMockupBackground(value: unknown): value is MockupBackground {
  return (
    typeof value === "string" && (MOCKUP_BACKGROUNDS as readonly string[]).includes(value)
  );
}

function readSource(
  value: unknown,
): { ok: true; source: MockupSource } | { ok: false; message: string } {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return { ok: false, message: "source image must be an object" };
  }
  const record = value as Record<string, unknown>;
  if (typeof record.dataUrl !== "string" || record.dataUrl.length === 0) {
    return { ok: false, message: "source image must carry a data URL" };
  }
  if (
    typeof record.width !== "number" ||
    !Number.isFinite(record.width) ||
    record.width <= 0 ||
    typeof record.height !== "number" ||
    !Number.isFinite(record.height) ||
    record.height <= 0
  ) {
    return { ok: false, message: "source image dimensions must be positive" };
  }
  return {
    ok: true,
    source: { dataUrl: record.dataUrl, width: record.width, height: record.height },
  };
}

function readText(value: unknown): string | null {
  if (value === undefined) return "";
  if (typeof value !== "string") return null;
  return value.slice(0, 500);
}

export function buildMockup(options: MockupBuildOptions): MockupBuildResult {
  if (!isMockupFrame(options.frame)) return fail(`unknown frame: ${String(options.frame)}`);
  if (!isMockupCanvas(options.canvas)) {
    return fail(`unknown canvas: ${String(options.canvas)}`);
  }
  if (!isMockupBackground(options.background)) {
    return fail(`unknown background: ${String(options.background)}`);
  }
  if (!(options.theme === "apple" || options.theme === "paper" || options.theme === "ink")) {
    return fail(`unknown theme: ${String(options.theme)}`);
  }
  const source = readSource(options.source);
  if (!source.ok) return fail(source.message);
  const url = readText(options.url);
  if (url === null) return fail("url must be a string");
  const caption = readText(options.caption);
  if (caption === null) return fail("caption must be a string");

  const padding = clampValue(options.padding, MOCKUP_DEFAULT_PADDING, MOCKUP_PADDING_BOUNDS);
  const radius = clampValue(options.radius, MOCKUP_DEFAULT_RADIUS, MOCKUP_RADIUS_BOUNDS);
  const shadow = clampValue(options.shadow, MOCKUP_DEFAULT_SHADOW, MOCKUP_SHADOW_BOUNDS);
  const tilt = clampValue(options.tilt, MOCKUP_DEFAULT_TILT, MOCKUP_TILT_BOUNDS);
  const focus = readFocus(options.focus);
  const geometry = computeMockupGeometry(options.frame, options.canvas, padding);
  const preset = MOCKUP_CANVASES[options.canvas];
  const crop = computeCrop(
    source.source.width,
    source.source.height,
    geometry.screen.width,
    geometry.screen.height,
    focus,
  );
  return {
    ok: true,
    mockup: {
      width: preset.width,
      height: preset.height,
      frame: options.frame,
      canvas: options.canvas,
      background: options.background,
      theme: options.theme,
      padding,
      radius,
      shadow,
      tilt,
      focus,
      url,
      caption,
      geometry,
      crop,
      source: source.source,
    },
  };
}
