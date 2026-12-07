import assert from "node:assert/strict";
import test from "node:test";
import { createIpcHandlers } from "../apps/desktop/src/main/index.ts";
import {
  QUEUE_SLOTS_STORAGE_KEY,
  SCHEDULE_STORAGE_KEY,
  ScheduleError,
  ScheduleQueueStore,
  ScheduleStore,
  computeNextOpenSlot,
  listOpenSlots,
  normalizeSlotConfig,
} from "../packages/core/src/schedule/index.ts";
import type { PlatformSlotConfig } from "../packages/core/src/schedule/index.ts";
import { MemoryStorageDriver } from "../packages/core/src/storage/storage-driver.ts";
import type { IpcResult } from "../apps/desktop/src/shared/ipc-contract.ts";
import { expectError, expectOk } from "./helpers/ipc-base-harness.ts";
import { makeStudioHarness } from "./helpers/ipc-studio-harness.ts";

const MON_WED_FRI = [
  { dayOfWeek: 1, hour: 9, minute: 0 },
  { dayOfWeek: 1, hour: 20, minute: 0 },
  { dayOfWeek: 3, hour: 9, minute: 0 },
  { dayOfWeek: 3, hour: 20, minute: 0 },
  { dayOfWeek: 5, hour: 9, minute: 0 },
  { dayOfWeek: 5, hour: 20, minute: 0 },
];

test("computeNextOpenSlot skips occupied slots and keeps wall-clock slots in the configured IANA zone", () => {
  const now = new Date("2026-12-07T00:00:00.000Z"); // Monday 08:00 Asia/Shanghai
  const first = computeNextOpenSlot({
    timezone: "Asia/Shanghai",
    slots: MON_WED_FRI,
    now,
  });
  assert.ok(first);
  assert.equal(first.plannedAt, "2026-12-07T01:00:00.000Z"); // Mon 09:00 CST
  assert.equal(first.dayOfWeek, 1);
  assert.equal(first.hour, 9);

  const afterOccupied = listOpenSlots({
    timezone: "Asia/Shanghai",
    slots: MON_WED_FRI,
    now,
    occupied: ["2026-12-07T01:00:00.000Z"],
    count: 2,
  });
  assert.deepEqual(
    afterOccupied.map((slot) => slot.plannedAt),
    ["2026-12-07T12:00:00.000Z", "2026-12-09T01:00:00.000Z"],
  );
});

test("computeNextOpenSlot honours the DST transition (EST -> EDT) for a fixed local wall time", () => {
  const before = computeNextOpenSlot({
    timezone: "America/New_York",
    slots: [{ dayOfWeek: 1, hour: 9, minute: 0 }],
    now: new Date("2026-03-02T00:00:00.000Z"),
  });
  assert.ok(before);
  assert.equal(before.plannedAt, "2026-03-02T14:00:00.000Z"); // 09:00 EST (UTC-5)

  const after = computeNextOpenSlot({
    timezone: "America/New_York",
    slots: [{ dayOfWeek: 1, hour: 9, minute: 0 }],
    now: new Date("2026-03-09T00:00:00.000Z"),
  });
  assert.ok(after);
  assert.equal(after.plannedAt, "2026-03-09T13:00:00.000Z"); // 09:00 EDT (UTC-4)
  assert.equal(after.hour, 9);
});

test("queueNextSlot writes only schedule storage and never pushes a draft", async () => {
  const writes: string[] = [];
  const driver = new MemoryStorageDriver();
  const storage = {
    readJson: <T,>(key: string) => driver.readJson<T>(key),
    writeJson: (key: string, value: unknown) => {
      writes.push(key);
      return driver.writeJson(key, value);
    },
  };
  const now = new Date("2026-12-07T00:00:00.000Z");
  const scheduleStore = new ScheduleStore(storage, { now: () => now });
  const queue = new ScheduleQueueStore({ storage, scheduleStore, now: () => now });
  await queue.saveConfig({
    platform: "wechat-mp",
    timezone: "Asia/Shanghai",
    slots: [{ dayOfWeek: 1, hour: 9, minute: 0 }],
  });
  writes.length = 0;

  const result = await queue.queueNextSlot({ draftId: "draft-1", platform: "wechat-mp" });
  assert.equal(result.item.status, "scheduled");
  assert.equal(result.item.plannedAt, "2026-12-07T01:00:00.000Z");
  assert.equal(result.slot.plannedAt, result.item.plannedAt);
  assert.equal(result.item.remoteDraftId, undefined);
  assert.deepEqual(writes, [SCHEDULE_STORAGE_KEY]);

  const stored = await scheduleStore.list();
  assert.equal(stored.length, 1);
  assert.equal(stored[0]!.status, "scheduled");
});

test("queueing when every horizon slot is reserved fails with a clear guardrail and leaves the store unchanged", async () => {
  const driver = new MemoryStorageDriver();
  const now = new Date("2026-12-07T00:00:00.000Z");
  const scheduleStore = new ScheduleStore(driver, { now: () => now });
  const queue = new ScheduleQueueStore({
    storage: driver,
    scheduleStore,
    now: () => now,
    horizonDays: 1,
  });
  await queue.saveConfig({
    platform: "douyin",
    timezone: "Asia/Shanghai",
    slots: [{ dayOfWeek: 1, hour: 9, minute: 0 }],
  });
  const first = await queue.queueNextSlot({ draftId: "draft-1", platform: "douyin" });
  assert.equal(first.item.status, "scheduled");

  await assert.rejects(
    () => queue.queueNextSlot({ draftId: "draft-2", platform: "douyin" }),
    (error: unknown) => {
      assert.ok(error instanceof ScheduleError);
      assert.equal(error.code, "queue_full");
      assert.match(error.detail, /已全部占满/);
      return true;
    },
  );
  assert.equal((await scheduleStore.list()).length, 1);
});

test("normalizeSlotConfig validates platforms, timezones, ranges, and de-duplicates slots", () => {
  const config: PlatformSlotConfig = normalizeSlotConfig({
    platform: "xiaohongshu",
    timezone: "Asia/Shanghai",
    slots: [
      { dayOfWeek: 3, hour: 9, minute: 0 },
      { dayOfWeek: 3, hour: 9, minute: 0 },
      { dayOfWeek: 1, hour: 20, minute: 30 },
    ],
  });
  assert.deepEqual(config.slots, [
    { dayOfWeek: 1, hour: 20, minute: 30 },
    { dayOfWeek: 3, hour: 9, minute: 0 },
  ]);
  assert.throws(
    () => normalizeSlotConfig({ platform: "weibo" as never, timezone: "Asia/Shanghai", slots: MON_WED_FRI }),
    /unknown draft platform/,
  );
  assert.throws(
    () => normalizeSlotConfig({ platform: "x", timezone: "Mars/Olympus", slots: MON_WED_FRI }),
    /IANA zone/,
  );
  assert.throws(
    () =>
      normalizeSlotConfig({
        platform: "x",
        timezone: "Asia/Shanghai",
        slots: [{ dayOfWeek: 9, hour: 25, minute: 61 }],
      }),
    /out of range/,
  );
});

test("queue IPC handlers save config, preview three slots, queue a draft, and guard exhaustion", async () => {
  const harness = await makeStudioHarness();
  const now = new Date("2026-12-07T00:00:00.000Z");
  const scheduleStore = new ScheduleStore(harness.storage, { now: () => now });
  const scheduleQueue = new ScheduleQueueStore({
    storage: harness.storage,
    scheduleStore,
    now: () => now,
    horizonDays: 1,
  });
  const handlers = createIpcHandlers({ ...harness.deps, scheduleStore, scheduleQueue });

  const saved = expectOk<{ config: PlatformSlotConfig; preview: unknown[] }>(
    await handlers["schedule:queue-save"]({
      platform: "wechat-mp",
      timezone: "Asia/Shanghai",
      slots: [{ dayOfWeek: 1, hour: 9, minute: 0 }],
    }),
  );
  assert.equal(saved.config.slots.length, 1);
  assert.equal(saved.preview.length, 1);

  const state = expectOk<{ configs: PlatformSlotConfig[]; previews: Record<string, unknown[]> }>(
    await handlers["schedule:queue-state"](null),
  );
  assert.equal(state.configs.length, 1);
  assert.equal(state.previews["wechat-mp"]!.length, 1);

  const queued = expectOk<{ item: { status: string; plannedAt: string } }>(
    await handlers["schedule:queue-next-slot"]({
      draftId: harness.draftId,
      platform: "wechat-mp",
    }),
  );
  assert.equal(queued.item.status, "scheduled");
  assert.equal(queued.item.plannedAt, "2026-12-07T01:00:00.000Z");

  const blocked = expectError(
    await handlers["schedule:queue-next-slot"]({
      draftId: harness.draftId,
      platform: "wechat-mp",
    }),
  );
  assert.equal(blocked.code, "SCHEDULE_INVALID");
  assert.match(blocked.message, /已全部占满/);
  assert.equal((await scheduleStore.list()).length, 1);
});

test("queue IPC handlers reject malformed payloads and unconfigured platforms", async () => {
  const harness = await makeStudioHarness();
  const now = new Date("2026-12-07T00:00:00.000Z");
  const store = new ScheduleStore(harness.storage, { now: () => now });
  const queue = new ScheduleQueueStore({ storage: harness.storage, scheduleStore: store, now: () => now });
  const handlers = createIpcHandlers({ ...harness.deps, scheduleStore: store, scheduleQueue: queue });

  for (const payload of [{}, { platform: "weibo", timezone: "Asia/Shanghai", slots: [] }]) {
    const result = (await handlers["schedule:queue-save"](payload)) as IpcResult<unknown>;
    assert.equal(expectError(result).code, "INVALID_PAYLOAD");
  }
  const badZone = expectError(
    await handlers["schedule:queue-save"]({
      platform: "x",
      timezone: "Mars/Olympus",
      slots: [{ dayOfWeek: 1, hour: 9, minute: 0 }],
    }),
  );
  assert.equal(badZone.code, "SCHEDULE_INVALID");
  assert.match(badZone.message, /IANA zone/);

  const missing = expectError(
    await handlers["schedule:queue-next-slot"]({ draftId: harness.draftId, platform: "douyin" }),
  );
  assert.equal(missing.code, "SCHEDULE_INVALID");
  assert.match(missing.message, /尚未为该平台配置/);

  const emptyDraft = expectError(
    await handlers["schedule:queue-next-slot"]({ draftId: "", platform: "douyin" }),
  );
  assert.equal(emptyDraft.code, "INVALID_PAYLOAD");

  assert.deepEqual(await queue.listConfigs(), []);
  assert.equal(await store.list().then((items) => items.length), 0);
});

test("queue state IPCs report INTERNAL_ERROR when the queue store is unavailable", async () => {
  const harness = await makeStudioHarness();
  const handlers = createIpcHandlers({ ...harness.deps, scheduleQueue: undefined });
  for (const channel of ["schedule:queue-state", "schedule:queue-save", "schedule:queue-next-slot"] as const) {
    const payload =
      channel === "schedule:queue-save"
        ? { platform: "x", timezone: "Asia/Shanghai", slots: [{ dayOfWeek: 1, hour: 9, minute: 0 }] }
        : channel === "schedule:queue-next-slot"
          ? { draftId: harness.draftId, platform: "x" }
          : null;
    assert.equal(expectError(await handlers[channel](payload)).code, "INTERNAL_ERROR");
  }
});
