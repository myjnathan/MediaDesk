import assert from "node:assert/strict";
import test from "node:test";
import { createIpcHandlers } from "../apps/desktop/src/main/index.ts";
import {
  EVERGREEN_DAY_MS,
  EVERGREEN_STORAGE_KEY,
  EvergreenError,
  EvergreenStore,
  SCHEDULE_STORAGE_KEY,
  ScheduleQueueStore,
  ScheduleStore,
  listOpenSlots,
  selectRecycleCandidates,
  type EvergreenEntry,
  type ScheduleItem,
} from "../packages/core/src/schedule/index.ts";
import { MemoryStorageDriver } from "../packages/core/src/storage/storage-driver.ts";
import { expectError, expectOk } from "./helpers/ipc-base-harness.ts";
import { makeStudioHarness } from "./helpers/ipc-studio-harness.ts";

const NOW = new Date("2026-12-07T00:00:00.000Z"); // Monday 08:00 Asia/Shanghai
const SLOTS = [
  { dayOfWeek: 1, hour: 9, minute: 0 },
  { dayOfWeek: 1, hour: 20, minute: 0 },
];

function makeEntry(overrides: Partial<EvergreenEntry> & { draftId: string }): EvergreenEntry {
  return {
    platform: "wechat-mp",
    intervalDays: 7,
    enabled: true,
    lastQueuedAt: null,
    recycleCount: 0,
    createdAt: "2026-11-01T00:00:00.000Z",
    updatedAt: "2026-11-01T00:00:00.000Z",
    ...overrides,
  };
}

function makeStore(
  options: { draftExists?: (draftId: string) => Promise<boolean> } = {},
) {
  const driver = new MemoryStorageDriver();
  const writes: string[] = [];
  const storage = {
    readJson: <T,>(key: string) => driver.readJson<T>(key),
    writeJson: (key: string, value: unknown) => {
      writes.push(key);
      return driver.writeJson(key, value);
    },
  };
  const scheduleStore = new ScheduleStore(storage, {
    now: () => NOW,
    idFactory: () => `item-${writes.length + 1}`,
  });
  const queueStore = new ScheduleQueueStore({ storage, scheduleStore, now: () => NOW });
  const store = new EvergreenStore({
    storage,
    scheduleStore,
    queueStore,
    now: () => NOW,
    draftExists: options.draftExists,
    horizonDays: 1,
  });
  return { driver, writes, scheduleStore, queueStore, store };
}

test("selectRecycleCandidates rotates least-recently-recycled first deterministically", () => {
  const entries = [
    makeEntry({ draftId: "A", lastQueuedAt: null }),
    makeEntry({
      draftId: "B",
      lastQueuedAt: new Date(NOW.getTime() - 3 * EVERGREEN_DAY_MS).toISOString(),
    }),
    makeEntry({
      draftId: "C",
      lastQueuedAt: new Date(NOW.getTime() - 30 * EVERGREEN_DAY_MS).toISOString(),
    }),
  ];

  const originalNow = Date.now;
  let first: EvergreenEntry[];
  let second: EvergreenEntry[];
  Date.now = () => {
    throw new Error("selectRecycleCandidates must not read the wall clock");
  };
  try {
    first = selectRecycleCandidates({ entries, platform: "wechat-mp", now: NOW });
    second = selectRecycleCandidates({ entries, platform: "wechat-mp", now: NOW });
  } finally {
    Date.now = originalNow;
  }

  assert.deepEqual(
    first.map((entry) => entry.draftId),
    ["C", "A"],
  );
  assert.deepEqual(first, second);

  const tieBreak = selectRecycleCandidates({
    entries: [
      makeEntry({ draftId: "b", createdAt: "2026-11-02T00:00:00.000Z" }),
      makeEntry({ draftId: "a", createdAt: "2026-11-01T00:00:00.000Z" }),
    ],
    platform: "wechat-mp",
    now: NOW,
  });
  assert.deepEqual(
    tieBreak.map((entry) => entry.draftId),
    ["a", "b"],
  );
});

test("cooldown boundary is inclusive and active drafts are skipped per platform", async () => {
  const exact = makeEntry({
    draftId: "exact",
    lastQueuedAt: new Date(NOW.getTime() - 7 * EVERGREEN_DAY_MS).toISOString(),
  });
  const early = makeEntry({
    draftId: "early",
    lastQueuedAt: new Date(NOW.getTime() - 7 * EVERGREEN_DAY_MS + 60_000).toISOString(),
  });
  const due = selectRecycleCandidates({ entries: [exact, early], platform: "wechat-mp", now: NOW });
  assert.deepEqual(
    due.map((entry) => entry.draftId),
    ["exact"],
  );

  const { store, scheduleStore, queueStore } = makeStore();
  await queueStore.saveConfig({ platform: "wechat-mp", timezone: "Asia/Shanghai", slots: SLOTS });
  await queueStore.saveConfig({ platform: "douyin", timezone: "Asia/Shanghai", slots: SLOTS });
  await store.save({ draftId: "shared", platform: "wechat-mp", intervalDays: 7 });
  await store.save({ draftId: "shared", platform: "douyin", intervalDays: 7 });
  await scheduleStore.create({
    draftId: "shared",
    platform: "wechat-mp",
    plannedAt: "2026-12-07T01:00:00.000Z",
  });

  const blocked = await store.recycleIntoSlots({ platform: "wechat-mp" });
  assert.equal(blocked.queued.length, 0);

  const other = await store.recycleIntoSlots({ platform: "douyin" });
  assert.equal(other.queued.length, 1);
  assert.equal(other.queued[0]!.draftId, "shared");
  assert.equal(other.queued[0]!.status, "scheduled");
});

test("recycleIntoSlots fills only open slots, caps at the limit and writes Draft-First items", async () => {
  const { store, scheduleStore, queueStore, writes, driver } = makeStore();
  await queueStore.saveConfig({ platform: "wechat-mp", timezone: "Asia/Shanghai", slots: SLOTS });
  for (const draftId of ["d1", "d2", "d3"]) {
    await store.save({ draftId, platform: "wechat-mp", intervalDays: 7 });
  }
  writes.length = 0;

  const first = await store.recycleIntoSlots({ platform: "wechat-mp", limit: 1 });
  assert.equal(first.queued.length, 1);
  assert.equal(first.queued[0]!.draftId, "d1");
  assert.equal(first.queued[0]!.plannedAt, "2026-12-07T01:00:00.000Z");
  assert.equal(first.queued[0]!.status, "scheduled");
  assert.equal(first.unfilled, 0);

  const expectedSlots = listOpenSlots({
    timezone: "Asia/Shanghai",
    slots: SLOTS,
    now: NOW,
    count: 1,
  });
  assert.equal(first.queued[0]!.plannedAt, expectedSlots[0]!.plannedAt);

  // Only the schedule item and the evergreen rotation counters were written.
  assert.deepEqual(writes, [SCHEDULE_STORAGE_KEY, EVERGREEN_STORAGE_KEY]);
  const entries = await store.list();
  const recycled = entries.find((entry) => entry.draftId === "d1")!;
  assert.equal(recycled.recycleCount, 1);
  assert.equal(recycled.lastQueuedAt, NOW.toISOString());
  assert.equal(entries.find((entry) => entry.draftId === "d2")!.recycleCount, 0);

  const second = await store.recycleIntoSlots({ platform: "wechat-mp", limit: 2 });
  assert.equal(second.queued.length, 1);
  assert.equal(second.queued[0]!.draftId, "d2");
  assert.equal(second.queued[0]!.plannedAt, "2026-12-07T12:00:00.000Z");
  assert.equal(second.unfilled, 1);

  const third = await store.recycleIntoSlots({ platform: "wechat-mp" });
  assert.equal(third.queued.length, 0);
  assert.equal(third.unfilled, 1);

  const scheduleBefore = await driver.readText(SCHEDULE_STORAGE_KEY);
  await store.recycleIntoSlots({ platform: "wechat-mp" });
  assert.equal(await driver.readText(SCHEDULE_STORAGE_KEY), scheduleBefore);

  const items = await scheduleStore.list();
  assert.equal(items.filter((item: ScheduleItem) => item.status === "completed").length, 0);
  assert.equal(items.length, 2);
});

test("validation fails with EVERGREEN_INVALID and leaves storage byte-identical", async () => {
  const { store, scheduleStore, driver } = makeStore({
    draftExists: async (draftId) => draftId !== "missing",
  });
  await store.save({ draftId: "d1", platform: "wechat-mp", intervalDays: 7 });
  await store.save({ draftId: "d2", platform: "douyin", intervalDays: 30 });
  const before = await driver.readText(EVERGREEN_STORAGE_KEY);

  const invalid: Array<Record<string, unknown>> = [
    { draftId: "d1", platform: "wechat-mp", intervalDays: 6 },
    { draftId: "d1", platform: "wechat-mp", intervalDays: 366 },
    { draftId: "d1", platform: "weibo", intervalDays: 7 },
    { draftId: "missing", platform: "wechat-mp", intervalDays: 7 },
    { draftId: "d1", platform: "wechat-mp", intervalDays: "7" },
    { draftId: "", platform: "wechat-mp", intervalDays: 7 },
  ];
  for (const payload of invalid) {
    await assert.rejects(
      () => store.save(payload as never),
      (error: unknown) => {
        assert.ok(error instanceof EvergreenError);
        assert.equal(error.code, "EVERGREEN_INVALID");
        return true;
      },
    );
    assert.equal(await driver.readText(EVERGREEN_STORAGE_KEY), before);
  }

  await scheduleStore.create({ draftId: "d1", platform: "wechat-mp" });
  const scheduleBefore = await driver.readText(SCHEDULE_STORAGE_KEY);
  const removed = await store.remove({ draftId: "d1", platform: "wechat-mp" });
  assert.equal(removed.removed, true);
  assert.deepEqual(
    removed.entries.map((entry) => entry.draftId),
    ["d2"],
  );
  assert.equal(await driver.readText(SCHEDULE_STORAGE_KEY), scheduleBefore);
  assert.equal((await scheduleStore.list()).length, 1);
});

test("evergreen IPC handlers save, list, recycle, remove and surface structured errors", async () => {
  const harness = await makeStudioHarness();
  const scheduleStore = new ScheduleStore(harness.storage, { now: () => NOW });
  const queueStore = new ScheduleQueueStore({
    storage: harness.storage,
    scheduleStore,
    now: () => NOW,
  });
  const evergreenStore = new EvergreenStore({
    storage: harness.storage,
    scheduleStore,
    queueStore,
    now: () => NOW,
    draftExists: async (draftId) => draftId === harness.draftId,
  });
  const handlers = createIpcHandlers({
    ...harness.deps,
    scheduleStore,
    scheduleQueue: queueStore,
    evergreenStore,
  });

  assert.equal(
    expectError(
      await handlers["schedule:evergreen-save"]({
        draftId: harness.draftId,
        platform: "wechat-mp",
        intervalDays: 6,
      }),
    ).code,
    "EVERGREEN_INVALID",
  );
  assert.equal(
    expectError(
      await handlers["schedule:evergreen-save"]({
        draftId: "missing",
        platform: "wechat-mp",
        intervalDays: 7,
      }),
    ).code,
    "EVERGREEN_INVALID",
  );
  assert.equal(
    expectError(await handlers["schedule:evergreen-save"]({})).code,
    "EVERGREEN_INVALID",
  );

  const saved = expectOk<{ entry: EvergreenEntry }>(
    await handlers["schedule:evergreen-save"]({
      draftId: harness.draftId,
      platform: "wechat-mp",
      intervalDays: 7,
    }),
  );
  assert.equal(saved.entry.enabled, true);

  const list = expectOk<{ entries: EvergreenEntry[] }>(
    await handlers["schedule:evergreen-list"](null),
  );
  assert.equal(list.entries.length, 1);

  const recycled = expectOk<{ queued: ScheduleItem[]; unfilled: number }>(
    await handlers["schedule:evergreen-recycle"]({ platform: "wechat-mp" }),
  );
  assert.equal(recycled.queued.length, 0);
  assert.equal(recycled.unfilled, 1);

  const removed = expectOk<{ removed: boolean; entries: EvergreenEntry[] }>(
    await handlers["schedule:evergreen-remove"]({
      draftId: harness.draftId,
      platform: "wechat-mp",
    }),
  );
  assert.equal(removed.removed, true);
  assert.deepEqual(removed.entries, []);

  const withoutStore = createIpcHandlers({ ...harness.deps, evergreenStore: undefined });
  assert.equal(
    expectError(await withoutStore["schedule:evergreen-list"](null)).code,
    "INTERNAL_ERROR",
  );
});
