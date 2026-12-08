import assert from "node:assert/strict";
import test from "node:test";
import { createIpcHandlers } from "../apps/desktop/src/main/index.ts";
import {
  BULK_COLUMNS,
  BULK_IMPORT_STORAGE_KEY,
  BulkImportStore,
  ScheduleQueueStore,
  ScheduleStore,
  applyBulkImport,
  detectColumnMap,
  normalizeBulkTitle,
  parseBulkDate,
  parseBulkTable,
  parseBulkTime,
  planBulkImport,
  resolvePlatformAlias,
  splitBulkTags,
  toBulkRows,
  type BulkImportColumnKey,
  type BulkImportColumnMap,
  type BulkImportPlan,
  type BulkImportPort,
  type BulkPlanOptions,
  type BulkRow,
} from "../packages/core/src/schedule/index.ts";
import { MemoryStorageDriver } from "../packages/core/src/storage/storage-driver.ts";
import { expectError, expectOk } from "./helpers/ipc-base-harness.ts";
import { makeStudioHarness } from "./helpers/ipc-studio-harness.ts";

const NOW = new Date("2026-12-07T00:00:00.000Z"); // Monday 08:00 Asia/Shanghai
const SHANGHAI = "Asia/Shanghai";

const BLANK: Record<BulkImportColumnKey, string> = {
  date: "",
  time: "",
  platform: "",
  title: "",
  body: "",
  category: "",
  tags: "",
  cover: "",
  externalId: "",
};

function row(n: number, values: Partial<Record<BulkImportColumnKey, string>>): BulkRow {
  return { row: n, values: { ...BLANK, ...values } };
}

function options(overrides: Partial<BulkPlanOptions> = {}): BulkPlanOptions {
  return {
    timezone: SHANGHAI,
    autoQueue: false,
    updateExisting: false,
    now: NOW,
    queueConfigs: [],
    existing: [],
    mappings: {},
    ...overrides,
  };
}

function makePort() {
  const drafts: Array<{ title?: string; markdown?: string }> = [];
  const schedules: Array<{ draftId: string; platform: string; plannedAt: string }> = [];
  const saves: Array<{ draftId: string; title?: string; markdown?: string }> = [];
  const reschedules: Array<{ id: string; plannedAt: string }> = [];
  let seq = 0;
  const port: BulkImportPort = {
    createDraft: async (input) => {
      const id = `draft-${++seq}`;
      drafts.push(input);
      return { id };
    },
    saveDraft: async (draftId, patch) => {
      saves.push({ draftId, ...patch });
      return { id: draftId };
    },
    createSchedule: async (input) => {
      const id = `item-${++seq}`;
      schedules.push({ ...input });
      return { id };
    },
    reschedule: async (id, plannedAt) => {
      reschedules.push({ id, plannedAt });
      return { id };
    },
  };
  return { port, drafts, schedules, saves, reschedules };
}

test("parses Markdown and CSV tables, detects columns and normalizes aliases", () => {
  const markdown = [
    "| 日期 | 时间 | 平台 | 标题 | 正文 | 外部ID |",
    "| --- | --- | --- | --- | --- | --- |",
    "| 2026-12-08 | 09:00 | 小红书 | 标题一 | 正文一 | ext-1 |",
  ].join("\n");
  const table = parseBulkTable(markdown);
  assert.deepEqual(table.headers, ["日期", "时间", "平台", "标题", "正文", "外部ID"]);
  assert.equal(table.rows.length, 1);
  const map = detectColumnMap(table.headers);
  assert.equal(map.platform, "平台");
  assert.equal(map.externalId, "外部ID");
  assert.equal(map.tags, null);
  const rows = toBulkRows(table.headers, table.rows, map);
  assert.equal(rows[0]!.values.title, "标题一");
  assert.equal(rows[0]!.values.category, "");
  assert.equal(rows[0]!.row, 1);

  const csv = parseBulkTable("平台,标题,时间\n少数派,CSV 标题,10:30");
  assert.deepEqual(csv.headers, ["平台", "标题", "时间"]);
  assert.equal(csv.rows[0]![1], "CSV 标题");

  assert.equal(BULK_COLUMNS.find((column) => column.key === "date")!.label, "日期");
  assert.equal(resolvePlatformAlias("小红书"), "xiaohongshu");
  assert.equal(resolvePlatformAlias("少数派"), "sspai");
  assert.equal(resolvePlatformAlias("twitter"), "x");
  assert.equal(resolvePlatformAlias("微博"), null);

  assert.deepEqual(parseBulkDate("2026年12月8日"), { year: 2026, month: 12, day: 8 });
  assert.deepEqual(parseBulkDate("2026/12/08"), { year: 2026, month: 12, day: 8 });
  assert.equal(parseBulkDate("2026-02-30"), null);
  assert.deepEqual(parseBulkTime("9:05"), { hour: 9, minute: 5 });
  assert.equal(parseBulkTime("24:00"), null);
  assert.equal(normalizeBulkTitle("  A   B "), "a b");
  assert.deepEqual(splitBulkTags("干货, 产品；日常|互动"), ["干货", "产品", "日常", "互动"]);
});

test("mixed rows yield per-row statuses with machine-readable reasons", () => {
  const plan = planBulkImport(
    [
      row(1, { date: "2026-12-08", time: "09:00", platform: "小红书", title: "好行" }),
      row(2, { date: "2026-12-08", time: "09:00", platform: "微博", title: "坏平台" }),
      row(3, { date: "2026-12-08", time: "09:00", platform: "小红书" }),
      row(4, { date: "28/40/2026", time: "09:00", platform: "小红书", title: "坏日期" }),
      row(5, { date: "2026-12-08", time: "9点", platform: "小红书", title: "坏时间" }),
      row(6, { platform: "小红书", title: "缺时间" }),
    ],
    options(),
  );
  assert.deepEqual(
    plan.rows.map((entry) => entry.status),
    ["ok", "error", "error", "error", "error", "error"],
  );
  assert.equal(plan.rows[0]!.plannedAt, "2026-12-08T01:00:00.000Z");
  assert.deepEqual(plan.rows[1]!.reasons, ["unknown_platform"]);
  assert.deepEqual(plan.rows[2]!.reasons, ["missing_title"]);
  assert.equal(plan.rows[3]!.reasons.includes("invalid_date"), true);
  assert.equal(plan.rows[4]!.reasons.includes("invalid_time"), true);
  assert.deepEqual(plan.rows[5]!.reasons, ["missing_time"]);
  assert.equal(plan.summary.error, 5);
  assert.equal(plan.summary.importable, 1);
  assert.equal(plan.rows[1]!.message, "无法识别的平台");
});

test("explicit local times resolve to exact UTC instants, including a DST gap", () => {
  const plan = planBulkImport(
    [
      row(1, { date: "2026-12-07", time: "09:00", platform: "少数派", title: "纽约冬令时" }),
      row(2, { date: "2027-03-14", time: "02:30", platform: "少数派", title: "夏令时跳变" }),
    ],
    options({ timezone: "America/New_York" }),
  );
  assert.equal(plan.rows[0]!.status, "ok");
  assert.equal(plan.rows[0]!.plannedAt, "2026-12-07T14:00:00.000Z");
  assert.equal(plan.rows[1]!.status, "error");
  assert.equal(plan.rows[1]!.reasons.includes("invalid_local_time"), true);
});

test("applying ok rows writes one draft and one scheduled item per row", async () => {
  const plan = planBulkImport(
    [
      row(1, { date: "2026-12-08", time: "09:00", platform: "小红书", title: "甲", body: "正文甲", externalId: "ext-a" }),
      row(2, { date: "2026-12-08", time: "11:00", platform: "小红书", title: "乙", body: "正文乙" }),
      row(3, { date: "2026-12-08", time: "13:00", platform: "小红书", title: "丙", body: "正文丙" }),
    ],
    options(),
  );
  const { port, drafts, schedules } = makePort();
  const result = await applyBulkImport(plan, port);
  assert.equal(result.created.length, 3);
  assert.equal(result.skipped.length, 0);
  assert.deepEqual(
    schedules.map((entry) => [entry.platform, entry.plannedAt]),
    [
      ["xiaohongshu", "2026-12-08T01:00:00.000Z"],
      ["xiaohongshu", "2026-12-08T03:00:00.000Z"],
      ["xiaohongshu", "2026-12-08T05:00:00.000Z"],
    ],
  );
  assert.equal(drafts.length, 3);
  assert.equal(drafts[0]!.title, "甲");
  assert.equal(drafts[0]!.markdown, "正文甲");
  assert.deepEqual(Object.keys(result.mappings), ["ext-a"]);
  assert.equal(result.mappings["ext-a"]!.scheduleItemId, result.created[0]!.scheduleItemId);
});

test("duplicates against existing items and earlier rows are flagged and skipped", async () => {
  const existingItem = {
    id: "item-existing",
    draftId: "draft-existing",
    platform: "sspai" as const,
    status: "scheduled",
    plannedAt: "2027-01-04T02:00:00.000Z",
    title: "重复标题",
  };
  const plan = planBulkImport(
    [
      row(1, { date: "2027-01-04", time: "10:00", platform: "少数派", title: "重复标题" }),
      row(2, { date: "2027-01-05", time: "10:00", platform: "少数派", title: "表内重复" }),
      row(3, { date: "2027-01-05", time: "10:00", platform: "少数派", title: "表内重复" }),
      row(4, { date: "2027-01-05", time: "10:00", platform: "少数派", title: "不同标题" }),
    ],
    options({ existing: [existingItem] }),
  );
  assert.equal(plan.rows[0]!.status, "duplicate");
  assert.deepEqual(plan.rows[0]!.reasons, ["duplicate_existing"]);
  assert.equal(plan.rows[1]!.status, "ok");
  assert.equal(plan.rows[2]!.status, "duplicate");
  assert.deepEqual(plan.rows[2]!.reasons, ["duplicate_row"]);
  assert.deepEqual(plan.rows[3]!.reasons, ["slot_conflict"]);

  const { port, drafts } = makePort();
  const result = await applyBulkImport(plan, port);
  assert.equal(result.created.length, 1);
  assert.equal(result.skipped.length, 3);
  assert.equal(drafts.length, 1);
});

test("auto-queue assigns the next open slots, skipping occupied ones", () => {
  const config = {
    platform: "sspai" as const,
    timezone: SHANGHAI,
    slots: [
      { dayOfWeek: 1, hour: 10, minute: 0 },
      { dayOfWeek: 1, hour: 11, minute: 0 },
      { dayOfWeek: 1, hour: 13, minute: 0 },
    ],
  };
  const occupied = {
    id: "occupied",
    draftId: "draft-0",
    platform: "sspai" as const,
    status: "scheduled",
    plannedAt: "2026-12-07T02:00:00.000Z",
    title: "已占用",
  };
  const plan = planBulkImport(
    [
      row(1, { platform: "少数派", title: "队列一" }),
      row(2, { platform: "少数派", title: "队列二" }),
      row(3, { platform: "少数派", title: "队列三" }),
    ],
    options({ autoQueue: true, queueConfigs: [config], existing: [occupied] }),
  );
  assert.deepEqual(
    plan.rows.map((entry) => [entry.status, entry.slotSource, entry.plannedAt]),
    [
      ["ok", "queue", "2026-12-07T03:00:00.000Z"],
      ["ok", "queue", "2026-12-07T05:00:00.000Z"],
      ["ok", "queue", "2026-12-14T02:00:00.000Z"],
    ],
  );
});

test("auto-queue reports queue_full when no slot is open", () => {
  const config = {
    platform: "sspai" as const,
    timezone: SHANGHAI,
    slots: [{ dayOfWeek: 1, hour: 10, minute: 0 }],
  };
  const occupied = {
    id: "occupied",
    draftId: "draft-0",
    platform: "sspai" as const,
    status: "scheduled",
    plannedAt: "2026-12-07T02:00:00.000Z",
    title: "已占用",
  };
  const plan = planBulkImport(
    [row(1, { platform: "少数派", title: "排不进去" })],
    options({ autoQueue: true, queueConfigs: [config], existing: [occupied], horizonDays: 1 }),
  );
  assert.equal(plan.rows[0]!.status, "queue_full");
  assert.deepEqual(plan.rows[0]!.reasons, ["queue_full"]);
  assert.equal(plan.summary.queueFull, 1);
});

test("externalId with updateExisting updates the matched draft instead of duplicating", async () => {
  const existingItem = {
    id: "item-1",
    draftId: "draft-1",
    platform: "sspai" as const,
    status: "scheduled",
    plannedAt: "2026-12-08T02:00:00.000Z",
    title: "旧标题",
  };
  const mappings = {
    "ext-1": { externalId: "ext-1", draftId: "draft-1", scheduleItemId: "item-1", platform: "sspai" as const },
  };
  const plan = planBulkImport(
    [
      row(1, { date: "2026-12-09", time: "10:00", platform: "少数派", title: "新标题", body: "新正文", externalId: "ext-1" }),
      row(2, { date: "2026-12-09", time: "10:00", platform: "少数派", title: "新标题", body: "新正文", externalId: "ext-1" }),
    ],
    options({ updateExisting: true, existing: [existingItem], mappings }),
  );
  assert.equal(plan.rows[0]!.status, "update");
  assert.equal(plan.rows[0]!.matchDraftId, "draft-1");
  assert.equal(plan.rows[0]!.plannedAt, "2026-12-09T02:00:00.000Z");
  assert.equal(plan.rows[1]!.status, "duplicate");
  assert.deepEqual(plan.rows[1]!.reasons, ["duplicate_external_id"]);

  const { port, drafts, saves, reschedules } = makePort();
  const result = await applyBulkImport(plan, port);
  assert.equal(result.created.length, 0);
  assert.equal(result.updated.length, 1);
  assert.equal(drafts.length, 0);
  assert.deepEqual(saves, [{ draftId: "draft-1", title: "新标题", markdown: "新正文" }]);
  assert.deepEqual(reschedules, [{ id: "item-1", plannedAt: "2026-12-09T02:00:00.000Z" }]);
  assert.equal(result.mappings["ext-1"]!.scheduleItemId, "item-1");
});

test("BulkImportStore upserts mappings by externalId across saves", async () => {
  const driver = new MemoryStorageDriver();
  const store = new BulkImportStore({ storage: driver, now: () => NOW });
  const first = await store.saveMany([
    { externalId: "ext-a", draftId: "draft-1", scheduleItemId: "item-1", platform: "sspai" },
    { externalId: "ext-b", draftId: "draft-2", scheduleItemId: "item-2", platform: "xiaohongshu" },
  ]);
  assert.equal(first.length, 2);
  const second = await store.saveMany([
    { externalId: "ext-a", draftId: "draft-9", scheduleItemId: "item-9", platform: "x" },
  ]);
  assert.equal(second.length, 2);
  const updated = second.find((entry) => entry.externalId === "ext-a")!;
  assert.equal(updated.scheduleItemId, "item-9");
  const persisted = await driver.readJson<unknown[]>(BULK_IMPORT_STORAGE_KEY);
  assert.equal(Array.isArray(persisted), true);
  assert.equal(persisted!.length, 2);
  await assert.rejects(
    () => store.saveMany([{ externalId: "", draftId: "d", scheduleItemId: "s", platform: "sspai" }]),
    /externalId must be/,
  );
});

test("bulk-import IPC previews mixed rows and applies only importable rows without pushing", async () => {
  const harness = await makeStudioHarness();
  const scheduleStore = new ScheduleStore(harness.storage, { now: () => NOW });
  const scheduleQueue = new ScheduleQueueStore({
    storage: harness.storage,
    scheduleStore,
    now: () => NOW,
  });
  const handlers = createIpcHandlers({
    ...harness.deps,
    scheduleStore,
    scheduleQueue,
    now: () => NOW,
  });
  const text = [
    "| 日期 | 时间 | 平台 | 标题 | 正文 | 外部ID |",
    "| --- | --- | --- | --- | --- | --- |",
    "| 2026-12-08 | 09:00 | 小红书 | 甲标题 | 甲正文 | ext-a |",
    "| 2026-12-08 | 11:00 | 小红书 | 乙标题 | 乙正文 | ext-b |",
    "| 2026-12-08 | 13:00 | 微博 | 坏平台 | 正文 | ext-c |",
  ].join("\n");

  const preview = expectOk<{ plan: BulkImportPlan; columns: BulkImportColumnMap }>(
    await handlers["schedule:bulk-import-preview"]({ text, timezone: SHANGHAI }),
  );
  assert.equal(preview.plan.summary.ok, 2);
  assert.equal(preview.plan.summary.error, 1);
  assert.equal(preview.columns.title, "标题");
  assert.equal((await scheduleStore.list()).length, 0);

  const applied = expectOk<{
    result: { created: unknown[]; updated: unknown[]; skipped: unknown[] };
    plan: BulkImportPlan;
  }>(await handlers["schedule:bulk-import-apply"]({ text, timezone: SHANGHAI }));
  assert.equal(applied.result.created.length, 2);
  assert.equal(applied.result.skipped.length, 1);
  const items = await scheduleStore.list();
  assert.equal(items.length, 2);
  assert.equal(items.every((item) => item.status === "scheduled"), true);
  assert.equal(harness.pushes.length, 0);

  assert.equal(
    expectError(await handlers["schedule:bulk-import-preview"]({ text: "", timezone: SHANGHAI })).code,
    "INVALID_PAYLOAD",
  );
  assert.equal(
    expectError(
      await handlers["schedule:bulk-import-preview"]({
        text: "| 标题 |\n| --- |\n| 只有标题 |",
        timezone: SHANGHAI,
      }),
    ).code,
    "BULK_MISSING_COLUMN",
  );
  assert.equal(
    expectError(
      await handlers["schedule:bulk-import-preview"]({ text: "平台,标题\n", timezone: SHANGHAI }),
    ).code,
    "INVALID_CSV",
  );
});
