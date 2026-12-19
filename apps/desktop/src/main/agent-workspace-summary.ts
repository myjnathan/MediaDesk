// Builds the compact live workspace summary injected into every Pi Agent turn
// so the model can reference drafts, ideas, schedule, goals, the CreatorProfile,
// historical performance, the local media library and multimodal capability.
// All lookups run in parallel and fail soft.

import type {
  HarnessAnalyticsSummary,
  HarnessMediaSummary,
  HarnessMultimodalHints,
  HarnessWorkspaceSummary,
} from "../../../../packages/core/src/agent/harness-prompt.ts";
import { readCreatorProfile, summarizeCreatorProfile } from "../../../../packages/core/src/agent/creator-profile.ts";
import type {
  BestBucketTakeaway,
  TopPostTakeaway,
} from "../../../../packages/core/src/analytics/types.ts";
import { countWords } from "../../../../packages/core/src/goals/index.ts";
import type { Idea } from "../../../../packages/core/src/ideas/index.ts";
import type { ScheduleItem } from "../../../../packages/core/src/schedule/types.ts";
import { resolveImageProviderCandidates } from "./agent-multimodal-host.ts";
import type { DesktopIpcDependencies } from "./ipc-types.ts";
import { listLlmProviders } from "./llm-provider-store.ts";

const MAX_ITEMS = 5;
const HORIZON_MS = 7 * 86_400_000;
const DAY_LABELS = ["周一", "周二", "周三", "周四", "周五", "周六", "周日"];
const VISION_MODEL_HINT = /vision|gpt-4o|gemini|claude|multimodal|-vl/i;

function buildAnalyticsSummary(
  overview: Awaited<ReturnType<NonNullable<DesktopIpcDependencies["analyticsStore"]>["overview"]>>,
  draftList: ReadonlyArray<{ id: string; title: string }>,
): HarnessAnalyticsSummary {
  const titles = new Map(draftList.map((draft) => [draft.id, draft.title]));
  const topPosts = overview.takeaways
    .filter((item): item is TopPostTakeaway => item.kind === "TOP_POST")
    .slice(0, 3)
    .map((item) => ({
      title: titles.get(item.draftId) ?? item.draftId,
      platform: item.platform,
      engagementRatePct: item.engagementRate * 100,
      views: item.metrics.views,
      likes: item.metrics.likes,
      saves: item.metrics.saves,
      comments: item.metrics.comments,
    }));
  const bestBuckets = overview.takeaways
    .filter((item): item is BestBucketTakeaway => item.kind === "BEST_BUCKET")
    .slice(0, 2)
    .map((item) => ({
      platform: item.platform,
      slotLabel: `${DAY_LABELS[item.slot.dayOfWeek - 1] ?? "周?"} ${String(item.slot.hour).padStart(2, "0")}:00`,
      medianEngagementRatePct: item.medianEngagementRate * 100,
      sampleCount: item.sampleCount,
    }));
  return { totalRecords: overview.records.length, topPosts, bestBuckets };
}

function buildMediaSummary(
  assets: Awaited<ReturnType<NonNullable<DesktopIpcDependencies["mediaLibrary"]>["listAssets"]>>,
): HarnessMediaSummary {
  const folderCounts = new Map<string, number>();
  const tagCounts = new Map<string, number>();
  for (const asset of assets) {
    const folder = asset.folder || "未分类";
    folderCounts.set(folder, (folderCounts.get(folder) ?? 0) + 1);
    for (const tag of asset.tags) tagCounts.set(tag, (tagCounts.get(tag) ?? 0) + 1);
  }
  const topFolders = [...folderCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 4)
    .map(([name, count]) => ({ name, count }));
  const topTags = [...tagCounts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([tag]) => tag);
  const recentAssets = [...assets]
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, 3)
    .map((asset) => ({
      fileName: asset.fileName,
      dimensions: `${asset.width}x${asset.height}`,
      ref: asset.ref,
      hasAlt: asset.alt.trim().length > 0,
    }));
  return { totalCount: assets.length, topFolders, topTags, recentAssets };
}

function buildMultimodalHints(deps: DesktopIpcDependencies, activeModel: string): HarnessMultimodalHints {
  const captureReady = Boolean(deps.captureCardHtml);
  let aiImageReady = false;
  let aiImageProviderLabel: string | undefined;
  try {
    const { candidates } = resolveImageProviderCandidates(deps.vault);
    aiImageReady = candidates.length > 0;
    aiImageProviderLabel = candidates[0]?.name;
  } catch (error) {
    console.warn("Failed to resolve AI image providers for the workspace summary.", error);
  }
  const hints: HarnessMultimodalHints = {
    localCardsReady: captureReady,
    localCoverReady: captureReady,
    storyboardReady: captureReady,
    aiImageReady,
    activeLlmSupportsVision: VISION_MODEL_HINT.test(activeModel),
  };
  if (aiImageProviderLabel) hints.aiImageProviderLabel = aiImageProviderLabel;
  return hints;
}

export async function buildWorkspaceSummary(
  deps: DesktopIpcDependencies,
  now: Date,
): Promise<HarnessWorkspaceSummary | undefined> {
  const runtime = deps.runtime;
  if (!runtime) return undefined;
  const draftsPromise = runtime.listDrafts();
  const writingGoals = deps.writingGoals;
  const goalsPromise = writingGoals
    ? draftsPromise.then((drafts) => {
        const wordCounts: Record<string, number> = {};
        const titles: Record<string, string> = {};
        for (const draft of drafts) {
          wordCounts[draft.id] = countWords(draft.markdown);
          titles[draft.id] = draft.title;
        }
        return writingGoals.summary(wordCounts, titles);
      })
    : Promise.resolve(undefined);
  const ideasPromise: Promise<Idea[]> = deps.ideasStore
    ? deps.ideasStore.list()
    : Promise.resolve([]);
  const schedulePromise: Promise<ScheduleItem[]> = deps.scheduleStore
    ? deps.scheduleStore.list()
    : Promise.resolve([]);
  const profilePromise = deps.storage ? readCreatorProfile(deps.storage) : Promise.resolve(null);
  const analyticsPromise = deps.analyticsStore ? deps.analyticsStore.overview() : Promise.resolve(undefined);
  const mediaPromise = deps.mediaLibrary ? deps.mediaLibrary.listAssets() : Promise.resolve(undefined);
  const [drafts, goals, ideas, schedule, llm, profile, analytics, media] = await Promise.allSettled([
    draftsPromise,
    goalsPromise,
    ideasPromise,
    schedulePromise,
    Promise.resolve(listLlmProviders(deps.vault)),
    profilePromise,
    analyticsPromise,
    mediaPromise,
  ]);
  const draftList = drafts.status === "fulfilled" ? drafts.value : [];
  const ideaList = ideas.status === "fulfilled" ? ideas.value : [];
  const scheduleList = schedule.status === "fulfilled" ? schedule.value : [];
  const horizon = now.getTime() + HORIZON_MS;
  const upcoming = scheduleList
    .filter(
      (item) =>
        item.plannedAt !== null &&
        item.status !== "completed" &&
        Date.parse(item.plannedAt) >= now.getTime() &&
        Date.parse(item.plannedAt) <= horizon,
    )
    .sort((a, b) => String(a.plannedAt).localeCompare(String(b.plannedAt)))
    .slice(0, MAX_ITEMS)
    .map((item) => ({
      id: item.id,
      draftId: item.draftId,
      platform: item.platform,
      plannedAt: item.plannedAt,
      status: item.status,
    }));
  const llmState = llm.status === "fulfilled" ? llm.value : null;
  const active = llmState?.providers.find((provider) => provider.id === llmState.activeId) ?? null;
  const summary: HarnessWorkspaceSummary = {
    recentDrafts: draftList.slice(-MAX_ITEMS).reverse().map((draft) => ({
      id: draft.id,
      title: draft.title,
      words: countWords(draft.markdown),
      ...(draft.status ? { status: draft.status } : {}),
    })),
    recentIdeas: ideaList.slice(-MAX_ITEMS).reverse().map((idea) => ({
      id: idea.id,
      title: idea.title,
      tags: idea.tags,
    })),
    upcomingSchedule: upcoming,
    activeLlm: active ? { name: active.name, model: active.model } : null,
  };
  if (goals.status === "fulfilled" && goals.value) {
    summary.goals = {
      todayWords: goals.value.todayWords,
      dailyTarget: goals.value.dailyTarget,
      streak: goals.value.streak,
    };
  }
  if (profile.status === "fulfilled" && profile.value) {
    summary.creatorProfile = summarizeCreatorProfile(profile.value);
  }
  if (analytics.status === "fulfilled" && analytics.value) {
    summary.analytics = buildAnalyticsSummary(analytics.value, draftList);
  }
  if (media.status === "fulfilled" && media.value) {
    summary.mediaLibrary = buildMediaSummary(media.value);
  }
  summary.multimodalHints = buildMultimodalHints(deps, active?.model ?? "");
  return summary;
}
