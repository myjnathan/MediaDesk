/**
 * Resolves the Muse palette from CSS custom properties declared in
 * design-tokens.css. Renderer code never contains literal colours; every
 * Three.js material and Canvas2D fill reads one of these tokens.
 */

export interface MusePalette {
  porcelain: string;
  porcelainShade: string;
  blush: string;
  visor: string;
  glassCyan: string;
  glassRim: string;
  graphite: string;
  graphiteEdge: string;
  graphiteHighlight: string;
  mint: string;
  rose: string;
  pedestal: string;
  core: string;
  coreStrong: string;
  text: string;
  fleece: string;
  fleeceShade: string;
  earInner: string;
  nose: string;
  eyeIris: string;
}

export const MUSE_TOKEN_NAMES: Readonly<Record<keyof MusePalette, string>> = {
  porcelain: "--muse-porcelain",
  porcelainShade: "--muse-porcelain-shade",
  blush: "--muse-blush",
  visor: "--muse-visor",
  glassCyan: "--muse-glass-cyan",
  glassRim: "--muse-glass-rim",
  graphite: "--muse-graphite",
  graphiteEdge: "--muse-graphite-edge",
  graphiteHighlight: "--muse-graphite-highlight",
  mint: "--muse-mint",
  rose: "--muse-rose",
  pedestal: "--muse-pedestal",
  core: "--muse-core",
  coreStrong: "--muse-core-strong",
  text: "--muse-text",
  fleece: "--muse-fleece",
  fleeceShade: "--muse-fleece-shade",
  earInner: "--muse-ear-inner",
  nose: "--muse-nose",
  eyeIris: "--muse-eye-iris",
};

const MAX_VAR_DEPTH = 8;
const VAR_PATTERN = /^var\(\s*(--[a-z0-9-]+)\s*\)$/i;

/**
 * Follow `var(--x)` aliases until a concrete colour is reached. `read`
 * returns the raw custom-property value (as getComputedStyle does).
 */
export function resolveColorToken(
  value: string,
  read: (name: string) => string,
  depth = 0,
): string {
  if (depth > MAX_VAR_DEPTH) {
    throw new Error(`Muse token alias chain is too deep: ${value}`);
  }
  const trimmed = value.trim();
  const match = VAR_PATTERN.exec(trimmed);
  if (!match) return trimmed;
  return resolveColorToken(read(match[1]), read, depth + 1);
}

export function readMusePalette(read: (name: string) => string): MusePalette {
  const palette = {} as MusePalette;
  for (const key of Object.keys(MUSE_TOKEN_NAMES) as (keyof MusePalette)[]) {
    const token = MUSE_TOKEN_NAMES[key];
    const color = resolveColorToken(read(token), read);
    if (!color) throw new Error(`Muse design token ${token} is missing or empty`);
    palette[key] = color;
  }
  return palette;
}

export function readDocumentMusePalette(doc: Document): MusePalette {
  const view = doc.defaultView;
  if (!view) throw new Error("Muse palette needs a window to resolve CSS tokens");
  const root = doc.documentElement;
  return readMusePalette((name) => view.getComputedStyle(root).getPropertyValue(name));
}
