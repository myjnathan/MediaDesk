import assert from "node:assert/strict";
import test from "node:test";
import { createIpcHandlers } from "../apps/desktop/src/main/index.ts";
import {
  CONTENT_MIX_STORAGE_KEY,
  ContentMixError,
  ContentMixStore,
  SCHEDULE_STORAGE_KEY,
  ScheduleQueueStore,
  ScheduleStore,
  UNCATEGORIZED_ID,
  computeContentMix,
  suggestCategory,
  type MixTarget,
  type ScheduleItem,
} from "../packages/core/src/schedule/index.ts";
import { MemoryStorageDriver } from "../packages/core/src/storage/storage-driver.ts";
import { expectError, expectOk } from "./helpers/ipc-base-harness.ts";
import { makeStudioHarness } from "./helpers/ipc-studio-harness.ts";

const NOW = new Date("2026-12-07T00:00:00.000Z");
const DAY = 86_400_000;
const PLATFORM = "xiaohongshu" as const;

const TARGETS: MixTarget[] = [
  { categoryId: "howto", label: "干货", share: 40 },
  { categoryId: "product", label: "产品", share: 30 },
  { categoryId: "daily", label: "日常", share: 20 },
  { categoryId: "engage", label: "互动", share: 10 },
];

function item(overrides: Partial<ScheduleItem> & { id: string; draftId: string }): ScheduleItem {
  return {
    platform: PLATFORM,
    plannedAt: new Date(NOW.getTime() + DAY).toISOString(),
    status: "scheduled",
    guardrailPassed: false,
    createdAt: NOW.toISOString(),
    updatedAt: NOW.toISOString(),
    ...overrides,
  };
}

function makeStore() {
  const driver = new MemoryStorageDriver();
  const writes: string[] = [];
  const storage = {
    readJson: <T,>(key: string) => driver.readJson<T>(key),
    writeJson: (key: string, value: unknown) => {
      writes.push(key);
      return driver.writeJson(key, value);
    },
  };
  const scheduleStore = new ScheduleStore(storage, { now: () => NOW });
  const queueStore = new ScheduleQueueStore({ storage, scheduleStore, now: () => NOW });
  const store = new ContentMixStore({ storage, scheduleStore, now: () => NOW });
  return { driver, writes, storage, scheduleStore, queueStore, store };
}

function reportOf(store: ContentMixStore) {
  return store.report({ platform: PLATFORM, windowDays: 7 });
}

test("computeContentMix returns exact counts, shares, deltas and a balance score", () => {
  const assignments: Record<string, string> = {
    h1: "howto",
    h2: "howto",
    h3: "howto",
    h4: "howto",
    p1: "product",
    p2: "product",
    p3: "product",
    gone: "deleted-category",
  };
  const inWindow = [
    item({ id: "1", draftId: "h1" }),
    item({ id: "2", draftId: "h2" }),
    item({ id: "3", draftId: "h3" }),
    item({ id: "4", draftId: "h4" }),
    item({ id: "5", draftId: "p1" }),
    item({ id: "6", draftId: "p2" }),
    item({ id: "7", draftId: "p3" }),
    item({ id: "8", draftId: "u1" }),
    item({ id: "9", draftId: "gone" }),
  ];
  const excluded = [
    item({ id: "10", draftId: "u2", plannedAt: new Date(NOW.getTime() - DAY).toISOString() }),
    item({ id: "11", draftId: "u2", plannedAt: new Date(NOW.getTime() + 8 * DAY).toISOString() }),
    item({ id: "12", draftId: "h1", status: "draft" }),
    item({ id: "13", draftId: "h1", status: "completed" }),
    item({ id: "14", draftId: "h1", status: "attention_needed" }),
    item({ id: "15", draftId: "h1", platform: "douyin" }),
  ];

  const report = computeContentMix({
    platform: PLATFORM,
    targets: TARGETS,
    assignments,
    items: [...inWindow, ...excluded],
    now: NOW,
    windowDays: 7,
  });

  assert.equal(report.platform, PLATFORM);
  assert.equal(report.windowDays, 7);
  assert.equal(report.total, 9);
  assert.deepEqual(
    report.categories.map((entry) => [entry.categoryId, entry.count, entry.share]),
    [
      ["howto", 4, 44.44],
      ["product", 3, 33.33],
      ["daily", 0, 0],
      ["engage", 0, 0],
      [UNCATEGORIZED_ID, 2, 22.22],
    ],
  );
  const howto = report.categories.find((entry) => entry.categoryId === "howto")!;
  assert.equal(howto.target, 40);
  assert.equal(howto.delta, 4.44);
  assert.equal(howto.over, true);
  assert.equal(howto.under, false);
  const daily = report.categories.find((entry) => entry.categoryId === "daily")!;
  assert.equal(daily.delta, -20);
  assert.equal(daily.under, true);
  assert.equal(report.balanceScore, 70);
});

test("suggestCategory picks the largest positive gap and returns null inside tolerance", () => {
  const report = computeContentMix({
    platform: PLATFORM,
    targets: TARGETS,
    assignments: {},
    items: [item({ id: "1", draftId: "a" }), item({ id: "2", draftId: "b" })],
    now: NOW,
    windowDays: 7,
  });
  const suggestion = suggestCategory(report);
  assert.deepEqual(suggestion, { categoryId: "howto", label: "干货", gap: 40 });

  const balanced = computeContentMix({
    platform: PLATFORM,
    targets: [
      { categoryId: "howto", label: "干货", share: 50 },
      { categoryId: "product", label: "产品", share: 50 },
    ],
    assignments: { a: "howto", b: "product" },
    items: [item({ id: "1", draftId: "a" }), item({ id: "2", draftId: "b" })],
    now: NOW,
    windowDays: 7,
  });
  assert.equal(suggestCategory(balanced), null);
});

test("saving invalid targets, assigning unknown categories and deleting categories behave structurally", async () => {
  const { store, driver, scheduleStore } = makeStore();
  const before = await driver.readText(CONTENT_MIX_STORAGE_KEY);
  await assert.rejects(
    () => store.saveTargets({ platform: PLATFORM, targets: TARGETS.map((t) => ({ ...t, share: t.share - 1 })) }),
    (error: unknown) => {
      assert.ok(error instanceof ContentMixError);
      assert.equal(error.code, "INVALID_MIX_TARGETS");
      return true;
    },
  );
  assert.equal(await driver.readText(CONTENT_MIX_STORAGE_KEY), before);

  const saved = await store.saveTargets({ platform: PLATFORM, targets: TARGETS });
  assert.equal(saved.categories.length, 4);
  await assert.rejects(
    () => store.assign({ draftId: "d1", platform: PLATFORM, categoryId: "nope" }),
    (error: unknown) => {
      assert.ok(error instanceof ContentMixError);
      assert.equal(error.code, "UNKNOWN_CATEGORY");
      return true;
    },
  );

  await store.assign({ draftId: "d1", platform: PLATFORM, categoryId: "product" });
  const removed = await store.deleteCategory({ platform: PLATFORM, categoryId: "product" });
  assert.equal(removed.categories.some((entry) => entry.categoryId === "product"), false);
  assert.equal(removed.assignments.d1, undefined);
  assert.equal(removed.assignments[UNCATEGORIZED_ID], undefined);

  await scheduleStore.create({ draftId: "d1", platform: PLATFORM, plannedAt: new Date(NOW.getTime() + DAY).toISOString() });
  const report = await reportOf(store);
  const uncategorized = report.categories.find((entry) => entry.categoryId === UNCATEGORIZED_ID)!;
  assert.equal(uncategorized.count, 1);
});

test("mix computation is byte-for-byte deterministic and persists across store instances", async () => {
  const first = makeStore();
  await first.store.saveTargets({ platform: PLATFORM, targets: TARGETS });
  await first.store.assign({ draftId: "d1", platform: PLATFORM, categoryId: "howto" });
  await first.scheduleStore.create({ draftId: "d1", platform: PLATFORM, plannedAt: new Date(NOW.getTime() + DAY).toISOString() });

  const originalNow = Date.now;
  Date.now = () => {
    throw new Error("the mix report must never read the wall clock");
  };
  let a: string;
  let b: string;
  try {
    a = JSON.stringify(await reportOf(first.store));
    b = JSON.stringify(await reportOf(first.store));
  } finally {
    Date.now = originalNow;
  }
  assert.equal(a, b);

  const second = new ContentMixStore({
    storage: first.storage,
    scheduleStore: first.scheduleStore,
    now: () => NOW,
  });
  const restored = await second.getState(PLATFORM);
  assert.deepEqual(restored.categories, TARGETS);
  assert.equal(restored.assignments.d1, "howto");
});

test("fillGap only schedules eligible drafts of the chosen category into open slots", async () => {
  const { store, scheduleStore, writes } = makeStore();
  await store.saveTargets({ platform: PLATFORM, targets: TARGETS });
  for (const draftId of ["d1", "d2", "d3"]) {
    await store.assign({ draftId, platform: PLATFORM, categoryId: "product" });
  }
  await store.assign({ draftId: "d4", platform: PLATFORM, categoryId: "howto" });
  await scheduleStore.create({ draftId: "d1", platform: PLATFORM, plannedAt: new Date(NOW.getTime() + DAY).toISOString() });
  writes.length = 0;

  const eligible = await store.eligibleDrafts({ platform: PLATFORM, categoryId: "product", draftIds: ["d1", "d2", "d3", "d4"] });
  assert.deepEqual(eligible, ["d2", "d3"]);

  const slots = [
    new Date(NOW.getTime() + 2 * DAY).toISOString(),
    new Date(NOW.getTime() + 3 * DAY).toISOString(),
    new Date(NOW.getTime() + 4 * DAY).toISOString(),
  ];
  const filled = await store.fillGap({ platform: PLATFORM, categoryId: "product", draftIds: ["d1", "d2", "d3", "d4"], slots });
  assert.equal(filled.queued.length, 2);
  assert.deepEqual(
    filled.queued.map((entry) => [entry.draftId, entry.status]),
    [
      ["d2", "scheduled"],
      ["d3", "scheduled"],
    ],
  );
  assert.deepEqual(writes, [SCHEDULE_STORAGE_KEY, SCHEDULE_STORAGE_KEY]);
});

test("content-mix IPC handlers expose structured errors and fill open slots without pushing", async () => {
  const harness = await makeStudioHarness();
  const scheduleStore = new ScheduleStore(harness.storage, { now: () => NOW });
  const queueStore = new ScheduleQueueStore({ storage: harness.storage, scheduleStore, now: () => NOW });
  const handlers = createIpcHandlers({
    ...harness.deps,
    scheduleStore,
    scheduleQueue: queueStore,
    now: () => NOW,
  });

  assert.equal(
    expectError(await handlers["schedule:content-mix-save"]({ platform: PLATFORM, targets: [{ categoryId: "a", label: "A", share: 90 }] })).code,
    "INVALID_MIX_TARGETS",
  );
  assert.equal(expectError(await handlers["schedule:content-mix-get"]({ platform: "nope" })).code, "INVALID_PAYLOAD");
  assert.equal(
    expectError(await handlers["schedule:content-mix-assign"]({ platform: PLATFORM, draftId: harness.draftId, categoryId: "ghost" })).code,
    "UNKNOWN_CATEGORY",
  );

  const saved = expectOk<{ state: { categories: MixTarget[] } }>(
    await handlers["schedule:content-mix-save"]({ platform: PLATFORM, targets: TARGETS }),
  );
  assert.equal(saved.state.categories.length, 4);

  const assigned = expectOk<{ state: { assignments: Record<string, string> } }>(
    await handlers["schedule:content-mix-assign"]({ platform: PLATFORM, draftId: harness.draftId, categoryId: "howto" }),
  );
  assert.equal(assigned.state.assignments[harness.draftId], "howto");

  await queueStore.saveConfig({
    platform: PLATFORM,
    timezone: "Asia/Shanghai",
    slots: [{ dayOfWeek: 1, hour: 9, minute: 0 }],
  });
  const suggestion = expectOk<{ suggestion: { categoryId: string } | null; eligibleDraftIds: string[]; openSlots: unknown[] }>(
    await handlers["schedule:content-mix-suggest"]({ platform: PLATFORM, windowDays: 7 }),
  );
  assert.equal(suggestion.suggestion?.categoryId, "howto");
  assert.equal(suggestion.eligibleDraftIds.includes(harness.draftId), true);
  assert.equal(suggestion.openSlots.length > 0, true);

  const filled = expectOk<{ queued: ScheduleItem[]; report: { total: number } }>(
    await handlers["schedule:content-mix-fill"]({ platform: PLATFORM, categoryId: "howto", windowDays: 7 }),
  );
  assert.equal(filled.queued.length, 1);
  assert.equal(filled.queued[0]!.status, "scheduled");
  assert.equal(filled.queued[0]!.draftId, harness.draftId);
  assert.equal(filled.report.total, 1);
  assert.equal(harness.pushes.length, 0);
});

test("save and assign responses preserve the selected 30-day report window", async () => {
  const harness = await makeStudioHarness();
  const scheduleStore = new ScheduleStore(harness.storage, { now: () => NOW });
  const handlers = createIpcHandlers({
    ...harness.deps,
    scheduleStore,
    now: () => NOW,
  });

  const saved = expectOk<{ report: { windowDays: number } }>(
    await handlers["schedule:content-mix-save"]({
      platform: PLATFORM,
      targets: TARGETS,
      windowDays: 30,
    }),
  );
  assert.equal(saved.report.windowDays, 30);

  const assigned = expectOk<{ report: { windowDays: number } }>(
    await handlers["schedule:content-mix-assign"]({
      platform: PLATFORM,
      draftId: harness.draftId,
      categoryId: "howto",
      windowDays: 30,
    }),
  );
  assert.equal(assigned.report.windowDays, 30);

  const defaulted = expectOk<{ report: { windowDays: number } }>(
    await handlers["schedule:content-mix-assign"]({
      platform: PLATFORM,
      draftId: harness.draftId,
      categoryId: "product",
    }),
  );
  assert.equal(defaulted.report.windowDays, 7);
});
