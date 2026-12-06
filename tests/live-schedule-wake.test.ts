import assert from "node:assert/strict";
import test from "node:test";
import { MemoryStorageDriver } from "../packages/core/src/storage/storage-driver.ts";
import {
  ScheduleScheduler,
  ScheduleStore,
} from "../packages/core/src/schedule/index.ts";
import type { ScheduleNotification } from "../packages/core/src/schedule/index.ts";
import {
  applyScheduleBadge,
  bindScheduleWakeCatchUp,
  createScheduleServices,
} from "../apps/desktop/src/main/schedule.ts";
import { expectError, expectOk } from "./helpers/ipc-base-harness.ts";
import { makeStudioHarness } from "./helpers/ipc-studio-harness.ts";

const FIXED_NOW = new Date("2026-12-07T09:00:00.000Z");

test("ScheduleScheduler defaults to the 60s persistence interval", async () => {
  const intervals: number[] = [];
  const store = new ScheduleStore(new MemoryStorageDriver(), { now: () => FIXED_NOW });
  const scheduler = new ScheduleScheduler({
    store,
    notify: async () => undefined,
    now: () => FIXED_NOW,
    setIntervalFn: ((_fn: () => void, ms: number) => {
      intervals.push(ms);
      return 1 as unknown as ReturnType<typeof setInterval>;
    }) as typeof setInterval,
    clearIntervalFn: (() => undefined) as typeof clearInterval,
  });
  scheduler.start();
  assert.deepEqual(intervals, [60_000]);
  scheduler.stop();
});

test("simulated wake-from-sleep notifies once for catch-up items and skips stale ones", async () => {
  const notifications: ScheduleNotification[] = [];
  const errors: unknown[] = [];
  const services = createScheduleServices({
    storage: new MemoryStorageDriver(),
    notify: (notification) => {
      notifications.push(notification);
    },
    now: () => FIXED_NOW,
  });
  const overdue = await services.store.create({
    draftId: "wake-due",
    platform: "wechat-mp",
    plannedAt: "2026-12-07T07:00:00.000Z",
  });
  const stale = await services.store.create({
    draftId: "wake-stale",
    platform: "douyin",
    plannedAt: "2026-12-06T06:00:00.000Z",
  });

  const listeners: Array<() => void | Promise<void>> = [];
  const wake = bindScheduleWakeCatchUp(
    { on: (_event, listener) => listeners.push(listener) },
    services.scheduler,
    (error) => errors.push(error),
  );
  assert.ok(wake);
  assert.equal(listeners.length, 1);

  await listeners[0]!();
  assert.deepEqual(errors, []);
  assert.equal(notifications.length, 1);
  assert.equal(notifications[0]!.title, "创作排期提醒");
  assert.equal(notifications[0]!.dueCount, 1);
  assert.deepEqual(notifications[0]!.itemIds, [overdue.id]);
  assert.equal(notifications[0]!.body, "您有 1 条定时创作计划已到时间");

  const items = await services.store.list();
  assert.ok(items.find((item) => item.id === overdue.id)!.remindedAt);
  assert.equal(items.find((item) => item.id === stale.id)!.remindedAt, undefined);

  await wake!();
  assert.equal(notifications.length, 1);
  services.dispose();
});

test("wake binding is inert without a power monitor and reports scan failures", async () => {
  const failing = {
    tick: async () => {
      throw new Error("scan failed");
    },
  };
  assert.equal(bindScheduleWakeCatchUp(undefined, failing as never), null);

  const errors: unknown[] = [];
  let resumeListener: (() => void | Promise<void>) | undefined;
  const wake = bindScheduleWakeCatchUp(
    {
      on: (_event, listener) => {
        resumeListener = listener;
      },
    },
    failing as never,
    (error) => errors.push(error),
  );
  assert.ok(wake);
  assert.ok(resumeListener);
  await wake!();
  assert.equal(errors.length, 1);
});

test("applyScheduleBadge updates the native badge and clears it at zero", () => {
  const counts: number[] = [];
  applyScheduleBadge({ app: { setBadgeCount: (count) => counts.push(count) } }, 2);
  applyScheduleBadge({ app: { setBadgeCount: (count) => counts.push(count) } }, 0);
  assert.deepEqual(counts, [2, 0]);

  const dock: string[] = [];
  applyScheduleBadge({ app: { dock: { setBadge: (text) => dock.push(text) } } }, 3);
  applyScheduleBadge({ app: { dock: { setBadge: (text) => dock.push(text) } } }, 0);
  assert.deepEqual(dock, ["3", ""]);

  applyScheduleBadge({}, 5);
});

test("guardrail precheck moves scheduled items to attention_needed without pushing", async () => {
  const store = new ScheduleStore(new MemoryStorageDriver(), { now: () => FIXED_NOW });
  const harness = await makeStudioHarness({
    draftMarkdown: "# 合规测试\n\n根治失眠，稳赚不赔",
    scheduleStore: store,
    sleep: async () => undefined,
  });

  const batchItem = await store.create({
    draftId: harness.draftId,
    platform: "wechat-mp",
    plannedAt: "2026-12-08T09:00:00.000Z",
  });
  const batch = expectOk<{ results: Array<{ platform: string; status: string }> }>(
    await harness.handlers["studio:push-drafts-batch"]({
      draftId: harness.draftId,
      platforms: ["wechat-mp"],
    }),
  );
  assert.deepEqual(batch.results.map((result) => result.status), ["guardrail_blocked"]);
  assert.equal(harness.pushes.length, 0);

  const singleItem = await store.create({
    draftId: harness.draftId,
    platform: "douyin",
    plannedAt: "2026-12-08T10:00:00.000Z",
  });
  assert.equal(
    expectError(
      await harness.handlers["studio:push-drafts"]({
        draftId: harness.draftId,
        platform: "douyin",
      }),
    ).code,
    "GUARDRAIL_BLOCKED",
  );
  assert.equal(harness.pushes.length, 0);

  const items = await store.list();
  for (const id of [batchItem.id, singleItem.id]) {
    const item = items.find((entry) => entry.id === id)!;
    assert.equal(item.status, "attention_needed");
    assert.equal(item.lastError, "guardrail_blocked");
  }
});
