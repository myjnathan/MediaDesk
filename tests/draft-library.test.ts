import assert from "node:assert/strict";
import test from "node:test";
import type { DraftTargetPlatform } from "../packages/core/src/studio/draft-first.ts";
import type { ScheduleItem } from "../packages/core/src/schedule/types.ts";
import { MemoryStorageDriver } from "../packages/core/src/storage/storage-driver.ts";
import {
  BUILT_IN_DRAFT_VIEWS,
  DraftViewStore,
  LIBRARY_VIEWS_STORAGE_KEY,
  LibraryError,
  MAX_LIBRARY_VIEWS,
  applyDraftView,
  buildDraftRows,
  queueDraftSelection,
  type BuildDraftRowsInput,
  type DraftRow,
  type DraftViewDefinition,
  type LibraryDraft,
  type QueueSelectionPort,
} from "../packages/core/src/library/index.ts";

const NOW = new Date("2026-12-08T12:00:00.000Z");

function item(overrides: Partial<ScheduleItem> & { id: string; draftId: string }): ScheduleItem {
  return {
    platform: "xiaohongshu",
    plannedAt: "2026-12-10T01:00:00.000Z",
    status: "scheduled",
    guardrailPassed: true,
    createdAt: "2026-12-01T00:00:00.000Z",
    updatedAt: "2026-12-01T00:00:00.000Z",
    ...overrides,
  };
}

const DRAFTS: LibraryDraft[] = [
  {
    id: "d1",
    title: "Zhihu Pipeline",
    markdown: "# 标题\n\n中文正文",
    createdAt: "2026-12-01T00:00:00.000Z",
    updatedAt: "2026-12-01T00:00:00.000Z",
  },
  {
    id: "d2",
    title: "Second",
    markdown: "hello world 汉字",
    createdAt: "2026-12-02T00:00:00.000Z",
    updatedAt: "2026-12-02T00:00:00.000Z",
    pushedAt: "2026-12-05T00:00:00.000Z",
    sourceStatus: "pushed",
  },
  {
    id: "d3",
    title: "Third",
    markdown: "第三篇正文",
    createdAt: "2026-12-03T00:00:00.000Z",
    updatedAt: "2026-12-03T00:00:00.000Z",
  },
  {
    id: "d4",
    title: "Fourth",
    markdown: "一句很长很长的中文句子内容",
    createdAt: "2026-12-04T00:00:00.000Z",
    updatedAt: "2026-12-04T00:00:00.000Z",
  },
];

const ITEMS: ScheduleItem[] = [
  item({ id: "it-early", draftId: "d3", platform: "douyin", plannedAt: "2026-12-10T01:00:00.000Z" }),
  item({ id: "it-late", draftId: "d3", platform: "xiaohongshu", plannedAt: "2026-12-12T01:00:00.000Z" }),
  item({ id: "it-done", draftId: "d2", status: "completed", plannedAt: "2026-12-03T01:00:00.000Z" }),
];

function buildInput(): BuildDraftRowsInput {
  return {
    drafts: DRAFTS,
    scheduleItems: ITEMS,
    categories: {
      assignments: { d1: { xiaohongshu: "howto" }, d4: { "wechat-mp": "product" } },
      labels: { howto: "干货", product: "产品" },
    },
    deadlines: { d1: { deadline: "2026-12-30" }, d3: { deadline: "2026-12-09" } },
  };
}

function rowOf(rows: DraftRow[], draftId: string): DraftRow {
  const row = rows.find((candidate) => candidate.draftId === draftId);
  assert.ok(row, `missing row ${draftId}`);
  return row;
}

function view(overrides: Partial<DraftViewDefinition> = {}): DraftViewDefinition {
  return { id: "test", name: "测试", filter: {}, sort: [], groupBy: null, ...overrides };
}

test("buildDraftRows derives status, platform, category, deadline and CJK word count", () => {
  const input = buildInput();
  const before = JSON.stringify(input);
  const rows = buildDraftRows(input);
  assert.equal(JSON.stringify(input), before, "buildDraftRows must not mutate its inputs");
  assert.deepEqual(
    rows.map((row) => row.draftId),
    ["d1", "d2", "d3", "d4"],
    "baseline order is stable by draftId",
  );

  const d1 = rowOf(rows, "d1");
  assert.equal(d1.status, "unscheduled");
  assert.equal(d1.platform, "xiaohongshu");
  assert.equal(d1.categoryId, "howto");
  assert.equal(d1.categoryLabel, "干货");
  assert.equal(d1.wordCount, 6);
  assert.equal(d1.deadline, "2026-12-30");
  assert.equal(d1.scheduledAt, null);

  const d2 = rowOf(rows, "d2");
  assert.equal(d2.status, "pushed");
  assert.equal(d2.pushedAt, "2026-12-05T00:00:00.000Z");
  assert.equal(d2.platform, "xiaohongshu", "platform still derives from the completed item");
  assert.equal(d2.categoryLabel, "未分类");

  const d3 = rowOf(rows, "d3");
  assert.equal(d3.status, "scheduled");
  assert.equal(d3.scheduledAt, "2026-12-10T01:00:00.000Z");
  assert.equal(d3.platform, "xiaohongshu", "platform follows the latest planned item");
  assert.equal(d3.deadline, "2026-12-09");

  const d4 = rowOf(rows, "d4");
  assert.equal(d4.status, "unscheduled");
  assert.equal(d4.platform, "wechat-mp");
  assert.equal(d4.categoryId, "product");
  assert.equal(d4.categoryLabel, "产品");
});

test("buildDraftRows prefers an explicit draft platform over items and assignments", () => {
  const rows = buildDraftRows({
    drafts: [{ ...DRAFTS[0]!, platform: "douyin" }],
    scheduleItems: [item({ id: "x", draftId: "d1", platform: "x" })],
    categories: { assignments: { d1: { "wechat-mp": "howto" } }, labels: {} },
  });
  assert.equal(rows[0]!.platform, "douyin");
});

test("applyDraftView filters by status, deadline window and case-insensitive text", () => {
  const rows = buildDraftRows(buildInput());

  const unscheduled = applyDraftView(rows, view({ filter: { status: "unscheduled" } }), NOW);
  assert.deepEqual(
    unscheduled.rows.map((row) => row.draftId),
    ["d4", "d1"],
    "default sort keeps updatedAt descending",
  );
  assert.equal(unscheduled.total, 2);
  assert.equal(unscheduled.groups.length, 1);
  assert.equal(unscheduled.groups[0]!.key, "all");

  const due = applyDraftView(rows, view({ filter: { deadlineWithinDays: 7 } }), NOW);
  assert.deepEqual(due.rows.map((row) => row.draftId), ["d3"], "22 days out is not due this week");

  const text = applyDraftView(rows, view({ filter: { text: "ZHIHU" } }), NOW);
  assert.deepEqual(text.rows.map((row) => row.draftId), ["d1"]);

  const none = applyDraftView(
    rows,
    view({ filter: { categoryId: "missing", platform: "wechat-mp", status: "pushed" } }),
    NOW,
  );
  assert.equal(none.total, 0);
  assert.equal(none.rows.length, 0);
});

test("applyDraftView sorts by multiple keys and breaks ties on draftId", () => {
  const rows = buildDraftRows(buildInput());
  const ranked = applyDraftView(
    rows,
    view({
      sort: [
        { field: "status", direction: "asc" },
        { field: "wordCount", direction: "desc" },
      ],
    }),
    NOW,
  );
  assert.deepEqual(
    ranked.rows.map((row) => row.draftId),
    ["d4", "d1", "d3", "d2"],
    "unscheduled first, longest first, then scheduled and pushed",
  );

  const tied = applyDraftView(rows, view({ sort: [{ field: "status", direction: "asc" }] }), NOW);
  assert.deepEqual(tied.rows.map((row) => row.draftId), ["d1", "d4", "d3", "d2"]);
});

test("applyDraftView returns every group bucket, even empty ones, and never throws", () => {
  const rows = buildDraftRows(buildInput());
  const byStatus = applyDraftView(rows, view({ groupBy: "status" }), NOW);
  assert.deepEqual(
    byStatus.groups.map((group) => [group.key, group.rows.length]),
    [
      ["unscheduled", 2],
      ["scheduled", 1],
      ["pushed", 1],
    ],
  );

  const pushedOnly = applyDraftView(rows, view({ filter: { status: "pushed" }, groupBy: "status" }), NOW);
  assert.deepEqual(
    pushedOnly.groups.map((group) => [group.key, group.rows.length]),
    [
      ["unscheduled", 0],
      ["scheduled", 0],
      ["pushed", 1],
    ],
  );

  const byCategory = applyDraftView(rows, view({ groupBy: "category" }), NOW);
  assert.deepEqual(
    byCategory.groups.map((group) => [group.key, group.label]),
    [
      ["howto", "干货"],
      ["product", "产品"],
      ["none", "未分类"],
    ],
  );

  const nothing = applyDraftView(rows, view({ filter: { text: "不存在" }, groupBy: "category" }), NOW);
  assert.equal(nothing.total, 0);
  assert.equal(nothing.groups.length, 3, "empty buckets still render");
});

test("built-in views are frozen constants with the documented ids", () => {
  assert.deepEqual(
    BUILT_IN_DRAFT_VIEWS.map((entry) => entry.id),
    ["builtin:all", "builtin:unscheduled", "builtin:due-this-week", "builtin:pushed"],
  );
  assert.equal(Object.isFrozen(BUILT_IN_DRAFT_VIEWS), true);
});

test("queueDraftSelection queues eligible drafts and reports skip reasons", async () => {
  const rows = buildDraftRows(buildInput());
  const calls: { draftId: string; platform: DraftTargetPlatform }[] = [];
  const port: QueueSelectionPort = {
    async queueNextSlot(input) {
      calls.push(input);
      return {
        item: { id: `item-${input.draftId}`, plannedAt: "2026-12-10T01:00:00.000Z" },
        slot: { plannedAt: "2026-12-10T01:00:00.000Z" },
      };
    },
  };
  const result = await queueDraftSelection({
    draftIds: ["d4", "ghost", "d2", "d3", "d1", "d4"],
    rows,
    port,
  });
  assert.equal(result.scheduled, 2);
  assert.equal(result.skipped, 3);
  assert.deepEqual(calls, [
    { draftId: "d4", platform: "wechat-mp" },
    { draftId: "d1", platform: "xiaohongshu" },
  ]);
  const byId = new Map(result.entries.map((entry) => [entry.draftId, entry]));
  assert.equal(byId.get("ghost")!.skipReason, "unknown_draft");
  assert.equal(byId.get("d2")!.skipReason, "already_pushed");
  assert.equal(byId.get("d3")!.skipReason, "already_scheduled");
  assert.equal(byId.get("d4")!.queued, true);
  assert.equal(byId.get("d4")!.plannedAt, "2026-12-10T01:00:00.000Z");
  assert.equal(byId.has("d4"), true, "duplicates collapse to one entry");
  assert.equal(result.entries.filter((entry) => entry.draftId === "d4").length, 1);

  const noPlatform = await queueDraftSelection({ draftIds: ["d2"], rows: [], port });
  assert.equal(noPlatform.scheduled, 0);
  assert.equal(noPlatform.entries[0]!.skipReason, "unknown_draft");
});

test("queueDraftSelection maps port errors to config_missing, queue_full and invalid_selection", async () => {
  const rows = buildDraftRows(buildInput());
  const coded = (code: string) =>
    Object.assign(new Error(code), { code }) as Error & { code: string };
  const failing: QueueSelectionPort = {
    async queueNextSlot(input) {
      throw coded(input.platform === "xiaohongshu" ? "config_missing" : "queue_full");
    },
  };
  const result = await queueDraftSelection({ draftIds: ["d1", "d4"], rows, port: failing });
  assert.deepEqual(
    result.entries.map((entry) => entry.skipReason),
    ["config_missing", "queue_full"],
  );

  const broken: QueueSelectionPort = {
    async queueNextSlot() {
      throw new Error("boom");
    },
  };
  const fallback = await queueDraftSelection({ draftIds: ["d1"], rows, port: broken });
  assert.equal(fallback.entries[0]!.skipReason, "invalid_selection");
});

test("DraftViewStore round-trips saved views through StorageDriver", async () => {
  const storage = new MemoryStorageDriver();
  let sequence = 0;
  const store = new DraftViewStore({ storage, idFactory: () => `view-${++sequence}` });
  const filter = { platform: "douyin" as DraftTargetPlatform, deadlineWithinDays: 3 };
  const saved = await store.save({
    name: "抖音本周",
    filter,
    sort: [{ field: "wordCount", direction: "asc" }],
    groupBy: "status",
  });
  assert.equal(saved.id, "view-1");
  assert.deepEqual(filter, { platform: "douyin", deadlineWithinDays: 3 }, "input filter is untouched");
  assert.equal((await store.list()).length, 1);

  const reopened = new DraftViewStore({ storage, idFactory: () => "view-2" });
  const listed = await reopened.list();
  assert.deepEqual(listed, [saved]);
  assert.deepEqual(await reopened.get("view-1"), saved);

  const updated = await reopened.save({ id: "view-1", name: "抖音今天", filter, sort: [], groupBy: null });
  assert.equal(updated.name, "抖音今天");
  assert.equal((await reopened.list()).length, 1, "saving an existing id replaces it");

  const removed = await reopened.delete("view-1");
  assert.deepEqual(removed.views, []);
  await assert.rejects(reopened.delete("view-1"), (error: unknown) => {
    assert.ok(error instanceof LibraryError);
    assert.equal(error.code, "VIEW_NOT_FOUND");
    return true;
  });
});

test("DraftViewStore rejects malformed rules, duplicate names and the over-cap save", async () => {
  const storage = new MemoryStorageDriver();
  const store = new DraftViewStore({ storage, idFactory: () => `v-${Math.random()}` });
  const rejects = async (payload: unknown, detail: RegExp) => {
    await assert.rejects(store.save(payload), (error: unknown) => {
      assert.ok(error instanceof LibraryError);
      assert.equal(error.code, "INVALID_VIEW");
      assert.match(error.detail, detail);
      return true;
    });
  };
  await rejects({ name: "" }, /name/);
  await rejects({ name: "x", sort: [{ field: "nope", direction: "asc" }] }, /unknown sort field/);
  await rejects({ name: "x", sort: [{ field: "title", direction: "up" }] }, /direction/);
  await rejects({ name: "x", filter: { platform: "myspace" } }, /platform/);
  await rejects({ name: "x", filter: { status: "done" } }, /status/);
  await rejects({ name: "x", filter: { deadlineWithinDays: 0 } }, /deadlineWithinDays/);
  await rejects({ name: "x", groupBy: "color" }, /group field/);

  await store.save({ name: "重复" });
  await rejects({ name: "重复" }, /already exists/);

  for (let index = 0; index < MAX_LIBRARY_VIEWS - 1; index += 1) {
    await store.save({ name: `批量 ${index}` });
  }
  assert.equal((await store.list()).length, MAX_LIBRARY_VIEWS);
  await rejects({ name: "超限" }, /at most/);
});

test("DraftViewStore reports a corrupt store instead of silently dropping views", async () => {
  const storage = new MemoryStorageDriver();
  const store = new DraftViewStore({ storage });
  await storage.writeJson(LIBRARY_VIEWS_STORAGE_KEY, { views: [] });
  await assert.rejects(store.list(), (error: unknown) => {
    assert.ok(error instanceof LibraryError);
    assert.equal(error.code, "CORRUPT_STORE");
    return true;
  });
});
