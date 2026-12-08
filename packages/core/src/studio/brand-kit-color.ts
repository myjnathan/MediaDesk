// Pure sRGB colour maths for the local Brand Kit: hex parsing, relative
// luminance, WCAG contrast, deterministic lightness repair and CIE76 distance.
// No DOM, no Electron and no network — the same bytes always give the same hex.

export interface Rgb {
  r: number;
  g: number;
  b: number;
}

export interface ContrastRepair {
  rgb: Rgb;
  ratio: number;
  adjusted: boolean;
}

const HEX_SHORT = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/i;
const HEX_LONG = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i;

export function parseHex(value: unknown): Rgb | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  const short = HEX_SHORT.exec(trimmed);
  if (short) {
    return {
      r: Number.parseInt(`${short[1]}${short[1]}`, 16),
      g: Number.parseInt(`${short[2]}${short[2]}`, 16),
      b: Number.parseInt(`${short[3]}${short[3]}`, 16),
    };
  }
  const long = HEX_LONG.exec(trimmed);
  if (!long) return null;
  return {
    r: Number.parseInt(long[1]!, 16),
    g: Number.parseInt(long[2]!, 16),
    b: Number.parseInt(long[3]!, 16),
  };
}

export function formatHex(rgb: Rgb): string {
  const channel = (value: number): string =>
    Math.max(0, Math.min(255, Math.round(value))).toString(16).padStart(2, "0");
  return `#${channel(rgb.r)}${channel(rgb.g)}${channel(rgb.b)}`;
}

function linearize(value: number): number {
  const channel = value / 255;
  return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
}

export function relativeLuminance(rgb: Rgb): number {
  return 0.2126 * linearize(rgb.r) + 0.7152 * linearize(rgb.g) + 0.0722 * linearize(rgb.b);
}

export function contrastRatio(a: Rgb, b: Rgb): number {
  const first = relativeLuminance(a);
  const second = relativeLuminance(b);
  const lighter = Math.max(first, second);
  const darker = Math.min(first, second);
  return (lighter + 0.05) / (darker + 0.05);
}

export interface Lab {
  l: number;
  a: number;
  b: number;
}

function pivot(value: number): number {
  return value > 216 / 24389 ? Math.cbrt(value) : (24389 / 27) * value + 16;
}

export function rgbToLab(rgb: Rgb): Lab {
  const r = linearize(rgb.r);
  const g = linearize(rgb.g);
  const b = linearize(rgb.b);
  const x = (0.4124564 * r + 0.3575761 * g + 0.1804375 * b) / 0.95047;
  const y = 0.2126729 * r + 0.7151522 * g + 0.072175 * b;
  const z = (0.0193339 * r + 0.119192 * g + 0.9503041 * b) / 1.08883;
  const fx = pivot(x);
  const fy = pivot(y);
  const fz = pivot(z);
  return { l: 116 * fy - 16, a: 500 * (fx - fy), b: 200 * (fy - fz) };
}

export function deltaE76(a: Rgb, b: Rgb): number {
  const first = rgbToLab(a);
  const second = rgbToLab(b);
  return Math.hypot(first.l - second.l, first.a - second.a, first.b - second.b);
}

export function mixHex(from: Rgb, to: Rgb, amount: number): Rgb {
  const t = Math.max(0, Math.min(1, amount));
  return {
    r: from.r + (to.r - from.r) * t,
    g: from.g + (to.g - from.g) * t,
    b: from.b + (to.b - from.b) * t,
  };
}

const BLACK: Rgb = { r: 0, g: 0, b: 0 };
const WHITE: Rgb = { r: 255, g: 255, b: 255 };
const STEP = 0.02;

// Deterministically walk the requested colour toward black or white (whichever
// can reach the target against the background) until the ratio clears it.
export function ensureContrast(foreground: Rgb, background: Rgb, minRatio: number): ContrastRepair {
  const initial = contrastRatio(foreground, background);
  if (initial >= minRatio) return { rgb: foreground, ratio: initial, adjusted: false };
  const toward = contrastRatio(BLACK, background) >= contrastRatio(WHITE, background) ? BLACK : WHITE;
  let best = foreground;
  let bestRatio = initial;
  for (let amount = STEP; amount <= 1 + 1e-9; amount += STEP) {
    const candidate = mixHex(foreground, toward, amount);
    const ratio = contrastRatio(candidate, background);
    best = candidate;
    bestRatio = ratio;
    if (ratio >= minRatio) break;
  }
  return { rgb: best, ratio: bestRatio, adjusted: true };
}
