import type { AccountMetricSnapshot, PlatformId } from "./platforms.ts";

export const DOUYIN_PROFILE_URL =
  "https://creator.douyin.com/web/api/media/user/info/?aid=1128";
export const DOUYIN_ITEM_LIST_URL =
  "https://creator.douyin.com/web/api/creator/item/list?count=50&order_by=1&fields=metrics,review,visibility&need_cooperation=true&need_long_article=true";
export const DOUYIN_CONTEXT_URL = "https://creator.douyin.com/";
export const DOUYIN_UPLOAD_URL =
  "https://creator.douyin.com/creator-micro/content/upload";
export const DOUYIN_ITEM_LIMIT = 50;

type JsonRecord = Record<string, unknown>;

function asRecord(value: unknown): JsonRecord {
  return typeof value === "object" && value !== null ? (value as JsonRecord) : {};
}

function asCount(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return undefined;
}

export interface DouyinProfile {
  accountName: string;
  followers: number;
}

export function parseDouyinProfile(payload: unknown): DouyinProfile {
  const userInfo = asRecord(asRecord(payload).user_info);
  return {
    accountName: typeof userInfo.nickname === "string" ? userInfo.nickname : "",
    followers: asCount(userInfo.follower_count) ?? 0,
  };
}

export interface DouyinStats {
  viewsLast7d: number;
}

export function parseDouyinItemList(payload: unknown): DouyinStats {
  const record = asRecord(payload);
  const raw = record.item_list ?? record.items;
  const items = Array.isArray(raw) ? raw.slice(0, DOUYIN_ITEM_LIMIT) : [];
  let viewsLast7d = 0;
  for (const item of items) {
    const metrics = asRecord(asRecord(item).metrics);
    viewsLast7d += asCount(metrics.play_count) ?? 0;
  }
  return { viewsLast7d };
}

export function buildDouyinSnapshot(
  profile: DouyinProfile,
  stats: DouyinStats,
  platform: PlatformId = "douyin",
  syncedAt: string = new Date().toISOString(),
): AccountMetricSnapshot {
  return {
    platform,
    accountName: profile.accountName,
    followers: profile.followers,
    viewsLast7d: stats.viewsLast7d,
    syncedAt,
  };
}

export function buildDouyinSnapshotScript(): string {
  return `(async () => {
  const profileResponse = await fetch(${JSON.stringify(DOUYIN_PROFILE_URL)}, { credentials: "include" });
  const listResponse = await fetch(${JSON.stringify(DOUYIN_ITEM_LIST_URL)}, { credentials: "include" });
  const profile = profileResponse.ok ? await profileResponse.json() : null;
  const itemList = listResponse.ok ? await listResponse.json() : null;
  return {
    profileStatus: profileResponse.status,
    listStatus: listResponse.status,
    profile,
    itemList,
  };
})()`;
}

export interface DouyinDraftInput {
  title: string;
  body: string;
}

export interface DouyinDraftScriptResult {
  filledTitle: boolean;
  savedAsDraft: boolean;
  remoteDraftId?: string;
}

export function buildDouyinDraftScript(input: DouyinDraftInput): string {
  return `(async () => {
  const titleText = ${JSON.stringify(input.title)};
  const bodyText = ${JSON.stringify(input.body)};
  const titleEl = document.querySelector('input[placeholder*="填写作品标题"]') || document.querySelector('input[placeholder*="标题"]');
  if (titleEl) {
    titleEl.value = titleText;
    titleEl.dispatchEvent(new Event("input", { bubbles: true }));
    titleEl.dispatchEvent(new Event("change", { bubbles: true }));
  }
  const bodyEl = document.querySelector('[contenteditable="true"]') || document.querySelector(".editor-kit-container [contenteditable]");
  if (bodyEl) {
    bodyEl.textContent = bodyText;
    bodyEl.dispatchEvent(new Event("input", { bubbles: true }));
  }
  let savedAsDraft = false;
  const buttons = Array.from(document.querySelectorAll("button, span, div"));
  const draftButton = buttons.find((el) => {
    const text = (el.textContent || "").trim();
    return text === "暂存离开" || text === "存草稿";
  });
  if (draftButton) {
    draftButton.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    savedAsDraft = true;
  }
  const creationId = window.__DOUYIN_CREATION_ID__;
  return creationId
    ? { filledTitle: Boolean(titleEl), savedAsDraft, remoteDraftId: String(creationId) }
    : { filledTitle: Boolean(titleEl), savedAsDraft };
})()`;
}
