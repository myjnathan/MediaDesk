import assert from "node:assert/strict";
import test from "node:test";
import { createIpcHandlers } from "../apps/desktop/src/main/index.ts";
import { expectError, expectOk } from "./helpers/ipc-base-harness.ts";
import { makeStudioHarness } from "./helpers/ipc-studio-harness.ts";
import {
  DAILY_QUEUE_LIMIT,
  MAX_PASSAGE_CHARS,
  REVIEW_STORAGE_KEY,
  ReviewError,
  ReviewStore,
  scheduleNextReview,
  selectDailyQueue,
  type ReviewPassage,
} from "../packages/core/src/review/index.ts";
import { MemoryStorageDriver } from "../packages/core/src/storage/storage-driver.ts";

const BASE = new Date("2026-12-07T08:00:00.000Z");
const MARKDOWN = "段落A素材。\n段落B素材。\n段落C素材。";

function recordingStorage(
  driver: {
    readJson<T = unknown>(key: string): Promise<T | null>;
    writeJson(key: string, value: unknown): Promise<void>;
  },
  writes: string[],
) {
  return {
    readJson: <T,>(key: string) => driver.readJson<T>(key),
    writeJson: (key: string, value: unknown) => {
      writes.push(key);
      return driver.writeJson(key, value);
    },
  };
}

test("a captured passage is due immediately and keep advances 1/3/7 days deterministically", async () => {
  let clock = new Date(BASE);
  const store = new ReviewStore({
    storage: new MemoryStorageDriver(),
    now: () => clock,
  });
  const passage = await store.capturePassage({
    draftId: "draft-1",
    markdown: MARKDOWN,
    start: 0,
    end: MARKDOWN.length,
    title: "原始标题",
  });
  assert.equal(passage.dueAt, BASE.toISOString());
  assert.equal(passage.createdAt, BASE.toISOString());
  assert.deepEqual((await store.selectDailyQueue()).map((item) => item.id), [passage.id]);
  assert.deepEqual(
    await store.selectDailyQueue(),
    await store.selectDailyQueue(),
    "repeated daily runs must be identical",
  );

  clock = new Date(passage.dueAt);
  const first = await store.grade(passage.id, "keep");
  assert.equal(first.intervalDays, 1);
  assert.equal(first.repetitions, 1);
  assert.equal(first.dueAt, "2026-12-08T08:00:00.000Z");

  clock = new Date(first.dueAt);
  const second = await store.grade(passage.id, "keep");
  assert.equal(second.intervalDays, 3);
  assert.equal(second.dueAt, "2026-12-11T08:00:00.000Z");

  clock = new Date(second.dueAt);
  const third = await store.grade(passage.id, "keep");
  assert.equal(third.intervalDays, 7);
  assert.equal(third.dueAt, "2026-12-18T08:00:00.000Z");

  assert.deepEqual(scheduleNextReview(0, BASE), {
    intervalDays: 1,
    repetitions: 1,
    dueAt: "2026-12-08T08:00:00.000Z",
  });
  assert.deepEqual(scheduleNextReview(3, BASE), scheduleNextReview(3, BASE));
});

test("master and discard retire a passage permanently without reading the clock", async () => {
  const driver = new MemoryStorageDriver();
  let allowClock = true;
  let clockReads = 0;
  const store = new ReviewStore({
    storage: driver,
    now: () => {
      if (!allowClock) throw new Error("clock must not be read");
      clockReads += 1;
      return new Date(BASE);
    },
  });
  const mastered = await store.capturePassage({
    draftId: "draft-1",
    markdown: MARKDOWN,
    start: 0,
    end: 5,
  });
  const discarded = await store.capturePassage({
    draftId: "draft-1",
    markdown: MARKDOWN,
    start: 6,
    end: 11,
  });
  assert.equal(clockReads, 2);

  allowClock = false;
  const gradedMaster = await store.grade(mastered.id, "master");
  const gradedDiscard = await store.grade(discarded.id, "discard");
  assert.equal(gradedMaster.status, "mastered");
  assert.equal(gradedDiscard.status, "discarded");
  assert.equal(clockReads, 2, "retiring must not consult the clock");

  allowClock = true;
  assert.deepEqual(await store.selectDailyQueue(), []);
  assert.deepEqual((await store.list()).map((item) => item.status), ["mastered", "discarded"]);
});

test("capturePassage validates offsets and never writes storage for malformed payloads", async () => {
  const driver = new MemoryStorageDriver();
  const writes: string[] = [];
  const store = new ReviewStore({
    storage: recordingStorage(driver, writes),
    now: () => new Date(BASE),
  });

  const invalid: Array<Record<string, unknown>> = [
    { draftId: "draft-1", markdown: 42, start: 0, end: 1 },
    { draftId: "draft-1", markdown: "abc", start: 0, end: 4 },
    { draftId: "draft-1", markdown: "abc", start: 2, end: 2 },
    { draftId: "draft-1", markdown: "abc", start: -1, end: 2 },
    { draftId: "draft-1", markdown: "abc", start: 0.5, end: 2 },
    { draftId: "draft-1", markdown: "   ", start: 0, end: 3 },
    { draftId: "", markdown: "abc", start: 0, end: 1 },
  ];
  for (const payload of invalid) {
    await assert.rejects(
      () => store.capturePassage(payload as never),
      (error: unknown) => {
        assert.ok(error instanceof ReviewError);
        assert.equal(error.code, "INVALID_PAYLOAD");
        return true;
      },
    );
  }
  assert.deepEqual(writes, []);

  const padded = `   ${"甲".repeat(600)}   `;
  const capped = await store.capturePassage({
    draftId: "draft-1",
    markdown: padded,
    start: 0,
    end: padded.length,
  });
  assert.equal(capped.text.length, MAX_PASSAGE_CHARS);
  assert.equal(capped.text, "甲".repeat(MAX_PASSAGE_CHARS));
  assert.deepEqual(writes, [REVIEW_STORAGE_KEY]);
});

test("review:daily returns due active passages sorted by dueAt/createdAt/id with source titles", async () => {
  const harness = await makeStudioHarness();
  let clock = new Date(BASE);
  const writes: string[] = [];
  const store = new ReviewStore({
    storage: recordingStorage(harness.storage, writes),
    now: () => clock,
  });
  const handlers = createIpcHandlers({ ...harness.deps, reviewStore: store });

  const ranges = [
    { start: 0, end: MARKDOWN.indexOf("。") + 1 },
    { start: MARKDOWN.indexOf("\n") + 1, end: MARKDOWN.indexOf("素材。", MARKDOWN.indexOf("\n") + 1) + 3 },
    { start: MARKDOWN.lastIndexOf("\n") + 1, end: MARKDOWN.length },
  ];
  for (const [index, range] of ranges.entries()) {
    clock = new Date(BASE.getTime() + index * 60_000);
    const saved = expectOk<{ passage: ReviewPassage }>(
      await handlers["review:save-passage"]({
        draftId: harness.draftId,
        markdown: MARKDOWN,
        start: range.start,
        end: range.end,
        title: "原始标题",
      }),
    );
    assert.equal(saved.passage.draftTitle, "原始标题");
  }

  clock = new Date(BASE.getTime() + 5 * 60_000);
  const daily = expectOk<{ items: ReviewPassage[] }>(await handlers["review:daily"](undefined));
  assert.deepEqual(
    daily.items.map((item) => item.id),
    ["rv-0001", "rv-0002", "rv-0003"],
  );
  for (const item of daily.items) {
    assert.equal(item.status, "active");
    assert.equal(item.draftTitle, "原始标题");
    assert.ok(item.dueAt <= clock.toISOString());
  }

  writes.length = 0;
  const kept = expectOk<{ passage: ReviewPassage }>(
    await handlers["review:grade"]({ id: "rv-0001", action: "keep" }),
  );
  assert.equal(kept.passage.intervalDays, 1);
  assert.equal(harness.pushes.length, 0, "grading must never push a draft");
  assert.deepEqual(writes, [REVIEW_STORAGE_KEY], "grading writes only the review store");

  const afterKeep = expectOk<{ items: ReviewPassage[] }>(await handlers["review:daily"](undefined));
  assert.deepEqual(afterKeep.items.map((item) => item.id), ["rv-0002", "rv-0003"]);

  expectOk(await handlers["review:grade"]({ id: "rv-0002", action: "master" }));
  const afterMaster = expectOk<{ items: ReviewPassage[] }>(await handlers["review:daily"](undefined));
  assert.deepEqual(afterMaster.items.map((item) => item.id), ["rv-0003"]);

  expectOk(await handlers["review:grade"]({ id: "rv-0003", action: "discard" }));
  const afterDiscard = expectOk<{ items: ReviewPassage[] }>(await handlers["review:daily"](undefined));
  assert.deepEqual(afterDiscard.items, []);
  assert.equal(harness.pushes.length, 0);
});

test("review:daily caps the queue at 10 and review handlers reject malformed payloads", async () => {
  const harness = await makeStudioHarness();
  const clock = new Date(BASE);
  const store = new ReviewStore({ storage: harness.storage, now: () => clock });
  const handlers = createIpcHandlers({ ...harness.deps, reviewStore: store });

  const padding = "0123456789";
  const markdown = Array.from({ length: 12 }, (_, index) => `${padding.slice(index % 10)}段落${index}`).join("；");
  let cursor = 0;
  for (let index = 0; index < 12; index += 1) {
    const text = `${padding.slice(index % 10)}段落${index}`;
    const start = markdown.indexOf(text, cursor);
    const end = start + text.length;
    cursor = end;
    expectOk(
      await handlers["review:save-passage"]({
        draftId: harness.draftId,
        markdown,
        start,
        end,
        title: "批量素材",
      }),
    );
  }
  const daily = expectOk<{ items: ReviewPassage[] }>(await handlers["review:daily"](undefined));
  assert.equal(daily.items.length, DAILY_QUEUE_LIMIT);
  assert.deepEqual(
    daily.items.map((item) => item.id),
    ["rv-0001", "rv-0002", "rv-0003", "rv-0004", "rv-0005", "rv-0006", "rv-0007", "rv-0008", "rv-0009", "rv-0010"],
  );

  const badPayloads: unknown[] = [
    null,
    {},
    { draftId: harness.draftId, markdown: "abc", start: "0", end: 1 },
    { draftId: harness.draftId, markdown: "abc", start: 0, end: 2.5 },
    { draftId: harness.draftId, markdown: "abc", start: 0, end: 1, title: 7 },
  ];
  for (const payload of badPayloads) {
    assert.equal(expectError(await handlers["review:save-passage"](payload)).code, "INVALID_PAYLOAD");
  }
  assert.equal(
    expectError(await handlers["review:save-passage"]({ draftId: harness.draftId, markdown: "abc", start: 0, end: 9 })).code,
    "INVALID_PAYLOAD",
  );
  assert.equal(expectError(await handlers["review:grade"]({ id: "rv-0001", action: "later" })).code, "INVALID_PAYLOAD");
  const missing = expectError(await handlers["review:grade"]({ id: "rv-9999", action: "keep" }));
  assert.equal(missing.code, "REVIEW_NOT_FOUND");
  assert.equal(expectError(await handlers["review:grade"]({})).code, "INVALID_PAYLOAD");

  const withoutStore = createIpcHandlers({ ...harness.deps, reviewStore: undefined });
  for (const channel of ["review:daily", "review:grade"] as const) {
    assert.equal(expectError(await withoutStore[channel](channel === "review:grade" ? { id: "x", action: "keep" } : undefined)).code, "INTERNAL_ERROR");
  }
});

test("selectDailyQueue filters retired and not-yet-due passages", () => {
  const passages: ReviewPassage[] = [
    { id: "rv-0002", draftId: "d", draftTitle: "t", text: "b", createdAt: BASE.toISOString(), dueAt: BASE.toISOString(), intervalDays: 0, repetitions: 0, status: "active" },
    { id: "rv-0001", draftId: "d", draftTitle: "t", text: "a", createdAt: BASE.toISOString(), dueAt: BASE.toISOString(), intervalDays: 0, repetitions: 0, status: "active" },
    { id: "rv-0003", draftId: "d", draftTitle: "t", text: "c", createdAt: BASE.toISOString(), dueAt: "2026-12-09T08:00:00.000Z", intervalDays: 1, repetitions: 1, status: "active" },
    { id: "rv-0004", draftId: "d", draftTitle: "t", text: "d", createdAt: BASE.toISOString(), dueAt: BASE.toISOString(), intervalDays: 0, repetitions: 0, status: "mastered" },
  ];
  assert.deepEqual(selectDailyQueue(passages, BASE).map((item) => item.id), ["rv-0001", "rv-0002"]);
  assert.deepEqual(
    selectDailyQueue(passages, new Date("2026-12-09T08:00:00.000Z")).map((item) => item.id),
    ["rv-0001", "rv-0002", "rv-0003"],
  );
});
