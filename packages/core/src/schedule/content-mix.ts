import type { DraftTargetPlatform } from "../studio/draft-first.ts";
import type { ScheduleItem } from "./types.ts";

export const CONTENT_MIX_STORAGE_KEY = "schedule/content-mix.json";
const CONTENT_MIX_DEFAULT_WINDOW_DAYS = 7;
const CONTENT_MIX_MAX_WINDOW_DAYS = 365;
const MIX_GAP_TOLERANCE = 5;
export const UNCATEGORIZED_ID = "uncategorized";
const UNCATEGORIZED_LABEL = "未分类";
export const MAX_MIX_CATEGORY_ID = 64;
const MAX_MIX_CATEGORY_LABEL = 32;

const DAY_MS = 86_400_000;
const SHARE_SUM_EPSILON = 0.01;
const FLAG_EPSILON = 0.5;

export type ContentMixErrorCode = "INVALID_MIX_TARGETS" | "UNKNOWN_CATEGORY" | "INVALID_PAYLOAD";

export class ContentMixError extends Error {
  readonly code: ContentMixErrorCode;
  readonly detail: string;

  constructor(code: ContentMixErrorCode, message: string) {
    super(`ContentMixError: ${code}: ${message}`);
    this.name = "ContentMixError";
    this.code = code;
    this.detail = message;
  }
}

/** One category definition and its target share of a platform's schedule (percent). */
export interface MixTarget {
  categoryId: string;
  label: string;
  share: number;
}

export interface MixCategoryReport {
  categoryId: string;
  label: string;
  count: number;
  /** Actual share of in-window scheduled items, percent, two decimals. */
  share: number;
  target: number;
  delta: number;
  over: boolean;
  under: boolean;
}

export interface ContentMixReport {
  platform: DraftTargetPlatform;
  windowDays: number;
  total: number;
  categories: MixCategoryReport[];
  balanceScore: number;
}

export interface MixSuggestion {
  categoryId: string;
  label: string;
  gap: number;
}

export interface ComputeContentMixInput {
  platform: DraftTargetPlatform;
  targets: readonly MixTarget[];
  assignments: Readonly<Record<string, string>>;
  items: readonly ScheduleItem[];
  now: Date;
  windowDays?: number;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function clampWindowDays(value: unknown): number {
  if (value === undefined) return CONTENT_MIX_DEFAULT_WINDOW_DAYS;
  if (
    typeof value !== "number" ||
    !Number.isInteger(value) ||
    value < 1 ||
    value > CONTENT_MIX_MAX_WINDOW_DAYS
  ) {
    throw new ContentMixError("INVALID_PAYLOAD", `windowDays must be an integer from 1 to ${CONTENT_MIX_MAX_WINDOW_DAYS}`);
  }
  return value;
}

/** Validate and normalize a platform's target plan; shares must sum to 100. */
export function normalizeMixTargets(raw: unknown): MixTarget[] {
  if (!Array.isArray(raw) || raw.length === 0) {
    throw new ContentMixError("INVALID_MIX_TARGETS", "targets must be a non-empty array");
  }
  const seen = new Set<string>();
  const targets: MixTarget[] = [];
  let sum = 0;
  for (const entry of raw) {
    if (!entry || typeof entry !== "object") {
      throw new ContentMixError("INVALID_MIX_TARGETS", "each target must be an object");
    }
    const record = entry as Record<string, unknown>;
    const categoryId = typeof record.categoryId === "string" ? record.categoryId.trim() : "";
    const label = typeof record.label === "string" ? record.label.trim() : "";
    const share = record.share;
    if (categoryId.length === 0 || categoryId.length > MAX_MIX_CATEGORY_ID) {
      throw new ContentMixError("INVALID_MIX_TARGETS", "categoryId must be 1-64 characters");
    }
    if (categoryId === UNCATEGORIZED_ID) {
      throw new ContentMixError("INVALID_MIX_TARGETS", `categoryId ${UNCATEGORIZED_ID} is reserved`);
    }
    if (label.length === 0 || label.length > MAX_MIX_CATEGORY_LABEL) {
      throw new ContentMixError("INVALID_MIX_TARGETS", "label must be 1-32 characters");
    }
    if (seen.has(categoryId)) {
      throw new ContentMixError("INVALID_MIX_TARGETS", `duplicate categoryId: ${categoryId}`);
    }
    if (typeof share !== "number" || !Number.isFinite(share) || share < 0 || share > 100) {
      throw new ContentMixError("INVALID_MIX_TARGETS", "share must be a number from 0 to 100");
    }
    seen.add(categoryId);
    sum += share;
    targets.push({ categoryId, label, share: round2(share) });
  }
  if (Math.abs(sum - 100) > SHARE_SUM_EPSILON) {
    throw new ContentMixError("INVALID_MIX_TARGETS", "target shares must sum to 100");
  }
  return targets;
}

/**
 * Deterministic actual-versus-target mix over scheduled items whose plannedAt
 * falls inside [now, now + windowDays]. Only status "scheduled" is counted;
 * unknown or missing category assignments fall into 未分类.
 */
export function computeContentMix(input: ComputeContentMixInput): ContentMixReport {
  const nowMs = input.now instanceof Date ? input.now.getTime() : Number.NaN;
  if (!Number.isFinite(nowMs)) {
    throw new ContentMixError("INVALID_PAYLOAD", "now must be a valid date");
  }
  const windowDays = clampWindowDays(input.windowDays);
  const endMs = nowMs + windowDays * DAY_MS;
  const counts = new Map<string, number>();
  for (const target of input.targets) {
    if (!counts.has(target.categoryId)) counts.set(target.categoryId, 0);
  }
  let total = 0;
  let uncategorized = 0;
  for (const entry of input.items) {
    if (entry.platform !== input.platform || entry.status !== "scheduled") continue;
    if (typeof entry.plannedAt !== "string") continue;
    const planned = Date.parse(entry.plannedAt);
    if (!Number.isFinite(planned) || planned < nowMs || planned > endMs) continue;
    total += 1;
    const assigned = input.assignments[entry.draftId];
    if (assigned !== undefined && counts.has(assigned)) {
      counts.set(assigned, (counts.get(assigned) ?? 0) + 1);
    } else {
      uncategorized += 1;
    }
  }

  const categories: MixCategoryReport[] = input.targets.map((target) => {
    const count = counts.get(target.categoryId) ?? 0;
    const share = total === 0 ? 0 : round2((count / total) * 100);
    const delta = round2(share - target.share);
    return {
      categoryId: target.categoryId,
      label: target.label,
      count,
      share,
      target: round2(target.share),
      delta,
      over: delta > FLAG_EPSILON,
      under: delta < -FLAG_EPSILON,
    };
  });
  const uncategorizedShare = total === 0 ? 0 : round2((uncategorized / total) * 100);
  categories.push({
    categoryId: UNCATEGORIZED_ID,
    label: UNCATEGORIZED_LABEL,
    count: uncategorized,
    share: uncategorizedShare,
    target: 0,
    delta: uncategorizedShare,
    over: uncategorizedShare > FLAG_EPSILON,
    under: false,
  });

  const imbalance = categories.reduce((sum, entry) => sum + Math.abs(entry.delta), 0);
  const balanceScore = total === 0 ? 100 : Math.max(0, Math.min(100, Math.round(100 - imbalance / 2)));
  return { platform: input.platform, windowDays, total, categories, balanceScore };
}

/**
 * The category most under its target (largest positive target-minus-actual gap),
 * or null when every category sits inside the tolerance band.
 */
export function suggestCategory(
  report: ContentMixReport,
  tolerance: number = MIX_GAP_TOLERANCE,
): MixSuggestion | null {
  let best: MixSuggestion | null = null;
  for (const entry of report.categories) {
    if (entry.categoryId === UNCATEGORIZED_ID) continue;
    const gap = round2(entry.target - entry.share);
    if (gap <= tolerance) continue;
    if (
      best === null ||
      gap > best.gap ||
      (gap === best.gap && entry.categoryId < best.categoryId)
    ) {
      best = { categoryId: entry.categoryId, label: entry.label, gap };
    }
  }
  return best;
}
