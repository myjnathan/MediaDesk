import assert from "node:assert/strict";
import test from "node:test";
import { createIpcHandlers } from "../apps/desktop/src/main/index.ts";
import type { WorkspaceDraft } from "../apps/desktop/src/shared/ipc-contract.ts";
import {
  IDEAS_STORAGE_KEY,
  IdeaError,
  IdeaStore,
  type Idea,
} from "../packages/core/src/ideas/index.ts";
import {
  ScheduleQueueStore,
  ScheduleStore,
  listOpenSlots,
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

function makeStore() {
  const driver = new MemoryStorageDriver();
  const draftCalls: { title: string; markdown: string }[] = [];
  const queueCalls: { draftId: string; platform: string }[] = [];
  const scheduleStore = new ScheduleStore(driver, { now: () => NOW });
  const queueStore = new ScheduleQueueStore({ storage: driver, scheduleStore, now: () => NOW });
  const store = new IdeaStore({
    storage: driver,
    now: () => NOW,
    createDraft: async (input) => {
      draftCalls.push(input);
      return { id: `draft-${draftCalls.length}` };
    },
    queueNextSlot: async (input) => {
      queueCalls.push(input);
      return queueStore.queueNextSlot(input);
    },
  });
  return { driver, draftCalls, queueCalls, scheduleStore, queueStore, store };
}

function isIdeaError(code: string) {
  return (error: unknown) => {
    assert.ok(error instanceof IdeaError);
    assert.equal(error.code, code);
    return true;
  };
}

test("createIdea trims and case-insensitively dedupes tags and rejects an empty title", async () => {
  const { store, driver, draftCalls, queueCalls } = makeStore();
  const { idea, duplicateTitle } = await store.create({
    title: "  灵感标题  ",
    note: "  补充备注  ",
    tags: [" 写作 ", "写作", "Writing", "writing", "  ", "产品"],
  });
  assert.equal(idea.title, "灵感标题");
  assert.equal(idea.note, "补充备注");
  assert.deepEqual(idea.tags, ["写作", "Writing", "产品"]);
  assert.equal(idea.status, "inbox");
  assert.equal(idea.draftId, null);
  assert.equal(idea.scheduleItemId, null);
  assert.equal(duplicateTitle, false);

  const before = await driver.readText(IDEAS_STORAGE_KEY);
  await assert.rejects(() => store.create({ title: "   ", tags: [] }), isIdeaError("INVALID_PAYLOAD"));
  await assert.rejects(() => store.create({ title: "x", tags: [1] as never }), isIdeaError("INVALID_PAYLOAD"));
  assert.equal(await driver.readText(IDEAS_STORAGE_KEY), before);
  assert.equal((await store.list()).length, 1);

  const again = await store.create({ title: "灵感标题" });
  assert.equal(again.duplicateTitle, true);
  assert.equal(draftCalls.length, 0, "capturing an idea must not create drafts");
  assert.equal(queueCalls.length, 0, "capturing an idea must not touch the queue");
});

test("listIdeas filters by tag and status and searches title/note deterministically", async () => {
  const { store } = makeStore();
  await store.create({ title: "CJK 选题", note: "关于写作的笔记", tags: ["写作", "随笔"] });
  await store.create({ title: "Product idea", note: "launch checklist", tags: ["product"] });
  const converted = await store.create({ title: "Draft bound", note: "will convert", tags: ["写作"] });
  await store.convertToDraft(converted.idea.id);

  assert.deepEqual(
    (await store.list({ tag: "写作" })).map((idea) => idea.title),
    ["CJK 选题", "Draft bound"],
  );
  assert.deepEqual(
    (await store.list({ tag: "PRODUCT" })).map((idea) => idea.title),
    ["Product idea"],
  );
  assert.deepEqual(
    (await store.list({ status: "draft" })).map((idea) => idea.id),
    [converted.idea.id],
  );
  assert.deepEqual(
    (await store.list({ search: "写作" })).map((idea) => idea.title),
    ["CJK 选题"],
  );
  assert.deepEqual(
    (await store.list({ search: "LAUNCH" })).map((idea) => idea.title),
    ["Product idea"],
  );
  const first = await store.list({ tag: "写作" });
  assert.deepEqual(first, await store.list({ tag: "写作" }));
  assert.deepEqual(
    (await store.list()).map((idea) => idea.id),
    ["idea-0001", "idea-0002", "idea-0003"],
  );
});

test("convertToDraft creates exactly one linked draft and never schedules or pushes", async () => {
  const { store, driver, draftCalls, scheduleStore } = makeStore();
  const { idea } = await store.create({ title: "选题", note: "大纲内容", tags: ["写作"] });

  const result = await store.convertToDraft(idea.id);
  assert.equal(result.draftId, "draft-1");
  assert.equal(result.idea.status, "draft");
  assert.equal(result.idea.draftId, "draft-1");
  assert.equal(result.idea.scheduleItemId, null);
  assert.deepEqual(draftCalls, [{ title: "选题", markdown: "大纲内容" }]);

  await assert.rejects(() => store.convertToDraft(idea.id), isIdeaError("INVALID_PAYLOAD"));
  assert.equal(draftCalls.length, 1, "a converted idea must not create a second draft");
  assert.equal((await scheduleStore.list()).length, 0, "conversion must not schedule");

  const stored = await driver.readJson<Idea[]>(IDEAS_STORAGE_KEY);
  assert.equal(stored?.[0]?.status, "draft");
  assert.equal(stored?.[0]?.draftId, "draft-1");
});

test("scheduleIdea writes a scheduled item at the next open EXP-001 slot then marks the idea scheduled", async () => {
  const { store, queueStore, scheduleStore } = makeStore();
  await queueStore.saveConfig({ platform: "wechat-mp", timezone: "Asia/Shanghai", slots: SLOTS });
  const { idea } = await store.create({ title: "排期选题", note: "正文" });
  const { idea: converted } = await store.convertToDraft(idea.id);

  const result = await store.scheduleIdea(converted.id, "wechat-mp");
  const expected = listOpenSlots({
    timezone: "Asia/Shanghai",
    slots: SLOTS,
    now: NOW,
    count: 1,
  })[0]!;
  assert.equal(result.item.status, "scheduled");
  assert.equal(result.item.plannedAt, expected.plannedAt);
  assert.equal(result.item.draftId, converted.draftId);
  assert.equal(result.idea.status, "scheduled");
  assert.equal(result.idea.scheduleItemId, result.item.id);
  assert.deepEqual((await scheduleStore.list()).map((item) => item.id), [result.item.id]);

  await assert.rejects(
    () => store.scheduleIdea(converted.id, "wechat-mp"),
    isIdeaError("INVALID_PAYLOAD"),
  );

  const other = await store.create({ title: "错平台", note: "x" });
  const otherConverted = await store.convertToDraft(other.idea.id);
  await assert.rejects(
    () => store.scheduleIdea(otherConverted.idea.id, "douyin"),
    (error: unknown) => (error as { code?: string }).code === "config_missing",
  );
});

test("ideas IPC handlers create, list, convert, schedule, update and delete without pushing", async () => {
  const harness = await makeStudioHarness();
  const scheduleStore = new ScheduleStore(harness.storage, { now: () => NOW });
  const queueStore = new ScheduleQueueStore({
    storage: harness.storage,
    scheduleStore,
    now: () => NOW,
  });
  const ideasStore = new IdeaStore({
    storage: harness.storage,
    now: () => NOW,
    createDraft: async (input) => ({ id: (await harness.runtime.createDraft(input)).id }),
    queueNextSlot: (input) => queueStore.queueNextSlot(input),
  });
  const handlers = createIpcHandlers({
    ...harness.deps,
    scheduleStore,
    scheduleQueue: queueStore,
    ideasStore,
  });
  const draftsBefore = (await harness.runtime.listDrafts()).length;

  assert.equal(expectError(await handlers["ideas:create"]({ title: "   " })).code, "INVALID_PAYLOAD");
  assert.equal(expectError(await handlers["ideas:create"]({ title: 7 })).code, "INVALID_PAYLOAD");
  assert.equal(expectError(await handlers["ideas:create"]({})).code, "INVALID_PAYLOAD");

  const created = expectOk<{ idea: Idea; duplicateTitle: boolean }>(
    await handlers["ideas:create"]({ title: "今日灵感", note: "素材", tags: [" 写作 ", "写作"] }),
  );
  assert.equal(created.idea.title, "今日灵感");
  assert.deepEqual(created.idea.tags, ["写作"]);
  assert.equal(created.duplicateTitle, false);

  const duplicate = expectOk<{ duplicateTitle: boolean }>(
    await handlers["ideas:create"]({ title: "今日灵感" }),
  );
  assert.equal(duplicate.duplicateTitle, true);

  const listed = expectOk<{ ideas: Idea[] }>(await handlers["ideas:list"]({ tag: "写作" }));
  assert.deepEqual(
    listed.ideas.map((idea) => idea.id),
    [created.idea.id],
  );
  assert.deepEqual(
    expectOk<{ ideas: Idea[] }>(await handlers["ideas:list"]({ status: "scheduled" })).ideas,
    [],
  );
  assert.equal(expectError(await handlers["ideas:list"]({ status: "done" })).code, "INVALID_PAYLOAD");
  assert.equal(expectError(await handlers["ideas:list"]({ tag: 5 })).code, "INVALID_PAYLOAD");

  const converted = expectOk<{ idea: Idea; draft: WorkspaceDraft }>(
    await handlers["ideas:convert-to-draft"]({ id: created.idea.id }),
  );
  assert.equal(converted.idea.status, "draft");
  assert.equal(converted.idea.draftId, converted.draft.id);
  assert.equal(converted.draft.title, "今日灵感");
  assert.equal(converted.draft.markdown, "素材");
  assert.equal((await harness.runtime.listDrafts()).length, draftsBefore + 1);
  assert.equal(harness.pushes.length, 0, "converting an idea must not push a draft");

  await queueStore.saveConfig({ platform: "wechat-mp", timezone: "Asia/Shanghai", slots: SLOTS });
  const scheduled = expectOk<{ idea: Idea; item: ScheduleItem }>(
    await handlers["ideas:schedule"]({ id: converted.idea.id, platform: "wechat-mp" }),
  );
  const expected = listOpenSlots({
    timezone: "Asia/Shanghai",
    slots: SLOTS,
    now: NOW,
    count: 1,
  })[0]!;
  assert.equal(scheduled.item.status, "scheduled");
  assert.equal(scheduled.item.draftId, converted.draft.id);
  assert.equal(scheduled.item.plannedAt, expected.plannedAt);
  assert.equal(scheduled.idea.status, "scheduled");
  assert.equal(harness.pushes.length, 0, "scheduling an idea must not push a draft");

  assert.equal(
    expectError(await handlers["ideas:schedule"]({ id: converted.idea.id, platform: "wechat-mp" })).code,
    "INVALID_PAYLOAD",
  );
  assert.equal(
    expectError(await handlers["ideas:schedule"]({ id: "idea-9999", platform: "wechat-mp" })).code,
    "IDEA_NOT_FOUND",
  );
  assert.equal(
    expectError(await handlers["ideas:schedule"]({ id: created.idea.id, platform: "myspace" })).code,
    "INVALID_PAYLOAD",
  );

  const second = expectOk<{ idea: Idea }>(await handlers["ideas:create"]({ title: "第二灵感" }));
  const secondConverted = expectOk<{ idea: Idea }>(
    await handlers["ideas:convert-to-draft"]({ id: second.idea.id }),
  );
  assert.equal(
    expectError(await handlers["ideas:schedule"]({ id: secondConverted.idea.id, platform: "douyin" })).code,
    "SCHEDULE_INVALID",
  );

  const updated = expectOk<{ idea: Idea }>(
    await handlers["ideas:update"]({ id: second.idea.id, title: "改标题", tags: ["新"] }),
  );
  assert.equal(updated.idea.title, "改标题");
  assert.deepEqual(updated.idea.tags, ["新"]);
  assert.equal(
    expectError(await handlers["ideas:update"]({ id: "idea-9999", title: "x" })).code,
    "IDEA_NOT_FOUND",
  );
  assert.equal(expectError(await handlers["ideas:update"]({})).code, "INVALID_PAYLOAD");

  const deleted = expectOk<{ removed: boolean; ideas: Idea[] }>(
    await handlers["ideas:delete"]({ id: created.idea.id }),
  );
  assert.equal(deleted.removed, true);
  assert.equal(
    deleted.ideas.some((idea) => idea.id === created.idea.id),
    false,
  );
  assert.equal(expectError(await handlers["ideas:delete"]({})).code, "INVALID_PAYLOAD");

  const withoutStore = createIpcHandlers({ ...harness.deps, ideasStore: undefined });
  assert.equal(expectError(await withoutStore["ideas:list"](null)).code, "INTERNAL_ERROR");
  assert.equal(harness.pushes.length, 0);
});
