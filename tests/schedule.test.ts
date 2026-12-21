import assert from "node:assert/strict";
import test from "node:test";
import {
  MemoryStorageDriver,
} from "../packages/core/src/storage/storage-driver.ts";
import {
  SCHEDULE_STORAGE_KEY,
  ScheduleError,
  ScheduleScheduler,
  ScheduleStore,
  scheduleDigest,
  scheduleItemDigest,
} from "../packages/core/src/schedule/index.ts";
import type { ScheduleItem, ScheduleNotification } from "../packages/core/src/schedule/index.ts";

const FIXED_NOW = new Date("2026-12-06T12:00:00.000Z");

function makeStore(options: { storage?: MemoryStorageDriver; now?: () => Date } = {}): {
  store: ScheduleStore;
  storage: MemoryStorageDriver;
} {
  const storage = options.storage ?? new MemoryStorageDriver();
  let counter = 0;
  const store = new ScheduleStore(storage, {
    now: options.now ?? (() => FIXED_NOW),
    idFactory: () => `id-${++counter}`,
  });
  return { store, storage };
}

function expectScheduleError(error: unknown, code: string): void {
  assert.ok(error instanceof ScheduleError, `expected ScheduleError, got ${String(error)}`);
  assert.equal(error.code, code);
}

test("ScheduleStore create derives draft or scheduled status from plannedAt", async () => {
  const { store, storage } = makeStore();
  const draft = await store.create({ draftId: "draft-1", platform: "wechat-mp" });
  assert.equal(draft.status, "draft");
  assert.equal(draft.plannedAt, null);
  assert.equal(draft.guardrailPassed, false);
  assert.equal(draft.createdAt, FIXED_NOW.toISOString());

  const scheduled = await store.create({
    draftId: "draft-2",
    platform: "xiaohongshu",
    plannedAt: "2026-12-07T09:30:00.000Z",
    guardrailPassed: true,
  });
  assert.equal(scheduled.status, "scheduled");
  assert.equal(scheduled.guardrailPassed, true);

  assert.equal(await storage.exists(SCHEDULE_STORAGE_KEY), true);
  assert.equal((await store.list()).length, 2);

  for (const input of [
    { draftId: "", platform: "wechat-mp" as const },
    { draftId: "x", platform: "unknown" as never },
    { draftId: "x".repeat(257), platform: "wechat-mp" as const },
    { draftId: "draft-3", platform: "wechat-mp" as const, plannedAt: "not-a-date" },
  ]) {
    await assert.rejects(store.create(input), (error) => {
      expectScheduleError(error, "invalid_input");
      return true;
    });
  }
  assert.equal((await store.list()).length, 2);
});

test("ScheduleStore transitions enforce the state machine and clear reminders", async () => {
  const { store } = makeStore();
  const created = await store.create({
    draftId: "draft-1",
    platform: "douyin",
    plannedAt: "2026-12-06T12:30:00.000Z",
  });
  await store.markReminded([created.id], "2026-12-06T12:01:00.000Z");
  await store.markAttention(created.id, "session_expired");

  const rescheduled = await store.reschedule(created.id, "2026-12-08T10:00:00.000Z");
  assert.equal(rescheduled.status, "scheduled");
  assert.equal(rescheduled.lastError, undefined);
  assert.equal(rescheduled.remindedAt, undefined);

  const attention = await store.markAttention(created.id, "session_expired");
  assert.equal(attention.status, "attention_needed");
  assert.equal(attention.lastError, "session_expired");

  const ready = await store.markReady(created.id, "remote-1");
  assert.equal(ready.status, "ready_in_draftbox");
  assert.equal(ready.remoteDraftId, "remote-1");

  const completed = await store.complete(created.id);
  assert.equal(completed.status, "completed");
  const again = await store.complete(created.id);
  assert.equal(again.status, "completed");
  assert.equal(again.updatedAt, completed.updatedAt);

  await assert.rejects(store.reschedule(created.id, "2026-12-09T10:00:00.000Z"), (error) => {
    expectScheduleError(error, "invalid_transition");
    return true;
  });
  await assert.rejects(store.markReady("missing"), (error) => {
    expectScheduleError(error, "not_found");
    return true;
  });
});

test("ScheduleStore persists across instances, orders items, and rejects corrupt JSON", async () => {
  const storage = new MemoryStorageDriver();
  let counter = 0;
  const idFactory = () => `id-${++counter}`;
  const store = new ScheduleStore(storage, { now: () => FIXED_NOW, idFactory });
  await store.create({
    draftId: "later",
    platform: "wechat-mp",
    plannedAt: "2026-12-10T00:00:00.000Z",
  });
  await store.create({ draftId: "draft-only", platform: "x" });
  await store.create({
    draftId: "earlier",
    platform: "douyin",
    plannedAt: "2026-12-07T00:00:00.000Z",
  });

  const reloaded = new ScheduleStore(storage, { now: () => FIXED_NOW, idFactory });
  const items = await reloaded.list();
  assert.deepEqual(
    items.map((item) => item.draftId),
    ["earlier", "later", "draft-only"],
  );

  await storage.writeText(SCHEDULE_STORAGE_KEY, "{not json");
  await assert.rejects(reloaded.list(), (error) => {
    expectScheduleError(error, "corrupt_store");
    return true;
  });
  assert.equal(await storage.readText(SCHEDULE_STORAGE_KEY), "{not json");
});

test("ScheduleStore links batch pushes by draft and platform", async () => {
  const { store } = makeStore();
  const item = await store.create({
    draftId: "draft-1",
    platform: "wechat-mp",
    plannedAt: "2026-12-06T11:00:00.000Z",
  });
  const ready = await store.markReadyForDraft("draft-1", "wechat-mp", "remote-9");
  assert.equal(ready.length, 1);
  assert.equal(ready[0]!.status, "ready_in_draftbox");
  assert.equal(ready[0]!.remoteDraftId, "remote-9");

  const attention = await store.markAttentionForDraft("draft-1", "wechat-mp", "session_expired");
  assert.equal(attention[0]!.status, "attention_needed");
  assert.equal(attention[0]!.lastError, "session_expired");
  assert.equal(item.id, attention[0]!.id);

  const other = await store.markAttentionForDraft("draft-1", "douyin", "session_expired");
  assert.deepEqual(other, []);
});

test("ScheduleStore scan separates due, catch-up, and stale items with a summary", async () => {
  const { store } = makeStore();
  const due1h = await store.create({
    draftId: "due-1h",
    platform: "wechat-mp",
    plannedAt: "2026-12-06T11:00:00.000Z",
  });
  const due25h = await store.create({
    draftId: "due-25h",
    platform: "douyin",
    plannedAt: "2026-12-05T11:00:00.000Z",
  });
  await store.create({
    draftId: "future",
    platform: "x",
    plannedAt: "2026-12-06T13:00:00.000Z",
  });
  const reminded = await store.create({
    draftId: "reminded",
    platform: "xiaohongshu",
    plannedAt: "2026-12-06T11:30:00.000Z",
  });
  await store.markReminded([reminded.id], "2026-12-06T11:31:00.000Z");

  const scan = await store.scan(FIXED_NOW);
  assert.equal(scan.now, FIXED_NOW.toISOString());
  assert.deepEqual(scan.due.map((item) => item.draftId), ["due-25h", "due-1h"]);
  assert.deepEqual(scan.catchUp.map((item) => item.draftId), ["due-1h"]);
  assert.deepEqual(scan.stale.map((item) => item.draftId), ["due-25h"]);
  assert.equal(scan.catchUp[0]!.overdueMs, 3_600_000);
  assert.equal(scan.stale[0]!.overdueMs, 25 * 3_600_000);
  assert.deepEqual(scan.summary, {
    dueCount: 2,
    catchUpCount: 1,
    staleCount: 1,
    message: "您有 1 条定时创作计划已到时间",
  });
  assert.equal(due1h.id, scan.catchUp[0]!.id);
  assert.equal(due25h.id, scan.stale[0]!.id);
});

test("ScheduleScheduler ticks immediately, notifies once, and marks reminded", async () => {
  const { store } = makeStore();
  const due = await store.create({
    draftId: "due",
    platform: "wechat-mp",
    plannedAt: "2026-12-06T11:00:00.000Z",
  });
  const notifications: ScheduleNotification[] = [];
  const intervals: Array<() => void> = [];
  const cleared: unknown[] = [];
  const scheduler = new ScheduleScheduler({
    store,
    notify: (notification) => {
      notifications.push(notification);
    },
    now: () => FIXED_NOW,
    setIntervalFn: ((fn: () => void) => {
      intervals.push(fn);
      return 1 as unknown as ReturnType<typeof setInterval>;
    }) as typeof setInterval,
    clearIntervalFn: ((handle: unknown) => {
      cleared.push(handle);
    }) as typeof clearInterval,
  });

  scheduler.start();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(intervals.length, 1);
  assert.equal(notifications.length, 1);
  assert.equal(notifications[0]!.title, "创作排期提醒");
  assert.equal(notifications[0]!.dueCount, 1);
  assert.deepEqual(notifications[0]!.itemIds, [due.id]);
  assert.equal(notifications[0]!.body, "您有 1 条定时创作计划已到时间");

  const stored = await store.list();
  assert.equal(stored[0]!.remindedAt, FIXED_NOW.toISOString());
  assert.deepEqual((await store.scan(FIXED_NOW)).catchUp, []);

  intervals[0]!();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(notifications.length, 1);

  scheduler.stop();
  scheduler.stop();
  assert.deepEqual(cleared, [1]);
});

test("ScheduleScheduler retries after notify failure without marking reminded", async () => {
  const { store } = makeStore();
  const due = await store.create({
    draftId: "due",
    platform: "douyin",
    plannedAt: "2026-12-06T11:00:00.000Z",
  });
  const errors: unknown[] = [];
  let attempts = 0;
  const scheduler = new ScheduleScheduler({
    store,
    notify: async () => {
      attempts += 1;
      if (attempts === 1) throw new Error("notification blocked");
    },
    now: () => FIXED_NOW,
    onError: (error) => errors.push(error),
  });

  const first = await scheduler.tick();
  assert.equal(first.catchUp.length, 1);
  assert.equal(errors.length, 1);
  assert.equal((await store.list())[0]!.remindedAt, undefined);

  const second = await scheduler.tick();
  assert.equal(second.catchUp.length, 1);
  assert.equal(attempts, 2);
  assert.equal((await store.list())[0]!.remindedAt, FIXED_NOW.toISOString());
  assert.equal(due.id, (await store.list())[0]!.id);
});

test("ScheduleScheduler skips overlapping ticks and never pushes drafts", async () => {
  let resolveNotify: (() => void) | null = null;
  let notifications = 0;
  const { store } = makeStore();
  await store.create({
    draftId: "due",
    platform: "wechat-mp",
    plannedAt: "2026-12-06T11:00:00.000Z",
  });
  const scheduler = new ScheduleScheduler({
    store,
    notify: () => {
      notifications += 1;
      return new Promise<void>((resolve) => {
        resolveNotify = resolve;
      });
    },
    now: () => FIXED_NOW,
  });

  const first = scheduler.tick();
  const second = scheduler.tick();
  await new Promise((resolve) => setImmediate(resolve));
  resolveNotify!();
  await Promise.all([first, second]);
  assert.equal(notifications, 1);
});

test("ScheduleScheduler emits one notification per digest and once more after a real change", async () => {
  const { store, storage } = makeStore();
  const due = await store.create({
    draftId: "digest-due",
    platform: "xiaohongshu",
    plannedAt: "2026-12-06T11:00:00.000Z",
  });
  const notifications: ScheduleNotification[] = [];
  const scheduler = new ScheduleScheduler({
    store,
    notify: (notification) => {
      notifications.push(notification);
    },
    now: () => FIXED_NOW,
  });

  await scheduler.tick();
  assert.equal(notifications.length, 1);
  assert.equal(notifications[0]!.digest, scheduleDigest([due]));
  const firstStored = (await store.list())[0]!;
  assert.equal(firstStored.lastNotifiedDigest, scheduleItemDigest(due));
  assert.equal(firstStored.remindedAt, FIXED_NOW.toISOString());

  await scheduler.tick();
  assert.equal(notifications.length, 1);

  const raw = (await storage.readJson<ScheduleItem[]>(SCHEDULE_STORAGE_KEY))!;
  await storage.writeJson(
    SCHEDULE_STORAGE_KEY,
    raw.map((item) => {
      const next = { ...item };
      delete next.remindedAt;
      delete next.lastNotifiedDigest;
      return next;
    }),
  );
  await scheduler.tick();
  assert.equal(notifications.length, 1);
  assert.equal((await store.list())[0]!.lastNotifiedDigest, scheduleItemDigest(due));

  const rescheduled = await store.reschedule(due.id, "2026-12-06T11:10:00.000Z");
  assert.equal(rescheduled.remindedAt, undefined);
  assert.equal(rescheduled.lastNotifiedDigest, undefined);
  await scheduler.tick();
  assert.equal(notifications.length, 2);
  assert.notEqual(notifications[1]!.digest, notifications[0]!.digest);
  await scheduler.tick();
  assert.equal(notifications.length, 2);
});

test("storage corruption surfaces as ScheduleError from the store, not silently cleared", async () => {
  const storage = new MemoryStorageDriver();
  const store = new ScheduleStore(storage, { now: () => FIXED_NOW, idFactory: () => "id" });
  await storage.writeText(SCHEDULE_STORAGE_KEY, "");
  await assert.rejects(store.list(), (error) => {
    expectScheduleError(error, "corrupt_store");
    return true;
  });
  assert.equal(await storage.readText(SCHEDULE_STORAGE_KEY), "");
});

test("ScheduleStore scopes list and completion strictly by creator account", async () => {
  const { store } = makeStore();
  const plannedAt = "2026-12-07T09:30:00.000Z";
  const defaultItem = await store.create({ draftId: "默认提醒", platform: "xiaohongshu", plannedAt });
  const accountA = await store.create({
    draftId: "账号A提醒", platform: "xiaohongshu", plannedAt, accountId: "acct_a",
  });
  const accountB = await store.create({
    draftId: "账号B提醒", platform: "xiaohongshu", plannedAt, accountId: "acct_b",
  });

  assert.equal(defaultItem.accountId, null);
  assert.equal(accountA.accountId, "acct_a");
  assert.equal((await store.list()).length, 3);
  assert.deepEqual((await store.list("acct_a")).map((row) => row.id), [accountA.id]);
  assert.deepEqual((await store.list("acct_b")).map((row) => row.id), [accountB.id]);
  assert.deepEqual((await store.list(null)).map((row) => row.id), [defaultItem.id]);
  assert.equal(
    (await store.list("acct_b")).some((row) => row.id === accountA.id),
    false,
    "account B must not see account A reminders",
  );

  await assert.rejects(store.complete(accountA.id, "acct_b"), (error) => {
    expectScheduleError(error, "not_found");
    return true;
  });
  assert.equal((await store.list("acct_a"))[0]!.status, "scheduled");
  const completed = await store.complete(accountA.id, "acct_a");
  assert.equal(completed.status, "completed");
  assert.equal((await store.list("acct_a"))[0]!.status, "completed");

  await assert.rejects(
    store.create({ draftId: "bad", platform: "x", accountId: 123 as never }),
    (error) => {
      expectScheduleError(error, "invalid_input");
      return true;
    },
  );
});
