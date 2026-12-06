import type { AccountMetricSnapshot, PlatformId } from "./platforms.ts";

export const XHS_PROFILE_URL =
  "https://creator.xiaohongshu.com/api/galaxy/creator/home/personal_info";
export const XHS_STATS_URL =
  "https://creator.xiaohongshu.com/api/galaxy/creator/data/note_detail_new";
export const XHS_CONTEXT_URL = "https://creator.xiaohongshu.com/new/home";
export const XHS_PUBLISH_URL =
  "https://creator.xiaohongshu.com/publish/publish?from=menu_left&target=image";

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

export interface XhsProfile {
  accountName: string;
  followers: number;
}

export function parseXhsProfile(payload: unknown): XhsProfile {
  const data = asRecord(asRecord(payload).data);
  return {
    accountName: typeof data.name === "string" ? data.name : "",
    followers: asCount(data.fans_count) ?? 0,
  };
}

export interface XhsStats {
  viewsLast7d: number;
  likes: number;
  collects: number;
}

export function parseXhsStats(payload: unknown): XhsStats {
  const data = asRecord(asRecord(payload).data);
  const seven = asRecord(data.seven);
  return {
    viewsLast7d: asCount(seven.view_count) ?? 0,
    likes: asCount(seven.like_count) ?? 0,
    collects: asCount(seven.collect_count) ?? 0,
  };
}

export function buildXhsSnapshot(
  profile: XhsProfile,
  stats: XhsStats,
  platform: PlatformId = "xiaohongshu",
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

export function buildXhsSnapshotScript(): string {
  return `(async () => {
  const profileResponse = await fetch(${JSON.stringify(XHS_PROFILE_URL)}, { credentials: "include" });
  const statsResponse = await fetch(${JSON.stringify(XHS_STATS_URL)}, { credentials: "include" });
  const profile = profileResponse.ok ? await profileResponse.json() : null;
  const stats = statsResponse.ok ? await statsResponse.json() : null;
  return {
    profileStatus: profileResponse.status,
    statsStatus: statsResponse.status,
    profile,
    stats,
  };
})()`;
}

export interface XhsDraftInput {
  title: string;
  body: string;
}

export interface XhsDraftScriptResult {
  filledTitle: boolean;
  savedAsDraft: boolean;
  remoteDraftId?: string;
}

export function buildXhsPublishDraftScript(input: XhsDraftInput): string {
  return `(async () => {
  const titleText = ${JSON.stringify(input.title)};
  const bodyText = ${JSON.stringify(input.body)};
  const titleSelectors = [
    '[contenteditable="true"][placeholder*="标题"]',
    'input[placeholder*="标题"]',
    'input[maxlength="20"]',
  ];
  let titleEl = null;
  for (const selector of titleSelectors) {
    titleEl = document.querySelector(selector);
    if (titleEl) break;
  }
  if (titleEl) {
    if (titleEl instanceof HTMLInputElement || titleEl instanceof HTMLTextAreaElement) {
      titleEl.value = titleText;
    } else {
      titleEl.textContent = titleText;
    }
    titleEl.dispatchEvent(new Event("input", { bubbles: true }));
    titleEl.dispatchEvent(new Event("change", { bubbles: true }));
  }
  const bodyEl = document.querySelector(".tiptap.ProseMirror") || document.querySelector('[contenteditable="true"]');
  if (bodyEl) {
    bodyEl.textContent = bodyText;
    bodyEl.dispatchEvent(new Event("input", { bubbles: true }));
  }
  let savedAsDraft = false;
  const publish = document.querySelector("xhs-publish-btn");
  const instance = publish && (publish.__vue__ || publish._instance);
  for (const method of ["_onSaveDraft", "_onSave", "_onDraft"]) {
    if (instance && typeof instance[method] === "function") {
      await instance[method]();
      savedAsDraft = true;
      break;
    }
  }
  if (!savedAsDraft) {
    const buttons = Array.from(document.querySelectorAll("button, span, div"));
    const draftButton = buttons.find((el) => {
      const text = (el.textContent || "").trim();
      return text === "暂存离开" || text === "存草稿";
    });
    if (draftButton) {
      draftButton.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      savedAsDraft = true;
    }
  }
  const remoteDraftId = window.__XHS_DRAFT_ID__;
  return remoteDraftId ? { filledTitle: Boolean(titleEl), savedAsDraft, remoteDraftId } : { filledTitle: Boolean(titleEl), savedAsDraft };
})()`;
}
