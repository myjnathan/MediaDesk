import assert from "node:assert/strict";
import test from "node:test";
import { createCalendarHandlers } from "../apps/desktop/src/main/handlers-calendar.ts";
import type { DesktopIpcDependencies } from "../apps/desktop/src/main/ipc-types.ts";
import type {
  CalendarCreateDraftResponse,
  CalendarListNodesResponse,
  CalendarScheduleNodeResponse,
} from "../apps/desktop/src/shared/ipc-calendar-types.ts";
import { MediaDeskRuntime } from "../packages/core/src/facade/media-desk-runtime.ts";
import {
  CALENDAR_SETTINGS_KEY,
  DEFAULT_CALENDAR_TIMEZONE,
  DEFAULT_LEAD_DAYS,
  FIXED_FESTIVALS,
  LUNAR_FESTIVALS,
  MAX_RANGE_DAYS,
  MarketingCalendarError,
  MarketingCalendarStore,
  SOLAR_TERMS,
  addDaysToDateKey,
  countdownDays,
  listUpcomingNodes,
  localDateKey,
  lunarDayLabel,
  normalizeDateKey,
  prepareStatus,
} from "../packages/core/src/marketing-calendar/index.ts";
import { ScheduleStore } from "../packages/core/src/schedule/schedule-store.ts";
import { ScheduleQueueStore } from "../packages/core/src/schedule/queue-store.ts";
import { MemoryStorageDriver } from "../packages/core/src/storage/storage-driver.ts";
import { expectError, expectOk, type Handler } from "./helpers/ipc-base-harness.ts";

const FIXED = new Date("2026-12-08T00:00:00.000Z");
const ALL_WEEK = [1, 2, 3, 4, 5, 6, 7].map((dayOfWeek) => ({ dayOfWeek, hour: 9, minute: 0 }));

function assertOk<T extends { ok: boolean }>(result: T): Extract<T, { ok: true }> {
  if (!result.ok) throw new Error(`expected ok: ${JSON.stringify(result)}`);
  return result as Extract<T, { ok: true }>;
}

test("12 months of Asia/Shanghai nodes are sorted, unique and complete", () => {
  const result = listUpcomingNodes({
    timezone: "Asia/Shanghai",
    now: FIXED,
    from: "2026-01-01",
    to: "2026-12-31",
  });
  const ok = assertOk(result);
  assert.equal(ok.timezone, "Asia/Shanghai");
  assert.equal(ok.nodes.length, 17 + 10 + 24);

  const dates = ok.nodes.map((node) => node.date);
  assert.deepEqual([...dates].sort(), dates, "nodes must be sorted by date");
  const ids = new Set(ok.nodes.map((node) => node.id));
  assert.equal(ids.size, ok.nodes.length, "node ids must be unique");
  for (const node of ok.nodes) {
    assert.ok(node.date >= "2026-01-01" && node.date <= "2026-12-31");
  }

  const springFestival = ok.nodes.find((node) => node.name === "春节");
  assert.ok(springFestival, "春节 must be present");
  assert.equal(springFestival.kind, "lunar");
  assert.equal(springFestival.date, "2026-02-17");
  assert.equal(springFestival.lunar, "正月初一");
  assert.equal(springFestival.status, "已过");

  for (const term of SOLAR_TERMS) {
    assert.ok(
      ok.nodes.some((node) => node.kind === "solar-term" && node.name === term.name),
      `missing 节气 ${term.name}`,
    );
  }
  assert.ok(ok.nodes.some((node) => node.name === "中秋节" && node.date === "2026-09-25"));
  assert.equal(FIXED_FESTIVALS.length, 17);
  assert.equal(LUNAR_FESTIVALS.length, 10);
  assert.equal(MAX_RANGE_DAYS, 800);
});

test("an invalid IANA zone is a structured failure, never a throw", () => {
  const badZone = listUpcomingNodes({ timezone: "Mars/Base", now: FIXED });
  assert.equal(badZone.ok, false);
  if (!badZone.ok) assert.equal(badZone.code, "INVALID_TIMEZONE");

  const tooWide = listUpcomingNodes({
    timezone: "Asia/Shanghai",
    now: FIXED,
    from: "2026-01-01",
    to: "2029-12-31",
  });
  assert.equal(tooWide.ok, false);
  if (!tooWide.ok) assert.equal(tooWide.code, "INVALID_RANGE");

  const backwards = listUpcomingNodes({
    timezone: "Asia/Shanghai",
    now: FIXED,
    from: "2026-12-31",
    to: "2026-01-01",
  });
  assert.equal(backwards.ok, false);
});

test("today is the configured zone's local calendar date and drives status", () => {
  assert.equal(localDateKey("2026-09-23T23:30:00.000Z", "Asia/Shanghai"), "2026-09-24");
  assert.equal(localDateKey("2026-09-23T23:30:00.000Z", "UTC"), "2026-09-23");
  assert.equal(localDateKey("not-a-date", "UTC"), null);
  assert.equal(localDateKey(FIXED, "Mars/Base"), null);

  assert.equal(prepareStatus(10, 7), "未开始");
  assert.equal(prepareStatus(7, 7), "准备中");
  assert.equal(prepareStatus(0, 7), "今天");
  assert.equal(prepareStatus(-1, 7), "已过");
  assert.equal(countdownDays("2026-10-01", "2026-09-24"), 7);
  assert.equal(addDaysToDateKey("2026-12-31", 1), "2027-01-01");
  assert.equal(addDaysToDateKey("2027-01-01", -7), "2026-12-25");
  assert.equal(normalizeDateKey("2026-02-30"), null);
  assert.equal(normalizeDateKey("2026-02-28"), "2026-02-28");
  assert.equal(lunarDayLabel(1), "初一");
  assert.equal(lunarDayLabel(15), "十五");
  assert.equal(lunarDayLabel(23), "廿三");

  const result = listUpcomingNodes({
    timezone: "Asia/Shanghai",
    now: "2026-09-23T23:30:00.000Z",
    from: "2026-09-24",
    to: "2026-09-30",
  });
  assert.equal(assertOk(result).today, "2026-09-24");
});

interface Fixture {
  storage: MemoryStorageDriver;
  runtime: MediaDeskRuntime;
  schedule: ScheduleStore;
  queue: ScheduleQueueStore;
  store: MarketingCalendarStore;
  templateId: string;
}

async function makeFixture(): Promise<Fixture> {
  const storage = new MemoryStorageDriver();
  const now = () => new Date(FIXED);
  const runtime = new MediaDeskRuntime({ storage, now });
  const schedule = new ScheduleStore(storage, { now });
  const queue = new ScheduleQueueStore({ storage, scheduleStore: schedule, now });
  await queue.saveConfig({ platform: "wechat-mp", timezone: "Asia/Shanghai", slots: ALL_WEEK });
  const template = await runtime.templatesStore.save({
    name: "节点模板",
    body: "# {{title}}\n\n发布于 {{date}}\n",
  });
  const store = new MarketingCalendarStore({
    storage,
    templates: runtime.templatesStore,
    drafts: runtime,
    schedule,
    queue,
    now,
  });
  return { storage, runtime, schedule, queue, store, templateId: template.id };
}

test("create-draft expands {{date}} to the node date and persists one draft", async () => {
  const { storage, runtime, store, templateId } = await makeFixture();
  const created = await store.createDraftFromNode({ templateId, nodeDate: "2027-01-01", title: "元旦" });
  assert.match(created.text, /2027-01-01/);
  assert.equal(created.nodeDate, "2027-01-01");
  assert.equal(created.timezone, DEFAULT_CALENDAR_TIMEZONE);

  const drafts = await runtime.listDrafts();
  assert.equal(drafts.length, 1);
  assert.equal(drafts[0]!.title, "元旦");
  assert.ok(drafts[0]!.markdown.includes("2027-01-01"));

  const settings = await store.getSettings();
  assert.deepEqual(settings, {
    timezone: DEFAULT_CALENDAR_TIMEZONE,
    leadDays: DEFAULT_LEAD_DAYS,
  });
  await store.saveSettings({ leadDays: 7 });
  assert.deepEqual(await storage.readJson(CALENDAR_SETTINGS_KEY), {
    timezone: DEFAULT_CALENDAR_TIMEZONE,
    leadDays: 7,
  });
});

test("schedule-node lands on the last open slot strictly before nodeDate - leadDays", async () => {
  const { store, schedule, templateId } = await makeFixture();
  const result = await store.scheduleNodeToQueue({
    templateId,
    nodeDate: "2027-01-01",
    platform: "wechat-mp",
    title: "元旦",
  });
  assert.equal(result.scheduled, true);
  if (!result.scheduled) return;
  assert.equal(result.targetDate, "2026-12-25");
  assert.equal(result.item.status, "scheduled");
  assert.equal(result.item.plannedAt, result.slot.plannedAt);
  assert.equal(result.guardrail, null);
  const target = Date.parse("2026-12-25T00:00:00+08:00");
  assert.ok(Date.parse(result.item.plannedAt as string) < target);

  const items = await schedule.list();
  assert.equal(items.length, 1);
  assert.equal(items[0]!.status, "scheduled");
});

test("a missing queue config returns a guardrail message with storage unchanged", async () => {
  const { storage, runtime, schedule, templateId } = await makeFixture();
  const emptyQueue = new ScheduleQueueStore({
    storage: new MemoryStorageDriver(),
    scheduleStore: schedule,
    now: () => new Date(FIXED),
  });
  const store = new MarketingCalendarStore({
    storage,
    templates: runtime.templatesStore,
    drafts: runtime,
    schedule,
    queue: emptyQueue,
    now: () => new Date(FIXED),
  });
  const before = (await schedule.list()).length;
  const blocked = await store.scheduleNodeToQueue({
    templateId,
    nodeDate: "2027-01-01",
    platform: "wechat-mp",
  });
  assert.equal(blocked.scheduled, false);
  if (!blocked.scheduled) assert.ok((blocked.guardrail ?? "").length > 0);
  assert.equal((await schedule.list()).length, before);
  assert.equal((await runtime.listDrafts()).length, 0);
});

test("a node whose target is already past has no open slot before it", async () => {
  const { store, schedule, templateId } = await makeFixture();
  const blocked = await store.scheduleNodeToQueue({
    templateId,
    nodeDate: "2026-12-09",
    platform: "wechat-mp",
    leadDays: 7,
  });
  assert.equal(blocked.scheduled, false);
  if (!blocked.scheduled) assert.match(blocked.guardrail, /2026-12-02/);
  assert.deepEqual(await schedule.list(), []);
});

test("invalid stored settings surface a MarketingCalendarError, not a crash", async () => {
  const valid = await makeFixture();
  const listed = await valid.store.listNodes({ timezone: "Mars/Base" });
  assert.equal(listed.ok, false);
  if (!listed.ok) assert.equal(listed.code, "INVALID_TIMEZONE");

  const broken = await makeFixture();
  await broken.storage.writeJson(CALENDAR_SETTINGS_KEY, { timezone: "Mars/Base", leadDays: 7 });
  await assert.rejects(
    () => broken.store.getSettings(),
    (error: unknown) => error instanceof MarketingCalendarError && error.code === "INVALID_TIMEZONE",
  );
});

function calendarHandlers(store: MarketingCalendarStore): Record<string, Handler> {
  const deps = { calendarStore: store, now: () => new Date(FIXED) } as unknown as DesktopIpcDependencies;
  return createCalendarHandlers(deps) as unknown as Record<string, Handler>;
}

test("calendar IPC round-trips list/create/schedule without a push path", async () => {
  const { store, templateId } = await makeFixture();
  const handlers = calendarHandlers(store);
  assert.deepEqual(Object.keys(handlers).sort(), [
    "calendar:create-draft",
    "calendar:list-nodes",
    "calendar:schedule-node",
  ]);

  const listed = expectOk<CalendarListNodesResponse>(
    await handlers["calendar:list-nodes"]!({
      timezone: "Asia/Shanghai",
      from: "2026-01-01",
      to: "2026-12-31",
    }),
  );
  assert.ok(listed.nodes.length > 0);

  const badZone = await handlers["calendar:list-nodes"]!({ timezone: "Mars/Base" });
  assert.equal(expectError(badZone).code, "INVALID_TIMEZONE");

  const created = expectOk<CalendarCreateDraftResponse>(
    await handlers["calendar:create-draft"]!({
      templateId,
      nodeDate: "2027-01-01",
      title: "元旦",
    }),
  );
  assert.ok(created.draft.id.length > 0);
  assert.match(created.text, /2027-01-01/);

  const scheduled = expectOk<CalendarScheduleNodeResponse>(
    await handlers["calendar:schedule-node"]!({
      templateId,
      nodeDate: "2027-01-01",
      platform: "wechat-mp",
    }),
  );
  assert.equal(scheduled.scheduled, true);

  const badPlatform = await handlers["calendar:schedule-node"]!({
    templateId,
    nodeDate: "2027-01-01",
    platform: "myspace",
  });
  assert.equal(expectError(badPlatform).code, "INVALID_PAYLOAD");
});
