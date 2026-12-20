export const MAX_EXCERPT_CHARS = 16000;
export const MAX_SELECTION_CHARS = 1200;
export const MAX_CITATION_PATH_CHARS = 1500;
export const LOCAL_PAGE_NAME = "作品网页";

export interface PagePolicy {
  local: boolean;
  url: string;
}

export interface PaneBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export function isHttpsUrl(raw: unknown): raw is string {
  if (typeof raw !== "string" || raw.length === 0) return false;
  try {
    const url = new URL(raw);
    return url.protocol === "https:" && !url.username && !url.password;
  } catch {
    return false;
  }
}

export function sameHttpsOrigin(first: string, second: string): boolean {
  if (!isHttpsUrl(first) || !isHttpsUrl(second)) return false;
  try {
    return new URL(first).origin === new URL(second).origin;
  } catch {
    return false;
  }
}

export function isAllowedPageRequest(requestUrl: string, resourceType: string, policy: PagePolicy): boolean {
  if (policy.local) return requestUrl === policy.url;
  if (!isHttpsUrl(requestUrl)) return false;
  if (resourceType !== "mainFrame") return true;
  return sameHttpsOrigin(requestUrl, policy.url);
}

export function clipExcerpt(text: string, limit = MAX_EXCERPT_CHARS): string {
  return text.slice(0, limit);
}

export function isValidSelection(selection: unknown): selection is string {
  return typeof selection === "string" &&
    selection.length >= 1 &&
    selection.length <= MAX_SELECTION_CHARS &&
    selection.trim().length > 0;
}

export function clampPaneBounds(input: unknown, windowWidth: number, windowHeight: number): PaneBounds | null {
  if (typeof input !== "object" || input === null) return null;
  if (!Number.isFinite(windowWidth) || !Number.isFinite(windowHeight)) return null;
  const record = input as Record<string, unknown>;
  const [x, y, w, h] = [record.x, record.y, record.width, record.height].map(n => Math.round(Number(n)));
  if (![x, y, w, h].every(Number.isFinite)) return null;
  if (x < 0 || y < 50 || x >= windowWidth || y >= windowHeight || w < 1 || h < 1) return null;
  return { x, y, width: Math.min(w, windowWidth - x), height: Math.min(h, windowHeight - y) };
}
