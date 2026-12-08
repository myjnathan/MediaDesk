// Local 关注卡片 composer. A static QR (byte mode, ECC L) plus a themed caption
// and optional avatar/logo. Layout is pure and deterministic: it depends only on
// the input strings, the preset and the resolved tokens, never on a canvas or the
// clock, so the renderer preview and the PNG capture always agree. Nothing here
// touches the network; the QR payload is encoded locally.
import { encodeQr, QrCapacityError, type QrMatrix } from "../qr/index.ts";
import { STUDIO_THEMES, type StudioTheme, type TokenMap } from "./tokens.ts";

export const FOLLOW_CARD_PRESETS = {
  wechat: { width: 1080, height: 1080, label: "公众号名片 1:1" },
  xhs: { width: 1080, height: 1440, label: "小红书 3:4" },
  story: { width: 1080, height: 1920, label: "长图 9:16" },
  compact: { width: 600, height: 600, label: "紧凑 1:1" },
} as const;

export type FollowCardPreset = keyof typeof FOLLOW_CARD_PRESETS;

// The QR standard asks for a 4-module light margin; never emit less.
export const FOLLOW_CARD_QUIET_ZONE = 4;
export const FOLLOW_CARD_MIN_CONTRAST = 4.5;
export const FOLLOW_CARD_CAPTION_MAX_COLUMNS = 24;
const FOLLOW_CARD_HANDLE_MAX_COLUMNS = 20;
const FOLLOW_CARD_TAGLINE_MAX_COLUMNS = 36;

export type FollowCardErrorCode =
  | "FOLLOW_CARD_INVALID_OPTION"
  | "FOLLOW_CARD_EMPTY_PAYLOAD"
  | "FOLLOW_CARD_CAPACITY"
  | "FOLLOW_CARD_LOW_CONTRAST";

export interface FollowCardOptions {
  payload: string;
  preset: FollowCardPreset;
  theme: StudioTheme;
  caption: string;
  handle?: string;
  tagline?: string;
  avatarDataUrl?: string;
  logoDataUrl?: string;
}

export interface FollowCardRect {
  x: number;
  y: number;
  size: number;
}

export interface ClampedText {
  text: string;
  truncated: boolean;
  columns: number;
}

export interface FollowCardLayout {
  preset: FollowCardPreset;
  theme: StudioTheme;
  width: number;
  height: number;
  padding: number;
  caption: ClampedText;
  handle: ClampedText;
  tagline: ClampedText;
  qr: QrMatrix;
  quietZone: number;
  modulePixels: number;
  qrRect: FollowCardRect;
  brandY: number;
  brandHeight: number;
  avatar?: FollowCardRect;
  logo?: FollowCardRect;
  avatarDataUrl?: string;
  logoDataUrl?: string;
}

export interface FollowCardPalette {
  darkToken: "--studio-fg" | "--studio-bg";
  lightToken: "--studio-fg" | "--studio-bg";
  contrastRatio: number;
  repaired: boolean;
}

export interface FollowCardPlan extends FollowCardLayout {
  palette: FollowCardPalette;
}

export type FollowCardLayoutResult =
  | { ok: true; card: FollowCardLayout }
  | { ok: false; code: FollowCardErrorCode; message: string };

export type FollowCardPlanResult =
  | { ok: true; card: FollowCardPlan }
  | { ok: false; code: FollowCardErrorCode; message: string };

const DATA_IMAGE = /^data:image\/(?:png|jpe?g|webp|gif);base64,[a-z0-9+/=]+$/iu;

function fail(
  code: FollowCardErrorCode,
  message: string,
): { ok: false; code: FollowCardErrorCode; message: string } {
  return { ok: false, code, message };
}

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

function charColumns(char: string): number {
  if (isCjk(char)) return 2;
  if (char === "\t") return 4;
  return 1;
}

// Display columns, not code points: a CJK glyph takes two columns, so a limit
// measured this way clamps a mixed 中文/Latin caption the way it is drawn.
export function displayColumns(text: string): number {
  let columns = 0;
  for (const char of text) columns += charColumns(char);
  return columns;
}

export function clampDisplayColumns(text: string, maxColumns: number): ClampedText {
  const limit = Math.max(0, Math.floor(maxColumns));
  const chars = Array.from(text);
  let columns = 0;
  let cut = 0;
  for (const char of chars) {
    const next = columns + charColumns(char);
    if (next > limit) break;
    columns = next;
    cut += char.length;
  }
  if (cut >= text.length) return { text, truncated: false, columns };
  // Reserve one full-width ellipsis so the clamped text still fits the limit.
  const ellipsis = "…";
  const room = Math.max(0, limit - 2);
  let trimmed = "";
  let used = 0;
  for (const char of chars) {
    const next = used + charColumns(char);
    if (next > room) break;
    trimmed += char;
    used = next;
  }
  return { text: `${trimmed}${ellipsis}`, truncated: true, columns: used + 2 };
}

function hexToRgb(value: string): [number, number, number] | null {
  const match = /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/iu.exec(value.trim());
  if (!match) return null;
  let hex = match[1]!;
  if (hex.length === 3 || hex.length === 4) {
    hex = hex.slice(0, 3).split("").map((part) => `${part}${part}`).join("");
  } else {
    hex = hex.slice(0, 6);
  }
  return [
    Number.parseInt(hex.slice(0, 2), 16),
    Number.parseInt(hex.slice(2, 4), 16),
    Number.parseInt(hex.slice(4, 6), 16),
  ];
}

function relativeLuminance(color: string): number | null {
  const rgb = hexToRgb(color);
  if (!rgb) return null;
  const linear = rgb.map((channel) => {
    const value = channel / 255;
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * linear[0]! + 0.7152 * linear[1]! + 0.0722 * linear[2]!;
}

export function contrastRatio(a: string, b: string): number | null {
  const first = relativeLuminance(a);
  const second = relativeLuminance(b);
  if (first === null || second === null) return null;
  const lighter = Math.max(first, second);
  const darker = Math.min(first, second);
  return (lighter + 0.05) / (darker + 0.05);
}

function isPreset(value: unknown): value is FollowCardPreset {
  return typeof value === "string" && Object.hasOwn(FOLLOW_CARD_PRESETS, value);
}

function isTheme(value: unknown): value is StudioTheme {
  return typeof value === "string" && (STUDIO_THEMES as readonly string[]).includes(value);
}

function readOptional(value: unknown): string {
  return typeof value === "string" ? value : "";
}

export function buildFollowCardLayout(options: FollowCardOptions): FollowCardLayoutResult {
  if (typeof options !== "object" || options === null) {
    return fail("FOLLOW_CARD_INVALID_OPTION", "options must be an object");
  }
  if (typeof options.payload !== "string") {
    return fail("FOLLOW_CARD_INVALID_OPTION", "payload must be a string");
  }
  const payload = options.payload.trim();
  if (payload.length === 0) return fail("FOLLOW_CARD_EMPTY_PAYLOAD", "QR payload is empty");
  if (!isPreset(options.preset)) {
    return fail("FOLLOW_CARD_INVALID_OPTION", `unknown preset: ${String(options.preset)}`);
  }
  if (!isTheme(options.theme)) {
    return fail("FOLLOW_CARD_INVALID_OPTION", `unknown theme: ${String(options.theme)}`);
  }
  if (typeof options.caption !== "string") {
    return fail("FOLLOW_CARD_INVALID_OPTION", "caption must be a string");
  }
  const avatarDataUrl = readOptional(options.avatarDataUrl);
  const logoDataUrl = readOptional(options.logoDataUrl);
  if (avatarDataUrl.length > 0 && !DATA_IMAGE.test(avatarDataUrl)) {
    return fail("FOLLOW_CARD_INVALID_OPTION", "avatar must be an image data URL");
  }
  if (logoDataUrl.length > 0 && !DATA_IMAGE.test(logoDataUrl)) {
    return fail("FOLLOW_CARD_INVALID_OPTION", "logo must be an image data URL");
  }

  let qr: QrMatrix;
  try {
    qr = encodeQr(payload);
  } catch (error) {
    if (error instanceof QrCapacityError) {
      return fail("FOLLOW_CARD_CAPACITY", error.message);
    }
    throw error;
  }

  const preset = FOLLOW_CARD_PRESETS[options.preset];
  const width = preset.width;
  const height = preset.height;
  const unit = Math.min(width, height);
  const padding = Math.min(96, Math.max(24, Math.round(unit * 0.07)));
  const gap = Math.max(12, Math.round(unit * 0.025));
  const contentWidth = width - padding * 2;
  const contentHeight = height - padding * 2;

  const caption = clampDisplayColumns(options.caption.trim(), FOLLOW_CARD_CAPTION_MAX_COLUMNS);
  const handle = clampDisplayColumns(readOptional(options.handle).trim(), FOLLOW_CARD_HANDLE_MAX_COLUMNS);
  const tagline = clampDisplayColumns(readOptional(options.tagline).trim(), FOLLOW_CARD_TAGLINE_MAX_COLUMNS);
  const hasBrand = avatarDataUrl.length > 0 || logoDataUrl.length > 0 || handle.text.length > 0;
  const brandBlock = hasBrand ? Math.round(unit * 0.1) : 0;
  const textReserve = Math.round(unit * (tagline.text.length > 0 ? 0.2 : 0.15));
  const available = Math.min(
    contentWidth,
    contentHeight - brandBlock - textReserve - gap * 2,
  );
  const totalModules = qr.size + FOLLOW_CARD_QUIET_ZONE * 2;
  const modulePixels = Math.max(1, Math.floor(available / totalModules));
  const qrSize = totalModules * modulePixels;

  const groupHeight = brandBlock + (hasBrand ? gap : 0) + qrSize + gap + textReserve;
  const top = Math.max(padding, Math.round((height - groupHeight) / 2));
  const brandY = top;
  const qrY = brandY + brandBlock + (hasBrand ? gap : 0);
  const qrX = Math.round((width - qrSize) / 2);

  const imageSize = hasBrand ? Math.round(Math.min(brandBlock, unit * 0.09)) : 0;
  const avatar: FollowCardRect | undefined =
    avatarDataUrl.length > 0 && imageSize > 0
      ? { x: padding, y: brandY + Math.round((brandBlock - imageSize) / 2), size: imageSize }
      : undefined;
  const logo: FollowCardRect | undefined =
    logoDataUrl.length > 0 && imageSize > 0
      ? {
          x: width - padding - imageSize,
          y: brandY + Math.round((brandBlock - imageSize) / 2),
          size: imageSize,
        }
      : undefined;

  const card: FollowCardLayout = {
    preset: options.preset,
    theme: options.theme,
    width,
    height,
    padding,
    caption,
    handle,
    tagline,
    qr,
    quietZone: FOLLOW_CARD_QUIET_ZONE,
    modulePixels,
    qrRect: { x: qrX, y: qrY, size: qrSize },
    brandY,
    brandHeight: brandBlock,
    ...(avatar ? { avatar } : {}),
    ...(logo ? { logo } : {}),
    ...(avatarDataUrl.length > 0 ? { avatarDataUrl } : {}),
    ...(logoDataUrl.length > 0 ? { logoDataUrl } : {}),
  };
  return { ok: true, card };
}

export function planFollowCard(options: FollowCardOptions, tokens: TokenMap): FollowCardPlanResult {
  const layout = buildFollowCardLayout(options);
  if (!layout.ok) return layout;
  const fg = tokens["--studio-fg"];
  const bg = tokens["--studio-bg"];
  const ratio = fg && bg ? contrastRatio(fg, bg) : null;
  if (ratio === null) {
    return fail("FOLLOW_CARD_INVALID_OPTION", "theme tokens must resolve to hex colors");
  }
  const fgLum = relativeLuminance(fg!)!;
  const bgLum = relativeLuminance(bg!)!;
  const repaired = fgLum > bgLum;
  const palette: FollowCardPalette = {
    darkToken: repaired ? "--studio-bg" : "--studio-fg",
    lightToken: repaired ? "--studio-fg" : "--studio-bg",
    contrastRatio: Math.round(ratio * 100) / 100,
    repaired,
  };
  if (ratio < FOLLOW_CARD_MIN_CONTRAST) {
    return fail(
      "FOLLOW_CARD_LOW_CONTRAST",
      `contrast ${palette.contrastRatio}:1 is below ${FOLLOW_CARD_MIN_CONTRAST}:1`,
    );
  }
  return { ok: true, card: { ...layout.card, palette } };
}

export function countDarkModules(card: FollowCardLayout): number {
  let dark = 0;
  for (const cell of card.qr.cells) if (cell === 1) dark += 1;
  return dark;
}
