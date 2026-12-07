import assert from "node:assert/strict";
import test from "node:test";
import { createIpcHandlers } from "../apps/desktop/src/main/index.ts";
import { expectError, expectOk, makeHarness } from "./helpers/ipc-base-harness.ts";
import { MediaDeskRuntime } from "../packages/core/src/facade/media-desk-runtime.ts";
import {
  applyWordDelta,
  buildGoalsSummary,
  computeDaysLeft,
  computeDeadlinePace,
  computeStreak,
  countWords,
  EMPTY_GOALS_STATE,
  GoalError,
  GOALS_STORAGE_KEY,
  localDateKey,
  previousDateKey,
  resolveDeadlineDateKey,
  WritingGoalsStore,
  type DraftDeadlineGoal,
  type GoalsLedgerState,
  type GoalsSummary,
} from "../packages/core/src/goals/index.ts";
import { MemoryStorageDriver } from "../packages/core/src/storage/storage-driver.ts";

const BASE = new Date("2026-12-07T08:00:00.000Z"); // 2026-12-07 16:00 Asia/Shanghai
const ZONE = "Asia/Shanghai";

function emptyState(): GoalsLedgerState {
  return { ...EMPTY_GOALS_STATE, activity: {}, baselines: {}, deadlines: {} };
}

test("countWords is deterministic and CJK-aware", () => {
  assert.equal(countWords("你好世界 hello world"), 6);
  assert.equal(countWords("   ，。!?  "), 0);
  assert.equal(countWords("2026年 3个😀 tips"), 5);
  assert.equal(countWords("hello-world"), 1);
  assert.equal(countWords("hello - world"), 2);
  assert.equal(countWords(""), 0);
  assert.equal(countWords("日本語のテスト"), 7);
  assert.deepEqual([countWords("你好世界 hello world"), countWords("你好世界 hello world")], [6, 6]);
});

test("recordDraftSave applies only positive per-draft deltas keyed by local date", async () => {
  let clock = new Date(BASE);
  const store = new WritingGoalsStore({
    storage: new MemoryStorageDriver(),
    now: () => clock,
    timeZone: ZONE,
  });

  await store.recordDraftSave("draft-1", 100);
  await store.recordDraftSave("draft-1", 160);
  await store.recordDraftSave("draft-1", 160);
  await store.recordDraftSave("draft-1", 140);

  let state = await store.getState();
  assert.equal(state.activity["2026-12-07"], 160, "only the 100->160 delta is counted, then zero");
  assert.equal(state.baselines["draft-1"], 140, "baseline follows the latest count");

  // Next day baselines from 140, so 200 words adds 60.
  clock = new Date("2026-12-08T08:00:00.000Z");
  await store.recordDraftSave("draft-1", 200);
  // Two drafts edited the same day sum into one day's total.
  await store.recordDraftSave("draft-2", 50);

  state = await store.getState();
  assert.equal(state.activity["2026-12-08"], 110);
  assert.equal(state.activity["2026-12-07"], 160);

  assert.deepEqual(
    applyWordDelta(emptyState(), "d", 100, "2026-12-07").activity,
    { "2026-12-07": 100 },
  );
});

test("recordDraftSave lands 23:59:30 and 00:00:30 on the correct Asia/Shanghai days", async () => {
  let clock = new Date("2026-12-07T15:59:30.000Z"); // 23:59:30 local
  const store = new WritingGoalsStore({
    storage: new MemoryStorageDriver(),
    now: () => clock,
    timeZone: ZONE,
  });
  await store.recordDraftSave("draft-1", 10);
  clock = new Date("2026-12-07T16:00:30.000Z"); // 00:00:30 next local day
  await store.recordDraftSave("draft-1", 25);

  const state = await store.getState();
  assert.equal(state.activity["2026-12-07"], 10);
  assert.equal(state.activity["2026-12-08"], 15);
  assert.equal(localDateKey(new Date("2026-12-07T15:59:30.000Z"), ZONE), "2026-12-07");
  assert.equal(localDateKey(new Date("2026-12-07T16:00:30.000Z"), ZONE), "2026-12-08");
  assert.equal(previousDateKey("2026-12-08"), "2026-12-07");
  assert.equal(previousDateKey("2026-01-01"), "2025-12-31");
});

test("computeStreak keeps yesterday alive when today is unmet but breaks on a missed day", () => {
  const now = new Date("2026-12-07T08:00:00.000Z");
  assert.equal(
    computeStreak({ "2026-12-05": 500, "2026-12-06": 500, "2026-12-07": 100 }, 500, now, ZONE),
    2,
    "an unmet today does not reset yesterday's streak",
  );
  assert.equal(
    computeStreak({ "2026-12-05": 500, "2026-12-07": 500 }, 500, now, ZONE),
    1,
    "a fully missed prior day breaks the streak",
  );
  assert.equal(computeStreak({}, 500, now, ZONE), 0);
  assert.equal(computeStreak({ "2026-12-07": 500 }, 0, now, ZONE), 0);
});

test("computeDeadlinePace returns daysLeft, ceil required/day, and status vs the daily target", () => {
  const now = new Date("2026-12-07T00:00:00.000Z");
  const deadline = new Date(now.getTime() + 4 * 86_400_000).toISOString();
  const pace = (dailyTarget: number) =>
    computeDeadlinePace({ targetWords: 3000, currentWords: 1800, deadline, now, dailyTarget, timeZone: ZONE });

  const onTrack = pace(300);
  assert.deepEqual(onTrack, {
    remainingWords: 1200,
    daysLeft: 4,
    requiredPerDay: 300,
    status: "on-track",
  });
  assert.equal(pace(500).status, "ahead");
  assert.equal(pace(200).status, "behind");
  assert.equal(
    computeDeadlinePace({ targetWords: 3000, currentWords: 3000, deadline, now, dailyTarget: 300, timeZone: ZONE }).status,
    "done",
  );
  assert.equal(
    computeDeadlinePace({ targetWords: 3000, currentWords: 0, deadline: now.toISOString(), now, dailyTarget: 300, timeZone: ZONE }).status,
    "overdue",
  );

  for (const input of [
    { targetWords: 3000.5, currentWords: 1800, deadline, now, dailyTarget: 300, timeZone: ZONE },
    { targetWords: 3000, currentWords: 1800, deadline: "not-a-date", now, dailyTarget: 300, timeZone: ZONE },
  ]) {
    assert.throws(
      () => computeDeadlinePace(input as never),
      (error: unknown) => error instanceof GoalError && error.code === "GOAL_INVALID_PAYLOAD",
    );
  }
});

test("date-only deadlines resolve as local calendar dates across UTC offsets", () => {
  // UTC-8: 20:00 on 2026-12-07 local (04:00Z on the 8th) picking tomorrow.
  assert.equal(
    computeDaysLeft("2026-12-08", new Date("2026-12-08T04:00:00.000Z"), "America/Los_Angeles"),
    1,
  );
  // UTC+8: 23:59:30 on 2026-12-07 local picking tomorrow.
  assert.equal(
    computeDaysLeft("2026-12-08", new Date("2026-12-07T15:59:30.000Z"), "Asia/Shanghai"),
    1,
  );
  // UTC+8: 00:00:30 on 2026-12-08 local picking today -> 0 (rejected, not overdue).
  assert.equal(
    computeDaysLeft("2026-12-08", new Date("2026-12-07T16:00:30.000Z"), "Asia/Shanghai"),
    0,
  );
  // Absolute instants still resolve to their calendar day in the zone (4 days out).
  assert.equal(
    computeDaysLeft("2026-12-11T00:00:00.000Z", new Date("2026-12-07T00:00:00.000Z"), ZONE),
    4,
  );
  assert.equal(resolveDeadlineDateKey("2026-12-08", "America/Los_Angeles"), "2026-12-08");
  assert.throws(
    () => computeDaysLeft("2026-02-30", new Date("2026-02-01T00:00:00.000Z"), "UTC"),
    (error: unknown) => error instanceof GoalError && error.code === "GOAL_INVALID_PAYLOAD",
  );
});

test("setDeadline accepts a date-only tomorrow west of UTC late in the day", async () => {
  const storage = new MemoryStorageDriver();
  const store = new WritingGoalsStore({
    storage,
    now: () => new Date("2026-12-08T04:00:00.000Z"), // 20:00 on 2026-12-07 in America/Los_Angeles
    timeZone: "America/Los_Angeles",
  });
  await store.setDeadline({ draftId: "d", targetWords: 100, currentWords: 0, deadline: "2026-12-08" });
  const state = await store.getState();
  assert.equal(state.deadlines["d"]?.deadline, "2026-12-08");
  assert.equal(
    (await store.summary({}, {})).deadlines[0]?.daysLeft,
    1,
  );
});

test("setDeadline rejects target-reached, today, past, and malformed payloads without writing", async () => {
  const writes: string[] = [];
  const driver = new MemoryStorageDriver();
  const storage = {
    readJson: <T,>(key: string) => driver.readJson<T>(key),
    writeJson: (key: string, value: unknown) => {
      writes.push(key);
      return driver.writeJson(key, value);
    },
  };
  let clock = new Date(BASE);
  const store = new WritingGoalsStore({ storage, now: () => clock, timeZone: ZONE });

  const future = new Date(clock.getTime() + 4 * 86_400_000).toISOString();
  const cases: Array<Record<string, unknown>> = [
    { draftId: "d", targetWords: 100, deadline: future, currentWords: 100 },
    { draftId: "d", targetWords: 100, deadline: future, currentWords: 200 },
    { draftId: "d", targetWords: 100, deadline: new Date(BASE).toISOString(), currentWords: 0 },
    { draftId: "d", targetWords: 100, deadline: "2026-12-01T00:00:00.000Z", currentWords: 0 },
    { draftId: "d", targetWords: 100.5, deadline: future, currentWords: 0 },
    { draftId: "d", targetWords: 100, deadline: "not-a-date", currentWords: 0 },
  ];
  for (const payload of cases) {
    await assert.rejects(
      () => store.setDeadline(payload as never),
      (error: unknown) => error instanceof GoalError && error.code === "GOAL_INVALID_PAYLOAD",
    );
  }
  assert.deepEqual(writes, [], "invalid deadlines never touch storage");

  clock = new Date(BASE);
  await store.setDeadline({ draftId: "d", targetWords: 100, deadline: future, currentWords: 0 });
  assert.deepEqual(writes, [GOALS_STORAGE_KEY]);
});

test("goals IPC records saves, validates deadlines, and never pushes or schedules", async () => {
  const base = await makeHarness();
  const storage = new MemoryStorageDriver();
  let clock = new Date(BASE);
  const pushes: unknown[] = [];
  const goals = new WritingGoalsStore({ storage, now: () => clock, timeZone: ZONE });
  const runtime = new MediaDeskRuntime({
    storage,
    now: () => clock,
    writingGoals: goals,
    draftTransport: {
      pushToDraftBox: async (input) => {
        pushes.push(input);
        return { remoteDraftId: "remote-1" };
      },
    },
  });
  const handlers = createIpcHandlers({ ...base.deps, runtime, storage, writingGoals: goals });
  const draft = await runtime.createDraft({ title: "目标草稿", markdown: "" });

  let summary = expectOk<GoalsSummary>(await handlers["goals:summary"](undefined));
  assert.equal(summary.dailyTarget, 0);
  assert.equal(summary.todayWords, 0);
  assert.deepEqual(summary.deadlines, []);

  summary = expectOk<GoalsSummary>(await handlers["goals:set-daily-target"]({ targetWords: 500 }));
  assert.equal(summary.dailyTarget, 500);

  await runtime.saveDraft(draft.id, { markdown: "你好世界 hello world" });
  summary = expectOk<GoalsSummary>(await handlers["goals:summary"](undefined));
  assert.equal(summary.todayWords, 6);
  assert.equal(summary.progress, 6 / 500);

  assert.equal(
    expectError(await handlers["goals:set-deadline"]({ draftId: "missing", targetWords: 3000, deadline: new Date(clock.getTime() + 4 * 86_400_000).toISOString() })).code,
    "GOAL_INVALID_PAYLOAD",
  );
  assert.equal(
    expectError(await handlers["goals:set-deadline"]({ draftId: draft.id, targetWords: 5, deadline: new Date(clock.getTime() + 4 * 86_400_000).toISOString() })).code,
    "GOAL_INVALID_PAYLOAD",
  );
  assert.equal(
    expectError(await handlers["goals:set-deadline"]({ draftId: draft.id, targetWords: 3000, deadline: "nope" })).code,
    "GOAL_INVALID_PAYLOAD",
  );

  const deadline = new Date(clock.getTime() + 4 * 86_400_000).toISOString();
  summary = expectOk<GoalsSummary>(
    await handlers["goals:set-deadline"]({ draftId: draft.id, targetWords: 3000, deadline }),
  );
  const goal = summary.deadlines[0]!;
  assert.equal(goal.draftId, draft.id);
  assert.equal(goal.title, "目标草稿");
  assert.equal(goal.currentWords, 6);
  assert.equal(goal.daysLeft, 4);
  assert.equal(goal.requiredPerDay, Math.ceil((3000 - 6) / 4));
  assert.equal(goal.status, "behind");

  summary = expectOk<GoalsSummary>(await handlers["goals:remove-deadline"]({ draftId: draft.id }));
  assert.deepEqual(summary.deadlines, []);
  assert.equal(pushes.length, 0, "goals flows never push or schedule drafts");
});

test("buildGoalsSummary orders deadlines by days left and reports met-target progress", () => {
  const deadlines: Record<string, DraftDeadlineGoal> = {
    b: { targetWords: 2000, deadline: "2026-12-20T08:00:00.000Z" },
    a: { targetWords: 1000, deadline: "2026-12-10T08:00:00.000Z" },
  };
  const state: GoalsLedgerState = {
    dailyTarget: 300,
    activity: { "2026-12-07": 400 },
    baselines: {},
    deadlines,
  };
  const summary = buildGoalsSummary(state, {
    now: BASE,
    timeZone: ZONE,
    wordCounts: { a: 100, b: 0 },
    titles: { a: "甲", b: "乙" },
  });
  assert.equal(summary.todayWords, 400);
  assert.equal(summary.metTarget, true);
  assert.equal(summary.streak, 1);
  assert.deepEqual(summary.deadlines.map((item) => item.draftId), ["a", "b"]);
});
