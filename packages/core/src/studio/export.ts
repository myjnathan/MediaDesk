const SLUG_MAX_LENGTH = 40;
const DEFAULT_SLUG = "card";
const PNG_DATA_URL_PREFIX = "data:image/png;base64,";

export function slugifyFileName(title: string | undefined, fallback = DEFAULT_SLUG): string {
  const kept = [...(title ?? "")]
    .filter((char) => /[\p{L}\p{N}_-]/u.test(char))
    .join("")
    .slice(0, SLUG_MAX_LENGTH);
  return kept.length > 0 ? kept : fallback;
}

export function buildCardFileNames(slug: string, count: number): string[] {
  return Array.from(
    { length: Math.max(0, count) },
    (_value, index) => `${String(index + 1).padStart(2, "0")}-${slug}.png`,
  );
}

export function decodePngDataUrl(dataUrl: string): Uint8Array {
  if (typeof dataUrl !== "string" || !dataUrl.startsWith(PNG_DATA_URL_PREFIX)) {
    throw new Error("expected a PNG data URL");
  }
  const payload = dataUrl.slice(PNG_DATA_URL_PREFIX.length);
  if (payload.length === 0) {
    throw new Error("PNG data URL is empty");
  }
  return new Uint8Array(Buffer.from(payload, "base64"));
}
