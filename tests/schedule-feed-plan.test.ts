import assert from "node:assert/strict";
import test from "node:test";
import { createIpcHandlers } from "../apps/desktop/src/main/index.ts";
import {
  FEED_COVERS_STORAGE_KEY,
  FeedPlanError,
  FeedPlanStore,
  ScheduleStore,
  applyFeedReorder,
  buildFeedPlan,
  firstAssetImageId,
  planFeedReorder,
  type ScheduleItem,
  type ScheduleStatus,
} from "../packages/core/src/schedule/index.ts";
import { MemoryStorageDriver } from "../packages/core/src/storage/storage-driver.ts";
import { expectError, expectOk } from "./helpers/ipc-base-harness.ts";
import { makeStudioHarness } from "./helpers/ipc-studio-harness.ts";

const NOW = new Date("2026-12-07T00:00:00.000Z");

function makeItem(overrides: Partial<ScheduleItem> & { id: string }): ScheduleItem {
  return {
    draftId: `draft-${overrides.id}`,
    platform: "xiaohongshu",
    plannedAt: "2026-12-08T09:00:00.000Z",
    status: "scheduled" as ScheduleStatus,
    guardrailPassed: false,
    createdAt: NOW.toISOString(),
    updatedAt: NOW.toISOString(),
    ...overrides,
  };
}

function expectFeedCode(code: string) {
  return (error: unknown) => {
    assert.ok(error instanceof FeedPlanError);
    assert.equal(error.code, code);
    return true;
  };
}

test("buildFeedPlan filters, sorts, skips unparseable times and maps layout profiles", () => {
  const items = [
    makeItem({ id: "late", plannedAt: "2026-12-08T10:00:00.000Z" }),
    makeItem({ id: "early", plannedAt: "2026-12-08T02:00:00.000Z" }),
    makeItem({ id: "ready", status: "ready_in_draftbox", plannedAt: "2026-12-08T03:00:00.000Z" }),
    makeItem({ id: "done", status: "completed", plannedAt: "2026-12-08T01:00:00.000Z" }),
    makeItem({ id: "unscheduled", status: "draft", plannedAt: null }),
    makeItem({ id: "bad-time", plannedAt: "not-a-date" }),
    makeItem({ id: "elsewhere", platform: "x" }),
    makeItem({ id: "missing-draft", draftId: "nope", plannedAt: "2026-12-08T04:00:00.000Z" }),
  ];
  const drafts = [
    { id: "draft-early", title: "Early post", markdown: "![cover](asset://from-draft.png)" },
    { id: "draft-ready", title: "Ready post", markdown: "no image here" },
    { id: "draft-late", title: "Late post", markdown: "![cover](asset://ignored.png)" },
  ];

  const plan = buildFeedPlan({
    platform: "xiaohongshu",
    items,
    drafts,
    overrides: { late: "override-cover" },
  });

  assert.deepEqual(plan.layout, {
    platform: "xiaohongshu",
    mode: "grid",
    columns: 3,
    aspectRatio: "3:4",
    aspectValue: 0.75,
  });
  assert.deepEqual(
    plan.tiles.map((tile) => tile.scheduleId),
    ["early", "ready", "missing-draft", "late"],
  );
  assert.deepEqual(plan.tiles[0]!.cover, {
    kind: "asset",
    assetId: "from-draft.png",
    source: "draft",
  });
  assert.deepEqual(plan.tiles[1]!.cover, { kind: "title-card", title: "Ready post" });
  assert.deepEqual(plan.tiles[2]!.cover, { kind: "title-card", title: "未命名草稿" });
  assert.deepEqual(plan.tiles[3]!.cover, {
    kind: "asset",
    assetId: "override-cover",
    source: "override",
  });

  const tie = buildFeedPlan({
    platform: "xiaohongshu",
    items: [
      makeItem({ id: "b", plannedAt: "2026-12-08T02:00:00.000Z" }),
      makeItem({ id: "a", plannedAt: "2026-12-08T02:00:00.000Z" }),
    ],
    drafts: [],
  });
  assert.deepEqual(
    tie.tiles.map((tile) => tile.scheduleId),
    ["a", "b"],
  );

  const layout = (platform: "x" | "douyin" | "wechat-mp") =>
    buildFeedPlan({
      platform,
      items: [makeItem({ id: "p", platform, plannedAt: "2026-12-08T02:00:00.000Z" })],
      drafts: [],
    }).layout;
  assert.deepEqual(layout("x"), {
    platform: "x",
    mode: "grid",
    columns: 3,
    aspectRatio: "1:1",
    aspectValue: 1,
  });
  assert.deepEqual(layout("douyin"), {
    platform: "douyin",
    mode: "grid",
    columns: 2,
    aspectRatio: "3:4",
    aspectValue: 0.75,
  });
  assert.deepEqual(layout("wechat-mp"), {
    platform: "wechat-mp",
    mode: "list",
    columns: 1,
    aspectRatio: "2.35:1",
    aspectValue: 2.35,
  });
});

test("firstAssetImageId ignores fenced code blocks and picks the first live asset image", () => {
  const markdown = [
    "```md",
    "![fenced](asset://inside-fence.png)",
    "```",
    "![real](asset://live.png)",
    "![second](asset://later.png)",
  ].join("\n");
  assert.equal(firstAssetImageId(markdown), "live.png");
  assert.equal(firstAssetImageId("~~~\n![x](asset://fenced.png)\n~~~"), null);
  assert.equal(firstAssetImageId(""), null);
  assert.equal(firstAssetImageId("![remote](https://example.com/a.png)"), null);
});

test("planFeedReorder swaps only scheduled instants and preserves the plannedAt multiset", () => {
  const items = [
    makeItem({ id: "a", plannedAt: "2026-12-08T01:00:00.000Z" }),
    makeItem({ id: "b", plannedAt: "2026-12-08T02:00:00.000Z" }),
    makeItem({ id: "c", plannedAt: "2026-12-08T03:00:00.000Z" }),
    makeItem({ id: "other", platform: "x", plannedAt: "2026-12-08T04:00:00.000Z" }),
    makeItem({ id: "done", status: "completed", plannedAt: "2026-12-08T05:00:00.000Z" }),
  ];
  const plan = planFeedReorder({
    platform: "xiaohongshu",
    items,
    orderedIds: ["c", "a", "b"],
  });
  assert.deepEqual(plan.updates, [
    { id: "c", plannedAt: "2026-12-08T01:00:00.000Z", previousPlannedAt: "2026-12-08T03:00:00.000Z" },
    { id: "a", plannedAt: "2026-12-08T02:00:00.000Z", previousPlannedAt: "2026-12-08T01:00:00.000Z" },
    { id: "b", plannedAt: "2026-12-08T03:00:00.000Z", previousPlannedAt: "2026-12-08T02:00:00.000Z" },
  ]);
  const after = new Map(items.map((item) => [item.id, item.plannedAt]));
  for (const update of plan.updates) after.set(update.id, update.plannedAt);
  assert.deepEqual(
    [...after.values()].sort(),
    items.map((item) => item.plannedAt).sort(),
  );
  assert.deepEqual(
    planFeedReorder({ platform: "xiaohongshu", items, orderedIds: ["a", "b", "c"] }).updates,
    [],
  );
});

test("planFeedReorder rejects unknown, duplicate, cross-platform and unpublished ids", () => {
  const items = [
    makeItem({ id: "a", plannedAt: "2026-12-08T01:00:00.000Z" }),
    makeItem({ id: "b", plannedAt: "2026-12-08T02:00:00.000Z" }),
    makeItem({ id: "other", platform: "x" }),
    makeItem({ id: "done", status: "completed" }),
    makeItem({ id: "no-time", plannedAt: null, status: "draft" }),
  ];
  const invalid: string[][] = [
    [],
    ["a", "a"],
    ["a", "ghost"],
    ["a", "other"],
    ["a", "done"],
    ["a", "no-time"],
  ];
  for (const orderedIds of invalid) {
    assert.throws(
      () => planFeedReorder({ platform: "xiaohongshu", items, orderedIds }),
      expectFeedCode("INVALID_FEED_ORDER"),
    );
  }
  assert.throws(
    () => planFeedReorder({ platform: "weibo" as never, items, orderedIds: ["a"] }),
    expectFeedCode("INVALID_FEED_PLATFORM"),
  );
});

test("applyFeedReorder touches only plannedAt, keeps status matched and never pushes drafts", async () => {
  const driver = new MemoryStorageDriver();
  const scheduleStore = new ScheduleStore(driver, {
    now: () => NOW,
    idFactory: (() => {
      let next = 0;
      return () => `item-${++next}`;
    })(),
  });
  const created: ScheduleItem[] = [];
  for (const hour of ["01", "02", "03"]) {
    created.push(
      await scheduleStore.create({
        draftId: `draft-${hour}`,
        platform: "xiaohongshu",
        plannedAt: `2026-12-08T${hour}:00:00.000Z`,
      }),
    );
  }
  const calls: Array<{ id: string; plannedAt: string }> = [];
  const spy = {
    applyPlannedAt: async (updates: ReadonlyArray<{ id: string; plannedAt: string }>) => {
      calls.push(...updates);
      return [];
    },
  };
  const plan = planFeedReorder({
    platform: "xiaohongshu",
    items: await scheduleStore.list(),
    orderedIds: [created[2]!.id, created[0]!.id, created[1]!.id],
  });
  await applyFeedReorder(plan, spy);
  assert.deepEqual(calls, [
    { id: created[2]!.id, plannedAt: "2026-12-08T01:00:00.000Z" },
    { id: created[0]!.id, plannedAt: "2026-12-08T02:00:00.000Z" },
    { id: created[1]!.id, plannedAt: "2026-12-08T03:00:00.000Z" },
  ]);

  const before = await scheduleStore.list();
  await applyFeedReorder(plan, scheduleStore);
  const after = await scheduleStore.list();
  for (const item of after) {
    const previous = before.find((candidate) => candidate.id === item.id)!;
    assert.equal(item.status, "scheduled");
    assert.equal(item.draftId, previous.draftId);
    assert.equal(item.guardrailPassed, previous.guardrailPassed);
  }
  assert.deepEqual(
    after.map((item) => item.plannedAt).sort(),
    before.map((item) => item.plannedAt).sort(),
  );

  await scheduleStore.complete(created[0]!.id);
  await assert.rejects(
    () => scheduleStore.applyPlannedAt([{ id: created[0]!.id, plannedAt: "2026-12-08T09:00:00.000Z" }]),
    (error: unknown) => (error as { code?: string }).code === "invalid_transition",
  );
});

test("FeedPlanStore persists cover overrides, enforces asset existence and falls back", async () => {
  const driver = new MemoryStorageDriver();
  let writes = 0;
  const storage = {
    readJson: <T,>(key: string) => driver.readJson<T>(key),
    writeJson: (key: string, value: unknown) => {
      writes += 1;
      return driver.writeJson(key, value);
    },
  };
  const store = new FeedPlanStore({
    storage,
    assetExists: async (assetId) => assetId === "asset-ok",
  });
  assert.deepEqual(await store.listOverrides(), {});
  assert.deepEqual(await store.setCover({ scheduleId: "s1", assetId: "asset-ok" }), {
    s1: "asset-ok",
  });
  assert.deepEqual(await driver.readJson(FEED_COVERS_STORAGE_KEY), { s1: "asset-ok" });
  assert.equal(writes, 1);

  const reloaded = new FeedPlanStore({ storage, assetExists: async () => true });
  assert.deepEqual(await reloaded.listOverrides(), { s1: "asset-ok" });

  const rawBefore = await driver.readText(FEED_COVERS_STORAGE_KEY);
  await assert.rejects(
    () => store.setCover({ scheduleId: "s1", assetId: "asset-missing" }),
    expectFeedCode("MEDIA_ASSET_MISSING"),
  );
  assert.equal(await driver.readText(FEED_COVERS_STORAGE_KEY), rawBefore);
  assert.equal(writes, 1);

  await driver.writeText(FEED_COVERS_STORAGE_KEY, "{ not json");
  await assert.rejects(() => store.listOverrides(), expectFeedCode("INVALID_PAYLOAD"));
  await driver.writeJson(FEED_COVERS_STORAGE_KEY, { s1: "asset-ok" });

  await reloaded.removeCover("s1");
  assert.deepEqual(await reloaded.listOverrides(), {});
  const emptyBefore = await driver.readText(FEED_COVERS_STORAGE_KEY);
  const emptyWrites = writes;
  await reloaded.removeCover("s1");
  assert.equal(await driver.readText(FEED_COVERS_STORAGE_KEY), emptyBefore);
  assert.equal(writes, emptyWrites);

  const plan = buildFeedPlan({
    platform: "xiaohongshu",
    items: [
      makeItem({
        id: "s2",
        draftId: "d2",
        plannedAt: "2026-12-08T01:00:00.000Z",
      }),
    ],
    drafts: [{ id: "d2", title: "Hello", markdown: "![c](asset://draft-cover.png)" }],
    overrides: { s2: "asset-ok" },
  });
  assert.deepEqual(plan.tiles[0]!.cover, {
    kind: "asset",
    assetId: "asset-ok",
    source: "override",
  });
});

test("feed IPC handlers return plans, persist covers and reorder without pushing", async () => {
  const harness = await makeStudioHarness();
  const scheduleStore = new ScheduleStore(harness.storage, {
    now: () => NOW,
    idFactory: (() => {
      let next = 0;
      return () => `feed-${++next}`;
    })(),
  });
  const feedPlanStore = new FeedPlanStore({
    storage: harness.storage,
    assetExists: async (assetId) => assetId === "asset-ok",
  });
  const handlers = createIpcHandlers({ ...harness.deps, scheduleStore, feedPlanStore });

  const first = await scheduleStore.create({
    draftId: harness.draftId,
    platform: "xiaohongshu",
    plannedAt: "2026-12-08T01:00:00.000Z",
  });
  const second = await scheduleStore.create({
    draftId: harness.draftId,
    platform: "xiaohongshu",
    plannedAt: "2026-12-08T02:00:00.000Z",
  });
  const third = await scheduleStore.create({
    draftId: harness.draftId,
    platform: "xiaohongshu",
    plannedAt: "2026-12-08T03:00:00.000Z",
  });

  assert.equal(
    expectError(await handlers["schedule:feed-plan"]({})).code,
    "INVALID_PAYLOAD",
  );
  const planned = expectOk<{ plan: { layout: { columns: number }; tiles: Array<{ scheduleId: string }> } }>(
    await handlers["schedule:feed-plan"]({ platform: "xiaohongshu" }),
  );
  assert.equal(planned.plan.layout.columns, 3);
  assert.deepEqual(
    planned.plan.tiles.map((tile) => tile.scheduleId),
    [first.id, second.id, third.id],
  );

  assert.equal(
    expectError(
      await handlers["schedule:feed-cover"]({ scheduleId: first.id, assetId: "asset-missing" }),
    ).code,
    "MEDIA_ASSET_MISSING",
  );
  const covered = expectOk<{ overrides: Record<string, string> }>(
    await handlers["schedule:feed-cover"]({ scheduleId: first.id, assetId: "asset-ok" }),
  );
  assert.deepEqual(covered.overrides, { [first.id]: "asset-ok" });
  const withCover = expectOk<{
    plan: { tiles: Array<{ scheduleId: string; cover: unknown }> };
  }>(await handlers["schedule:feed-plan"]({ platform: "xiaohongshu" }));
  assert.deepEqual(withCover.plan.tiles[0]!.cover, {
    kind: "asset",
    assetId: "asset-ok",
    source: "override",
  });

  const reordered = expectOk<{ updates: unknown[]; plan: { tiles: Array<{ scheduleId: string }> } }>(
    await handlers["schedule:feed-reorder"]({
      platform: "xiaohongshu",
      orderedIds: [third.id, first.id, second.id],
    }),
  );
  assert.equal(reordered.updates.length, 3);
  assert.deepEqual(
    reordered.plan.tiles.map((tile) => tile.scheduleId),
    [third.id, first.id, second.id],
  );
  const items = await scheduleStore.list();
  assert.equal(items.every((item) => item.status === "scheduled"), true);
  assert.deepEqual(
    items.map((item) => item.plannedAt).sort(),
    [first.plannedAt, second.plannedAt, third.plannedAt].sort(),
  );
  assert.equal(harness.pushes.length, 0);

  assert.equal(
    expectError(
      await handlers["schedule:feed-reorder"]({ platform: "xiaohongshu", orderedIds: [first.id, first.id] }),
    ).code,
    "SCHEDULE_INVALID",
  );
  assert.deepEqual(
    expectOk<{ overrides: Record<string, string> }>(
      await handlers["schedule:feed-cover"]({ scheduleId: first.id, assetId: null }),
    ).overrides,
    {},
  );
});
