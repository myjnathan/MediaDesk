// Local Brand Kit model: deterministic logo palette clustering, a curated set of
// system-only CJK font pairs, WCAG-aware mapping onto the existing Studio token
// roles, and strict input validation. Everything here is pure; persistence lives
// in brand-kit-store.ts and image decoding in brand-kit-png.ts.
import {
  contrastRatio,
  deltaE76,
  ensureContrast,
  formatHex,
  mixHex,
  parseHex,
  type Rgb,
} from "./brand-kit-color.ts";
import { STUDIO_TOKEN_NAMES, type TokenMap } from "./tokens.ts";

export const BRAND_KIT_LIMIT = 5;
const BRAND_KIT_NAME_MAX = 40;
const BRAND_KIT_DEFAULT_MAX_COLORS = 6;
const BRAND_KIT_MAX_COLORS = 12;
const PALETTE_MERGE_DELTA_E = 8;
const BODY_MIN_CONTRAST = 4.5;
const TITLE_MIN_CONTRAST = 3;

export interface BrandKitColors {
  background: string;
  foreground: string;
  accent: string;
  muted: string;
  surface: string;
}

const BRAND_KIT_COLOR_ROLES = [
  "background",
  "foreground",
  "accent",
  "muted",
  "surface",
] as const;

export type BrandKitColorRole = (typeof BRAND_KIT_COLOR_ROLES)[number];

// Defaults mirror the Apple studio theme; they are built through formatHex so
// this module never carries a raw hex literal (studio sources stay token-only
// and the same bytes always produce the same string).
export const BRAND_KIT_DEFAULT_COLORS: BrandKitColors = {
  background: formatHex({ r: 245, g: 245, b: 247 }),
  foreground: formatHex({ r: 29, g: 29, b: 31 }),
  accent: formatHex({ r: 0, g: 122, b: 255 }),
  muted: formatHex({ r: 110, g: 110, b: 115 }),
  surface: formatHex({ r: 255, g: 255, b: 255 }),
};

export const BRAND_FONT_PAIRS = [
  {
    id: "system",
    label: "系统黑体",
    title: '-apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif',
    body: '-apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif',
  },
  {
    id: "songti",
    label: "宋体书卷",
    title: '"Songti SC", "Noto Serif CJK SC", "SimSun", serif',
    body: '"PingFang SC", "Microsoft YaHei", "Hiragino Sans GB", sans-serif',
  },
  {
    id: "kai",
    label: "楷体人文",
    title: '"Kaiti SC", "STKaiti", "KaiTi", serif',
    body: '"PingFang SC", "Microsoft YaHei", sans-serif',
  },
  {
    id: "rounded",
    label: "圆体轻快",
    title: '"Yuanti SC", "Hiragino Sans GB", "PingFang SC", sans-serif',
    body: '"PingFang SC", "Microsoft YaHei", sans-serif',
  },
  {
    id: "serif",
    label: "衬线雅致",
    title: '"Noto Serif SC", "Songti SC", serif',
    body: '"Songti SC", "Noto Serif CJK SC", serif',
  },
] as const;

export type BrandFontPair = (typeof BRAND_FONT_PAIRS)[number];
export type BrandFontPairId = BrandFontPair["id"];

export interface BrandPaletteColor {
  hex: string;
  coverage: number;
}

export interface BrandPalette {
  colors: BrandPaletteColor[];
  totalPixels: number;
  opaquePixels: number;
}

export type BrandContrastRole = "foreground" | "title" | "accent" | "muted";

export interface BrandContrastWarning {
  role: BrandContrastRole;
  requested: string;
  adjusted: string;
  ratio: number;
  minRatio: number;
}

export interface BrandThemeContrasts {
  body: number;
  title: number;
  accent: number;
  muted: number;
}

export interface BrandTheme {
  theme: TokenMap;
  colors: BrandKitColors;
  warnings: BrandContrastWarning[];
  contrasts: BrandThemeContrasts;
}

export type BrandKitErrorCode =
  | "BRAND_KIT_INVALID"
  | "BRAND_KIT_NOT_FOUND"
  | "BRAND_KIT_LIMIT"
  | "BRAND_KIT_IMAGE_INVALID";

export class BrandKitError extends Error {
  readonly code: BrandKitErrorCode;

  constructor(code: BrandKitErrorCode, message: string) {
    super(message);
    this.name = "BrandKitError";
    this.code = code;
  }
}

const MEDIA_ASSET_ID = /^[a-f0-9]{64}$/;

export function isMediaAssetId(value: unknown): value is string {
  return typeof value === "string" && MEDIA_ASSET_ID.test(value);
}

export function brandFontPair(id: string): BrandFontPair {
  const pair = BRAND_FONT_PAIRS.find((item) => item.id === id);
  if (!pair) throw new BrandKitError("BRAND_KIT_INVALID", `unknown font pair: ${id}`);
  return pair;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function validateBrandKitColors(value: unknown): BrandKitColors {
  if (!isRecord(value)) {
    throw new BrandKitError("BRAND_KIT_INVALID", "colors must be an object");
  }
  const colors = {} as BrandKitColors;
  for (const role of BRAND_KIT_COLOR_ROLES) {
    const parsed = parseHex(value[role]);
    if (!parsed) throw new BrandKitError("BRAND_KIT_INVALID", `invalid ${role} color`);
    colors[role] = formatHex(parsed);
  }
  return colors;
}

function normalizeMaxColors(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return BRAND_KIT_DEFAULT_MAX_COLORS;
  return Math.min(BRAND_KIT_MAX_COLORS, Math.max(1, Math.round(value)));
}

// Histogram, coverage order, greedy CIE76 merge (ΔE < 8) and transparent skip.
// The representative of a merged cluster is its highest-coverage member, and
// every tie breaks on hex, so repeated runs over the same bytes are identical.
export function extractBrandPalette(
  rgba: Uint8Array,
  options: { maxColors?: number } = {},
): BrandPalette {
  if (!(rgba instanceof Uint8Array) || rgba.length % 4 !== 0) {
    throw new BrandKitError("BRAND_KIT_IMAGE_INVALID", "RGBA buffer length must be a multiple of 4");
  }
  const maxColors = normalizeMaxColors(options.maxColors);
  const histogram = new Map<number, number>();
  let opaquePixels = 0;
  for (let offset = 0; offset < rgba.length; offset += 4) {
    if (rgba[offset + 3] === 0) continue;
    const key = (rgba[offset]! << 16) | (rgba[offset + 1]! << 8) | rgba[offset + 2]!;
    histogram.set(key, (histogram.get(key) ?? 0) + 1);
    opaquePixels += 1;
  }
  const entries = [...histogram.entries()]
    .map(([key, count]) => ({
      rgb: { r: (key >> 16) & 0xff, g: (key >> 8) & 0xff, b: key & 0xff },
      count,
    }))
    .sort((a, b) => b.count - a.count || formatHex(a.rgb).localeCompare(formatHex(b.rgb)));

  const clusters: { rgb: Rgb; count: number }[] = [];
  for (const entry of entries) {
    const merged = clusters.find((cluster) => deltaE76(cluster.rgb, entry.rgb) < PALETTE_MERGE_DELTA_E);
    if (merged) merged.count += entry.count;
    else clusters.push({ rgb: entry.rgb, count: entry.count });
  }
  clusters.sort((a, b) => b.count - a.count || formatHex(a.rgb).localeCompare(formatHex(b.rgb)));

  const colors = clusters.slice(0, maxColors).map((cluster) => ({
    hex: formatHex(cluster.rgb),
    coverage: borderRadius(opaquePixels > 0 ? cluster.count / opaquePixels : 0),
  }));
  return { colors, totalPixels: rgba.length / 4, opaquePixels };
}

function borderRadius(value: number): number {
  return Math.round(value * 1e6) / 1e6;
}

function saturation(rgb: Rgb): number {
  return Math.max(rgb.r, rgb.g, rgb.b) - Math.min(rgb.r, rgb.g, rgb.b);
}

// Five deterministic roles from an extracted palette: dominant background, most
// saturated secondary as accent, the highest-contrast pick as body text, the
// nearest neighbouring tone as muted, and a near-background surface.
export function suggestBrandColors(palette: BrandPalette): BrandKitColors {
  const entries = palette.colors
    .map((color) => ({ hex: color.hex, rgb: parseHex(color.hex) }))
    .filter((entry): entry is { hex: string; rgb: Rgb } => entry.rgb !== null);
  if (entries.length === 0) return { ...BRAND_KIT_DEFAULT_COLORS };

  const background = entries[0]!;
  const secondaries = entries.slice(1);
  const accent = secondaries.reduce(
    (best, entry) => (saturation(entry.rgb) > saturation(best.rgb) ? entry : best),
    secondaries[0] ?? background,
  );
  const foreground = entries.reduce(
    (best, entry) =>
      contrastRatio(entry.rgb, background.rgb) > contrastRatio(best.rgb, background.rgb) ? entry : best,
    background,
  );
  const muted =
    entries.find((entry) => entry.hex !== background.hex && entry.hex !== foreground.hex) ??
    { hex: formatHex(mixHex(background.rgb, foreground.rgb, 0.65)), rgb: { r: 0, g: 0, b: 0 } };
  const nearby = entries.find(
    (entry) =>
      entry.hex !== background.hex &&
      deltaE76(entry.rgb, background.rgb) >= 2 &&
      deltaE76(entry.rgb, background.rgb) <= 30,
  );
  const surface = nearby ?? {
    hex: formatHex(mixHex(background.rgb, foreground.rgb, 0.06)),
    rgb: { r: 0, g: 0, b: 0 },
  };
  return {
    background: background.hex,
    foreground: foreground.hex,
    accent: accent.hex,
    muted: muted.hex,
    surface: surface.hex,
  };
}

function warn(
  role: BrandContrastRole,
  requested: Rgb,
  repair: { rgb: Rgb; ratio: number; adjusted: boolean },
  minRatio: number,
): BrandContrastWarning | null {
  if (!repair.adjusted) return null;
  return {
    role,
    requested: formatHex(requested),
    adjusted: formatHex(repair.rgb),
    ratio: borderRadius(repair.ratio),
    minRatio,
  };
}

export function buildBrandTheme(colors: BrandKitColors): BrandTheme {
  const background = parseHex(colors.background);
  const requestedForeground = parseHex(colors.foreground);
  const requestedAccent = parseHex(colors.accent);
  const requestedMuted = parseHex(colors.muted);
  const requestedSurface = parseHex(colors.surface);
  if (!background || !requestedForeground || !requestedAccent || !requestedMuted || !requestedSurface) {
    throw new BrandKitError("BRAND_KIT_INVALID", "brand colors must be valid hex values");
  }

  const body = ensureContrast(requestedForeground, background, BODY_MIN_CONTRAST);
  const title = ensureContrast(requestedForeground, background, TITLE_MIN_CONTRAST);
  const accent = ensureContrast(requestedAccent, background, TITLE_MIN_CONTRAST);
  const muted = ensureContrast(requestedMuted, background, BODY_MIN_CONTRAST);
  let surface = requestedSurface;
  if (deltaE76(surface, background) < 2) surface = mixHex(background, body.rgb, 0.06);

  const backgroundHex = formatHex(background);
  const bodyHex = formatHex(body.rgb);
  const titleHex = formatHex(title.rgb);
  const accentHex = formatHex(accent.rgb);
  const mutedHex = formatHex(muted.rgb);
  const surfaceHex = formatHex(surface);
  const ruleHex = formatHex(mixHex(background, body.rgb, 0.16));

  const theme: TokenMap = {
    "--studio-bg": backgroundHex,
    "--studio-fg": bodyHex,
    "--studio-muted": mutedHex,
    "--studio-accent": accentHex,
    "--studio-rule": ruleHex,
    "--studio-quote-bg": surfaceHex,
    "--studio-code-bg": surfaceHex,
    "--studio-title": titleHex,
  };
  for (const name of STUDIO_TOKEN_NAMES) {
    if (typeof theme[name] !== "string" || theme[name]!.length === 0) {
      throw new BrandKitError("BRAND_KIT_INVALID", `missing studio token ${name}`);
    }
  }

  const warnings = [
    warn("foreground", requestedForeground, body, BODY_MIN_CONTRAST),
    warn("accent", requestedAccent, accent, TITLE_MIN_CONTRAST),
    warn("muted", requestedMuted, muted, BODY_MIN_CONTRAST),
    warn("title", requestedForeground, title, TITLE_MIN_CONTRAST),
  ].filter((item): item is BrandContrastWarning => item !== null);

  return {
    theme,
    colors: {
      background: backgroundHex,
      foreground: bodyHex,
      accent: accentHex,
      muted: mutedHex,
      surface: surfaceHex,
    },
    warnings,
    contrasts: {
      body: borderRadius(contrastRatio(body.rgb, background)),
      title: borderRadius(contrastRatio(title.rgb, background)),
      accent: borderRadius(contrastRatio(accent.rgb, background)),
      muted: borderRadius(contrastRatio(muted.rgb, background)),
    },
  };
}

export interface BrandKitDraft {
  id?: string;
  name: string;
  colors: BrandKitColors;
  fontPairId: BrandFontPairId;
  logoMediaId?: string;
}

export interface BrandKit extends BrandKitDraft {
  id: string;
  createdAt: string;
  updatedAt: string;
}

export function validateBrandKitInput(value: unknown): BrandKitDraft {
  if (!isRecord(value)) throw new BrandKitError("BRAND_KIT_INVALID", "brand kit must be an object");
  const name = typeof value.name === "string" ? value.name.trim() : "";
  if (name.length === 0) throw new BrandKitError("BRAND_KIT_INVALID", "name is required");
  if (name.length > BRAND_KIT_NAME_MAX) {
    throw new BrandKitError("BRAND_KIT_INVALID", `name exceeds ${BRAND_KIT_NAME_MAX} characters`);
  }
  const fontPairId = brandFontPair(typeof value.fontPairId === "string" ? value.fontPairId : "").id;
  const logoMediaId =
    value.logoMediaId === undefined || value.logoMediaId === null || value.logoMediaId === ""
      ? undefined
      : value.logoMediaId;
  if (logoMediaId !== undefined && !isMediaAssetId(logoMediaId)) {
    throw new BrandKitError("BRAND_KIT_INVALID", "logoMediaId must be a media asset id");
  }
  const id = value.id === undefined ? undefined : value.id;
  if (id !== undefined && (typeof id !== "string" || id.trim().length === 0)) {
    throw new BrandKitError("BRAND_KIT_INVALID", "id must be a non-empty string");
  }
  return {
    ...(id !== undefined ? { id: id.trim() } : {}),
    name,
    colors: validateBrandKitColors(value.colors),
    fontPairId,
    ...(logoMediaId !== undefined ? { logoMediaId } : {}),
  };
}
