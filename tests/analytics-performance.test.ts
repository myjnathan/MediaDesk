import assert from "node:assert/strict";
import test from "node:test";
import { createIpcHandlers } from "../apps/desktop/src/main/index.ts";
import {
  ANALYTICS_STORAGE_KEY,
  AnalyticsError,
  AnalyticsStore,
  MIN_BUCKET_SAMPLES,
  runWeeklyTakeaways,
  type PerformanceRecord,
} from "../packages/core/src/analytics/index.ts";
import {
  QUEUE_SLOTS_STORAGE_KEY,
  ScheduleQueueStore,
  ScheduleStore,
  type PlatformSlotConfig,
  type ScheduleItem,
} from "../packages/core/src/schedule/index.ts";
import type { DraftTargetPlatform } from "../packages/core/src/studio/draft-first.ts";
import { MemoryStorageDriver } from "../packages/core/src/storage/storage-driver.ts";
import { expectError, expectOk, handlerFor, makeHarness } from "./helpers/ipc-base-harness.ts";

const NOW = new Date("2026-12-07T00:00:00.000Z"); // Monday 08:00 Asia/Shanghai
const CREATED_AT = "2026-11-30T00:00:00.000Z";

function item(
  id: string,
  overrides: Partial<ScheduleItem> = {},
): ScheduleItem {
  return {
    id,
    draftId: `draft-${id}`,
    platform: "xiaohongshu",
    plannedAt: "2026-12-09T10:00:00.000Z", // Wednesday 10:00 UTC
    status: "completed",
    guardrailPassed: true,
    createdAt: CREATED_AT,
    updatedAt: CREATED_AT,
    ...overrides,
  };
}

function record(
  itemId: string,
  views: number,
  likes: number,
  comments = 0,
  saves = 0,
): PerformanceRecord {
  return {
    itemId,
    views,
    likes,
    comments,
    saves,
    recordedAt: "2026-12-06T00:00:00.000Z",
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
  let sequence = 0;
  const scheduleStore = new ScheduleStore(storage, {
    now: () => NOW,
    idFactory: () => `item-${++sequence}`,
  });
  const queueStore = new ScheduleQueueStore({ storage, scheduleStore, now: () => NOW });
  const store = new AnalyticsStore({ storage, schedule: scheduleStore, queue: queueStore, now: () => NOW });
  return { driver, writes, storage, scheduleStore, queueStore, store };
}

async function addCompletedItem(
  scheduleStore: ScheduleStore,
  overrides: { draftId?: string; platform?: DraftTargetPlatform; plannedAt?: string } = {},
): Promise<ScheduleItem> {
  const created = await scheduleStore.create({
    draftId: overrides.draftId ?? "draft-1",
    platform: overrides.platform ?? "xiaohongshu",
    plannedAt: overrides.plannedAt ?? "2026-12-09T10:00:00.000Z",
  });
  return scheduleStore.complete(created.id);
}

// --- runWeeklyTakeaways -------------------------------------------------------

test("runWeeklyTakeaways names the highest-engagement item as TOP_POST", () => {
  const items = [item("a"), item("b"), item("c")];
  const records = [
    record("a", 100, 10), // 0.10
    record("b", 100, 25), // 0.25
    record("c", 100, 5), // 0.05
  ];
  const takeaways = runWeeklyTakeaways({ records, items, configs: [] });
  const top = takeaways.find((entry) => entry.kind === "TOP_POST");
  assert.ok(top);
  assert.equal(top.kind, "TOP_POST");
  if (top.kind !== "TOP_POST") return;
  assert.equal(top.itemId, "b");
  assert.equal(top.draftId, "draft-b");
  assert.equal(top.engagementRate, 0.25);
});

test("runWeeklyTakeaways only recommends a BEST_BUCKET with at least MIN_BUCKET_SAMPLES", () => {
  // Wednesday 10:00 has three samples; Thursday 15:00 has two higher samples.
  const items = [
    item("w1"),
    item("w2"),
    item("w3"),
    item("t1", { plannedAt: "2026-12-10T15:00:00.000Z" }),
    item("t2", { plannedAt: "2026-12-10T15:00:00.000Z" }),
  ];
  const records = [
    record("w1", 10, 1), // 0.1
    record("w2", 10, 2), // 0.2
    record("w3", 10, 3), // 0.3
    record("t1", 10, 9), // 0.9
    record("t2", 10, 9), // 0.9
  ];
  const takeaways = runWeeklyTakeaways({ records, items, configs: [] });
  const buckets = takeaways.filter((entry) => entry.kind === "BEST_BUCKET");
  assert.equal(buckets.length, 1);
  const best = buckets[0]!;
  if (best.kind !== "BEST_BUCKET") return;
  assert.equal(best.sampleCount, MIN_BUCKET_SAMPLES);
  assert.deepEqual(best.slot, { dayOfWeek: 3, hour: 10, minute: 0 });
  assert.equal(best.medianEngagementRate, 0.2);
  assert.equal(best.platform, "xiaohongshu");
  assert.equal(best.timezone, "UTC");
});

test("runWeeklyTakeaways flags a PAUSED_DAY for scheduled history with no queue slot", () => {
  const configs: PlatformSlotConfig[] = [
    { platform: "sspai", timezone: "UTC", slots: [{ dayOfWeek: 1, hour: 9, minute: 0 }] },
  ];
  const items = [
    item("fri", { platform: "sspai", plannedAt: "2026-12-11T15:00:00.000Z" }), // Friday
    item("mon", { platform: "sspai", plannedAt: "2026-12-07T09:00:00.000Z" }), // Monday (configured)
  ];
  const records = [record("fri", 100, 10), record("mon", 100, 20)];
  const takeaways = runWeeklyTakeaways({ records, items, configs });
  const paused = takeaways.filter((entry) => entry.kind === "PAUSED_DAY");
  assert.equal(paused.length, 1);
  const entry = paused[0]!;
  if (entry.kind !== "PAUSED_DAY") return;
  assert.equal(entry.platform, "sspai");
  assert.equal(entry.dayOfWeek, 5);
  assert.equal(entry.scheduledCount, 1);
});

test("runWeeklyTakeaways is deterministic and returns [] for an empty log", () => {
  const items = [item("a"), item("b")];
  const records = [record("a", 100, 10), record("b", 100, 20)];
  const first = runWeeklyTakeaways({ records, items, configs: [] });
  const second = runWeeklyTakeaways({ records, items, configs: [] });
  assert.deepEqual(first, second);

  const originalNow = Date.now;
  Date.now = () => {
    throw new Error("runWeeklyTakeaways must not read the wall clock");
  };
  try {
    assert.deepEqual(runWeeklyTakeaways({ records: [], items, configs: [] }), []);
  } finally {
    Date.now = originalNow;
  }
});

// --- AnalyticsStore.recordPerformance -----------------------------------------

test("recordPerformance upserts one record per schedule item and writes only analytics", async () => {
  const { scheduleStore, store, writes } = makeStore();
  const completed = await addCompletedItem(scheduleStore);

  writes.length = 0;
  await store.recordPerformance({
    itemId: completed.id,
    views: 100,
    likes: 10,
    comments: 2,
    saves: 3,
  });
  const updated = await store.recordPerformance({
    itemId: completed.id,
    views: 200,
    likes: 40,
    comments: 5,
    saves: 6,
  });

  const records = await store.list();
  assert.equal(records.length, 1);
  assert.equal(records[0]!.itemId, completed.id);
  assert.equal(records[0]!.views, 200);
  assert.equal(records[0]!.likes, 40);
  assert.equal(records[0]!.comments, 5);
  assert.equal(records[0]!.saves, 6);
  assert.equal(records[0]!.recordedAt, NOW.toISOString());
  assert.equal(updated.itemId, completed.id);
  assert.deepEqual([...new Set(writes)], [ANALYTICS_STORAGE_KEY]);
});

test("recordPerformance rejects non-integer or negative metrics with INVALID_PERFORMANCE_RECORD", async () => {
  const { scheduleStore, store } = makeStore();
  const completed = await addCompletedItem(scheduleStore);
  const badMetrics = [
    { views: -1, likes: 0, comments: 0, saves: 0 },
    { views: 1.5, likes: 0, comments: 0, saves: 0 },
    { views: 0, likes: 0, comments: 0, saves: Number.NaN },
    { views: 0, likes: "3" as unknown as number, comments: 0, saves: 0 },
  ];
  for (const metrics of badMetrics) {
    await assert.rejects(
      store.recordPerformance({ itemId: completed.id, ...metrics }),
      (error: unknown) =>
        error instanceof AnalyticsError && error.code === "INVALID_PERFORMANCE_RECORD",
    );
  }
  assert.deepEqual(await store.list(), []);
});

test("recordPerformance rejects unknown items and non Draft-First items", async () => {
  const { scheduleStore, store } = makeStore();
  await assert.rejects(
    store.recordPerformance({ itemId: "missing", views: 1, likes: 0, comments: 0, saves: 0 }),
    (error: unknown) =>
      error instanceof AnalyticsError && error.code === "INVALID_PERFORMANCE_RECORD",
  );

  const scheduled = await scheduleStore.create({
    draftId: "draft-scheduled",
    platform: "xiaohongshu",
    plannedAt: "2026-12-09T10:00:00.000Z",
  });
  assert.equal(scheduled.status, "scheduled");
  await assert.rejects(
    store.recordPerformance({ itemId: scheduled.id, views: 1, likes: 0, comments: 0, saves: 0 }),
    (error: unknown) =>
      error instanceof AnalyticsError && error.code === "INVALID_PERFORMANCE_RECORD",
  );
});

test("recordPerformance leaves schedule status, history and push state untouched", async () => {
  const { scheduleStore, store } = makeStore();
  const completed = await addCompletedItem(scheduleStore);
  const before = await scheduleStore.list();
  await store.recordPerformance({
    itemId: completed.id,
    views: 50,
    likes: 5,
    comments: 1,
    saves: 1,
  });
  assert.deepEqual(await scheduleStore.list(), before);
});

// --- AnalyticsStore.applyBestBucket -------------------------------------------

test("applyBestBucket creates a config when none exists and does not touch schedule items", async () => {
  const { scheduleStore, queueStore, store, writes } = makeStore();
  writes.length = 0;
  const result = await store.applyBestBucket({
    platform: "xiaohongshu",
    timezone: "Asia/Shanghai",
    slot: { dayOfWeek: 3, hour: 10, minute: 0 },
  });

  assert.deepEqual(result.config, {
    platform: "xiaohongshu",
    timezone: "Asia/Shanghai",
    slots: [{ dayOfWeek: 3, hour: 10, minute: 0 }],
  });
  assert.ok(result.preview.length > 0);
  assert.deepEqual(await queueStore.listConfigs(), [result.config]);
  assert.deepEqual(await scheduleStore.list(), []);
  assert.deepEqual(writes, [QUEUE_SLOTS_STORAGE_KEY]);
});

test("applyBestBucket merges, dedupes and sorts slots while preserving the timezone", async () => {
  const { queueStore, store } = makeStore();
  await queueStore.saveConfig({
    platform: "xiaohongshu",
    timezone: "Asia/Shanghai",
    slots: [
      { dayOfWeek: 5, hour: 18, minute: 30 },
      { dayOfWeek: 1, hour: 9, minute: 0 },
    ],
  });

  const slot = { dayOfWeek: 3, hour: 10, minute: 0 };
  const first = await store.applyBestBucket({
    platform: "xiaohongshu",
    timezone: "UTC",
    slot,
  });
  assert.equal(first.config.timezone, "Asia/Shanghai");
  assert.deepEqual(first.config.slots, [
    { dayOfWeek: 1, hour: 9, minute: 0 },
    { dayOfWeek: 3, hour: 10, minute: 0 },
    { dayOfWeek: 5, hour: 18, minute: 30 },
  ]);

  const second = await store.applyBestBucket({
    platform: "xiaohongshu",
    timezone: "Asia/Shanghai",
    slot,
  });
  assert.deepEqual(second.config.slots, first.config.slots);
});

// --- IPC handlers -------------------------------------------------------------

test("analytics IPC channels validate payloads and return the updated overview", async () => {
  const { deps } = await makeHarness();
  const { scheduleStore, queueStore, store } = makeStore();
  deps.scheduleStore = scheduleStore;
  deps.scheduleQueue = queueStore;
  deps.analyticsStore = store;
  const handlers = createIpcHandlers(deps);

  const completed = await addCompletedItem(scheduleStore);
  const badPayload = expectError(
    await handlerFor(handlers, "analytics:record-performance")({ views: 1 }),
  );
  assert.equal(badPayload.code, "INVALID_PERFORMANCE_RECORD");

  const recorded = expectOk<{ record: PerformanceRecord }>(
    await handlerFor(handlers, "analytics:record-performance")({
      itemId: completed.id,
      views: 100,
      likes: 10,
      comments: 0,
      saves: 0,
    }),
  );
  assert.equal(recorded.record.itemId, completed.id);

  const overview = expectOk<{ takeaways: unknown[]; buckets: unknown[] }>(
    await handlerFor(handlers, "analytics:overview")({}),
  );
  assert.ok(Array.isArray(overview.takeaways));
  assert.ok(Array.isArray(overview.buckets));

  const badApply = expectError(
    await handlerFor(handlers, "analytics:apply-bucket")({
      platform: "not-a-platform",
      timezone: "UTC",
      slot: { dayOfWeek: 3, hour: 10, minute: 0 },
    }),
  );
  assert.equal(badApply.code, "INVALID_PAYLOAD");

  const applied = expectOk<{ config: PlatformSlotConfig }>(
    await handlerFor(handlers, "analytics:apply-bucket")({
      platform: "xiaohongshu",
      timezone: "UTC",
      slot: { dayOfWeek: 3, hour: 10, minute: 0 },
    }),
  );
  assert.deepEqual(applied.config.slots, [{ dayOfWeek: 3, hour: 10, minute: 0 }]);
});
