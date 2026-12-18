// Builds the compact live workspace summary injected into every Pi Agent turn
// so the model can reference drafts, ideas, schedule and goals without a first
// round of tool calls. All lookups run in parallel and fail soft.

import type { HarnessWorkspaceSummary } from "../../../../packages/core/src/agent/harness-prompt.ts";
import { countWords } from "../../../../packages/core/src/goals/index.ts";
import type { Idea } from "../../../../packages/core/src/ideas/index.ts";
import type { ScheduleItem } from "../../../../packages/core/src/schedule/types.ts";
import type { DesktopIpcDependencies } from "./ipc-types.ts";
import { listLlmProviders } from "./llm-provider-store.ts";

const MAX_ITEMS = 5;
const HORIZON_MS = 7 * 86_400_000;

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
  const [drafts, goals, ideas, schedule, llm] = await Promise.allSettled([
    draftsPromise,
    goalsPromise,
    ideasPromise,
    schedulePromise,
    Promise.resolve(listLlmProviders(deps.vault)),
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
  return summary;
}
