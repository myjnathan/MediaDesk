import assert from "node:assert/strict";
import test from "node:test";
import { CONTENT_MIX_STORAGE_KEY } from "../packages/core/src/schedule/index.ts";
import type { ScheduleItem } from "../packages/core/src/schedule/types.ts";
import type { LibraryDraft } from "../packages/core/src/library/index.ts";
import type { DraftTargetPlatform } from "../packages/core/src/studio/draft-first.ts";
import { MemoryStorageDriver } from "../packages/core/src/storage/storage-driver.ts";
import { createLibraryHandlers } from "../apps/desktop/src/main/handlers-library.ts";
import type { DesktopIpcDependencies, IpcHandler } from "../apps/desktop/src/main/ipc-types.ts";
import type { IpcResult } from "../apps/desktop/src/shared/ipc-contract.ts";

const NOW = new Date("2026-12-08T12:00:00.000Z");

interface QueueCall {
  draftId: string;
  platform: DraftTargetPlatform;
}

interface Harness {
  handlers: Record<string, IpcHandler>;
  storage: MemoryStorageDriver;
  queueCalls: QueueCall[];
  pushCalls: { value: number };
  drafts: LibraryDraft[];
}

function scheduleItem(overrides: Partial<ScheduleItem> & { id: string; draftId: string }): ScheduleItem {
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

function makeHarness(options: {
  drafts?: LibraryDraft[];
  items?: ScheduleItem[];
  deadlines?: Record<string, { deadline: string }>;
  withQueue?: boolean;
} = {}): Harness {
  const storage = new MemoryStorageDriver();
  const drafts: LibraryDraft[] = options.drafts ?? [
    {
      id: "d1",
      title: "干货草稿",
      markdown: "中文正文",
      createdAt: "2026-12-01T00:00:00.000Z",
      updatedAt: "2026-12-01T00:00:00.000Z",
    },
    {
      id: "d2",
      title: "已推送草稿",
      markdown: "已经推送",
      createdAt: "2026-12-02T00:00:00.000Z",
      updatedAt: "2026-12-02T00:00:00.000Z",
      pushedAt: "2026-12-05T00:00:00.000Z",
      sourceStatus: "pushed",
    },
    {
      id: "d3",
      title: "已排期草稿",
      markdown: "本周要发的长草稿",
      createdAt: "2026-12-03T00:00:00.000Z",
      updatedAt: "2026-12-03T00:00:00.000Z",
    },
    {
      id: "d4",
      title: "无平台草稿",
      markdown: "还没定平台",
      createdAt: "2026-12-04T00:00:00.000Z",
      updatedAt: "2026-12-04T00:00:00.000Z",
    },
  ];
  const items = options.items ?? [
    scheduleItem({ id: "it-d3", draftId: "d3" }),
  ];
  const deadlines = options.deadlines ?? { d3: { deadline: "2026-12-09" } };
  const queueCalls: QueueCall[] = [];
  const pushCalls = { value: 0 };
  const draftTransport = new Proxy(
    {},
    {
      get() {
        return async () => {
          pushCalls.value += 1;
          throw new Error("draft push transport must never run from the library");
        };
      },
    },
  );
  const deps = {
    storage,
    now: () => NOW,
    runtime: {
      listDrafts: async () => drafts,
      getDraft: async (id: string) => drafts.find((draft) => draft.id === id) ?? null,
    },
    scheduleStore: { list: async () => items },
    writingGoals: { getState: async () => ({ deadlines }) },
    draftTransport,
    ...(options.withQueue === false
      ? {}
      : {
          scheduleQueue: {
            queueNextSlot: async (input: QueueCall) => {
              queueCalls.push(input);
              return {
                item: { id: `queued-${input.draftId}`, plannedAt: "2026-12-10T01:00:00.000Z" },
                slot: { plannedAt: "2026-12-10T01:00:00.000Z" },
              };
            },
          },
        }),
  } as unknown as DesktopIpcDependencies;
  return {
    handlers: createLibraryHandlers(deps) as Record<string, IpcHandler>,
    storage,
    queueCalls,
    pushCalls,
    drafts,
  };
}

async function seedCategories(storage: MemoryStorageDriver): Promise<void> {
  await storage.writeJson(CONTENT_MIX_STORAGE_KEY, {
    platforms: { xiaohongshu: [{ categoryId: "howto", label: "干货" }] },
    assignments: { d1: { xiaohongshu: "howto" } },
  });
}

function expectOk<T>(result: IpcResult<unknown>): T {
  assert.equal(result.ok, true, JSON.stringify(result));
  return (result as { data: T }).data;
}

function expectFail(result: IpcResult<unknown>, code: string): void {
  assert.equal(result.ok, false, JSON.stringify(result));
  assert.equal((result as { error: { code: string } }).error.code, code);
}

test("library:rows derives rows from drafts, schedule items, categories and deadlines", async () => {
  const harness = makeHarness();
  await seedCategories(harness.storage);
  const data = expectOk<{
    view: { id: string };
    rows: { draftId: string; status: string; platform: string | null; categoryLabel: string; deadline: string | null }[];
    total: number;
  }>(await harness.handlers["library:rows"]!({}));
  assert.equal(data.view.id, "inline:rows");
  assert.equal(data.total, 4);
  const byId = new Map(data.rows.map((row) => [row.draftId, row]));
  assert.equal(byId.get("d1")!.platform, "xiaohongshu");
  assert.equal(byId.get("d1")!.categoryLabel, "干货");
  assert.equal(byId.get("d2")!.status, "pushed");
  assert.equal(byId.get("d3")!.status, "scheduled");
  assert.equal(byId.get("d3")!.deadline, "2026-12-09");

  const due = expectOk<{ view: { name: string }; total: number }>(
    await harness.handlers["library:rows"]!({ viewId: "builtin:due-this-week" }),
  );
  assert.equal(due.view.name, "本周到期");
  assert.equal(due.total, 1, "only d3 has a deadline inside 7 days");

  const inline = expectOk<{ total: number; rows: { draftId: string }[] }>(
    await harness.handlers["library:rows"]!({ filter: { platform: "xiaohongshu" } }),
  );
  assert.deepEqual(inline.rows.map((row) => row.draftId), ["d3", "d1"]);

  expectFail(await harness.handlers["library:rows"]!({ viewId: "missing-view" }), "INVALID_PAYLOAD");
});

test("saved views persist through the handlers and reject malformed rules", async () => {
  const harness = makeHarness();
  await seedCategories(harness.storage);
  const saved = expectOk<{ view: { id: string; name: string }; views: unknown[] }>(
    await harness.handlers["library:view-save"]!({
      name: "只看小红书",
      filter: { platform: "xiaohongshu" },
      sort: [{ field: "wordCount", direction: "desc" }],
    }),
  );
  assert.equal(saved.views.length, 1);

  expectFail(await harness.handlers["library:view-save"]!({ name: "x", sort: [{ field: "nope", direction: "asc" }] }), "LIBRARY_INVALID_VIEW");
  expectFail(await harness.handlers["library:view-delete"]!({ id: "nope" }), "LIBRARY_VIEW_NOT_FOUND");

  const listed = expectOk<{ views: { id: string; name: string }[] }>(
    await harness.handlers["library:view-list"]!({}),
  );
  assert.equal(listed.views.length, 1);
  assert.equal(listed.views[0]!.name, "只看小红书");

  const filtered = expectOk<{ rows: { draftId: string }[]; view: { id: string } }>(
    await harness.handlers["library:rows"]!({ viewId: saved.view.id }),
  );
  assert.equal(filtered.view.id, saved.view.id);
  assert.deepEqual(filtered.rows.map((row) => row.draftId), ["d3", "d1"]);

  const removed = expectOk<{ views: unknown[] }>(
    await harness.handlers["library:view-delete"]!({ id: saved.view.id }),
  );
  assert.deepEqual(removed.views, []);
});

test("library:queue-selection schedules eligible drafts and never touches the push transport", async () => {
  const harness = makeHarness();
  await seedCategories(harness.storage);
  const before = JSON.stringify(harness.drafts);
  const data = expectOk<{
    scheduled: number;
    skipped: number;
    entries: { draftId: string; queued: boolean; skipReason?: string; plannedAt?: string }[];
  }>(
    await harness.handlers["library:queue-selection"]!({
      draftIds: ["d1", "d4", "d2", "d3", "ghost"],
    }),
  );
  assert.equal(data.scheduled, 1);
  assert.equal(data.skipped, 4);
  assert.deepEqual(harness.queueCalls, [{ draftId: "d1", platform: "xiaohongshu" }]);
  const byId = new Map(data.entries.map((entry) => [entry.draftId, entry]));
  assert.equal(byId.get("d1")!.queued, true);
  assert.equal(byId.get("d1")!.plannedAt, "2026-12-10T01:00:00.000Z");
  assert.equal(byId.get("d4")!.skipReason, "no_platform");
  assert.equal(byId.get("d2")!.skipReason, "already_pushed");
  assert.equal(byId.get("d3")!.skipReason, "already_scheduled");
  assert.equal(byId.get("ghost")!.skipReason, "unknown_draft");
  assert.equal(harness.pushCalls.value, 0, "draft push transport was invoked");
  assert.equal(JSON.stringify(harness.drafts), before, "queueing must not mutate drafts");
});

test("library:queue-selection rejects invalid payloads and reports a missing queue", async () => {
  const harness = makeHarness();
  expectFail(await harness.handlers["library:queue-selection"]!({}), "INVALID_PAYLOAD");
  expectFail(await harness.handlers["library:queue-selection"]!({ draftIds: [] }), "INVALID_PAYLOAD");
  expectFail(
    await harness.handlers["library:queue-selection"]!({ draftIds: Array(201).fill("d1") }),
    "INVALID_PAYLOAD",
  );
  expectFail(await harness.handlers["library:queue-selection"]!({ draftIds: [1, 2] }), "INVALID_PAYLOAD");

  const noQueue = makeHarness({ withQueue: false });
  expectFail(
    await noQueue.handlers["library:queue-selection"]!({ draftIds: ["d1"] }),
    "LIBRARY_QUEUE_UNAVAILABLE",
  );
});
