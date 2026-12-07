import type { DraftTargetPlatform } from "../studio/draft-first.ts";
import type { ScheduleItem } from "./types.ts";

const FEED_PLATFORMS = ["xiaohongshu", "x", "douyin", "wechat-mp"] as const;

export type FeedPlatform = (typeof FEED_PLATFORMS)[number];

export interface FeedLayoutProfile {
  platform: FeedPlatform;
  mode: "grid" | "list";
  columns: number;
  aspectRatio: string;
  aspectValue: number;
}

const FEED_LAYOUTS: Record<FeedPlatform, FeedLayoutProfile> = {
  xiaohongshu: { platform: "xiaohongshu", mode: "grid", columns: 3, aspectRatio: "3:4", aspectValue: 0.75 },
  x: { platform: "x", mode: "grid", columns: 3, aspectRatio: "1:1", aspectValue: 1 },
  douyin: { platform: "douyin", mode: "grid", columns: 2, aspectRatio: "3:4", aspectValue: 0.75 },
  "wechat-mp": { platform: "wechat-mp", mode: "list", columns: 1, aspectRatio: "2.35:1", aspectValue: 2.35 },
};

export class FeedPlanError extends Error {
  readonly code: string;
  readonly detail: string;

  constructor(code: string, message: string) {
    super(`FeedPlanError: ${code}: ${message}`);
    this.name = "FeedPlanError";
    this.code = code;
    this.detail = message;
  }
}

export interface FeedDraftSource {
  id: string;
  title: string;
  markdown: string;
}

export type FeedCover =
  | { kind: "asset"; assetId: string; source: "override" | "draft" }
  | { kind: "title-card"; title: string };

/** Feed-eligible schedule statuses: upcoming posts that have not published yet. */
export type FeedTileStatus = "scheduled" | "ready_in_draftbox";

export interface FeedTile {
  scheduleId: string;
  draftId: string;
  title: string;
  plannedAt: string;
  status: FeedTileStatus;
  cover: FeedCover;
}

export interface FeedPlan {
  platform: FeedPlatform;
  layout: FeedLayoutProfile;
  tiles: FeedTile[];
}

export interface BuildFeedPlanInput {
  platform: DraftTargetPlatform;
  items: readonly ScheduleItem[];
  drafts: readonly FeedDraftSource[];
  overrides?: Readonly<Record<string, string>>;
}

export interface FeedReorderUpdate {
  id: string;
  plannedAt: string;
  previousPlannedAt: string;
}

export interface FeedReorderPlan {
  platform: FeedPlatform;
  updates: FeedReorderUpdate[];
}

export interface PlanFeedReorderInput {
  platform: DraftTargetPlatform;
  items: readonly ScheduleItem[];
  orderedIds: readonly string[];
}

export interface FeedPlannedAtApplier {
  applyPlannedAt(updates: ReadonlyArray<{ id: string; plannedAt: string }>): Promise<unknown>;
}

function isFeedPlatform(value: unknown): value is FeedPlatform {
  return typeof value === "string" && (FEED_PLATFORMS as readonly string[]).includes(value);
}

/** First `asset://` image markdown outside fenced code blocks, or null. */
export function firstAssetImageId(markdown: string): string | null {
  if (typeof markdown !== "string" || markdown.length === 0) return null;
  const pattern = /!\[[^\]]*\]\(\s*asset:\/\/([^)\s"']+)/g;
  let fenced = false;
  for (const line of markdown.split("\n")) {
    if (/^\s{0,3}(```+|~~~+)/.test(line)) {
      fenced = !fenced;
      continue;
    }
    if (fenced) continue;
    pattern.lastIndex = 0;
    const match = pattern.exec(line);
    if (match && match[1]!.length > 0) return match[1]!;
  }
  return null;
}

function parsePlannedAt(value: string | null): number | null {
  if (typeof value !== "string" || value.length === 0) return null;
  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? null : parsed;
}

interface ScoredTile {
  tile: FeedTile;
  epoch: number;
}

function compareByPlanned(a: ScoredTile, b: ScoredTile): number {
  if (a.epoch !== b.epoch) return a.epoch - b.epoch;
  return a.tile.scheduleId < b.tile.scheduleId ? -1 : a.tile.scheduleId > b.tile.scheduleId ? 1 : 0;
}

export function buildFeedPlan(input: BuildFeedPlanInput): FeedPlan {
  if (!isFeedPlatform(input.platform)) {
    throw new FeedPlanError("INVALID_FEED_PLATFORM", `unsupported feed platform: ${String(input.platform)}`);
  }
  const platform = input.platform;
  const drafts = new Map<string, FeedDraftSource>();
  for (const draft of input.drafts) drafts.set(draft.id, draft);
  const overrides = input.overrides ?? {};
  const scored: ScoredTile[] = [];
  for (const item of input.items) {
    if (item.platform !== platform) continue;
    if (item.status !== "scheduled" && item.status !== "ready_in_draftbox") continue;
    const epoch = parsePlannedAt(item.plannedAt);
    if (epoch === null) continue;
    const draft = drafts.get(item.draftId);
    const title = draft && draft.title.length > 0 ? draft.title : "未命名草稿";
    const override = overrides[item.id];
    let cover: FeedCover;
    if (typeof override === "string" && override.length > 0) {
      cover = { kind: "asset", assetId: override, source: "override" };
    } else {
      const assetId = draft ? firstAssetImageId(draft.markdown) : null;
      cover = assetId
        ? { kind: "asset", assetId, source: "draft" }
        : { kind: "title-card", title };
    }
    scored.push({
      tile: {
        scheduleId: item.id,
        draftId: item.draftId,
        title,
        plannedAt: item.plannedAt as string,
        status: item.status,
        cover,
      },
      epoch,
    });
  }
  scored.sort(compareByPlanned);
  return {
    platform,
    layout: { ...FEED_LAYOUTS[platform] },
    tiles: scored.map((entry) => entry.tile),
  };
}

export function planFeedReorder(input: PlanFeedReorderInput): FeedReorderPlan {
  if (!isFeedPlatform(input.platform)) {
    throw new FeedPlanError("INVALID_FEED_PLATFORM", `unsupported feed platform: ${String(input.platform)}`);
  }
  const orderedIds = Array.isArray(input.orderedIds) ? input.orderedIds : [];
  if (orderedIds.length === 0) {
    throw new FeedPlanError("INVALID_FEED_ORDER", "orderedIds must not be empty");
  }
  const seen = new Set<string>();
  const selected: ScheduleItem[] = [];
  for (const id of orderedIds) {
    if (typeof id !== "string" || id.length === 0 || seen.has(id)) {
      throw new FeedPlanError("INVALID_FEED_ORDER", `duplicate or invalid schedule id: ${String(id)}`);
    }
    seen.add(id);
    const item = input.items.find((candidate) => candidate.id === id);
    if (!item) throw new FeedPlanError("INVALID_FEED_ORDER", `unknown schedule item: ${id}`);
    if (item.platform !== input.platform) {
      throw new FeedPlanError("INVALID_FEED_ORDER", `schedule item ${id} belongs to another platform`);
    }
    if (item.status !== "scheduled" || parsePlannedAt(item.plannedAt) === null) {
      throw new FeedPlanError("INVALID_FEED_ORDER", `schedule item ${id} is not a scheduled post with a time`);
    }
    selected.push(item);
  }
  const slots = selected
    .map((item) => item.plannedAt as string)
    .sort((a, b) => {
      const left = parsePlannedAt(a)!;
      const right = parsePlannedAt(b)!;
      return left !== right ? left - right : a < b ? -1 : a > b ? 1 : 0;
    });
  const updates: FeedReorderUpdate[] = [];
  selected.forEach((item, index) => {
    const plannedAt = slots[index]!;
    if (plannedAt !== item.plannedAt) {
      updates.push({ id: item.id, plannedAt, previousPlannedAt: item.plannedAt as string });
    }
  });
  return { platform: input.platform, updates };
}

/** Applies only plannedAt values; content, status and every other item stay put. */
export async function applyFeedReorder(
  plan: FeedReorderPlan,
  store: FeedPlannedAtApplier,
): Promise<void> {
  if (plan.updates.length === 0) return;
  await store.applyPlannedAt(plan.updates.map(({ id, plannedAt }) => ({ id, plannedAt })));
}
