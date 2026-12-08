import assert from "node:assert/strict";
import test from "node:test";
import {
  auditDraftTags,
  normalizeHashtag,
  parseHashtags,
  pickRotation,
  removeHashtags,
  type HashtagUsageMap,
} from "../packages/core/src/studio/hashtag-sets.ts";
import { HashtagStore } from "../packages/core/src/studio/hashtag-store.ts";
import { MemoryStorageDriver } from "../packages/core/src/storage/storage-driver.ts";
import type {
  HashtagAuditResponse,
  HashtagDeleteResponse,
  HashtagInsertResponse,
  HashtagListView,
  HashtagSaveResponse,
} from "../apps/desktop/src/shared/ipc-contract.ts";
import { expectError, expectOk } from "./helpers/ipc-base-harness.ts";
import { makeStudioHarness } from "./helpers/ipc-studio-harness.ts";

test("parseHashtags keeps CJK, dedupes Latin case-insensitively and ignores protected spans", () => {
  const sample = "正文 #AI写作 #OpenAI #openAI #小红书# https://x.com/#frag";
  assert.deepEqual(parseHashtags(sample), ["#AI写作", "#OpenAI", "#小红书"]);

  const fenced = ["```", "#代码 #代码", "```", "行内 `#inline` 代码。#真实"].join("\n");
  assert.deepEqual(parseHashtags(fenced), ["#真实"]);

  assert.deepEqual(parseHashtags("＃全角 #半角"), ["#全角", "#半角"]);
  assert.deepEqual(parseHashtags("没有标签的正文。"), []);
});

test("normalizeHashtag yields one canonical half-width form", () => {
  assert.equal(normalizeHashtag("AI写作"), "#AI写作");
  assert.equal(normalizeHashtag("＃OpenAI"), "#OpenAI");
  assert.equal(normalizeHashtag("##小红书"), "#小红书");
  assert.equal(normalizeHashtag("  #效率工具  "), "#效率工具");
  assert.equal(normalizeHashtag(""), null);
  assert.equal(normalizeHashtag("#"), null);
  assert.equal(normalizeHashtag("含 空格"), null);
  assert.equal(normalizeHashtag(42), null);
});

test("removeHashtags is a byte-identical no-op when none of the requested tags are present", () => {
  const markdown = "# 草稿\n\n\n正文。\n\n#真实\n";
  assert.equal(removeHashtags(markdown, ["#不存在"]), markdown);
  assert.equal(removeHashtags(markdown, []), markdown);
  assert.equal(removeHashtags("正文 #AI写作 继续", ["#AI写作"]), "正文 继续");
});

test("auditDraftTags flags duplicates, width variants, over-long tags and range without mutating", () => {
  const longTag = `#${"长".repeat(30)}`;
  const body = [
    "# 标签草稿",
    "",
    "正文。 #AI写作 #AI写作 ＃AI写作",
    longTag,
    "#标签1 #标签2 #标签3 #标签4 #标签5 #标签6 #标签7 #标签8 #标签9 #标签10",
  ].join("\n");
  const before = body;
  const report = auditDraftTags(body, "xiaohongshu");

  assert.equal(body, before, "audit must not mutate the markdown");
  assert.ok(report.counts["duplicate-tag"] >= 1);
  assert.ok(report.counts["width-variant"] >= 1);
  assert.ok(report.counts["over-long-tag"] >= 1);
  assert.equal(report.counts["too-many-tags"], 1);
  assert.ok(report.unique > report.max);
  assert.ok(report.duplicateTags.includes("#AI写作"));
  assert.ok(report.overLongTags.includes(longTag));
  assert.ok(report.warnings.every((warning) => typeof warning.code === "string"));
  assert.equal(report.min, 5);
  assert.equal(report.max, 10);
});

test("HashtagStore rejects empty/over-cap sets and pickRotation returns the LRU tags recording usage", async () => {
  const storage = new MemoryStorageDriver();
  let now = new Date("2026-12-06T00:00:00.000Z");
  const store = new HashtagStore({ storage, now: () => now });

  await assert.rejects(
    () => store.save({ name: "空", platform: "xiaohongshu", tags: [] }),
    (error: unknown) => (error as { code?: string }).code === "HASHTAG_INVALID_SET",
  );
  const tooMany = Array.from({ length: 11 }, (_, index) => `#tag${index}`);
  await assert.rejects(
    () => store.save({ name: "超限", platform: "xiaohongshu", tags: tooMany }),
    (error: unknown) => (error as { code?: string }).code === "HASHTAG_TAG_LIMIT",
  );

  const saved = await store.save({
    name: "AI 写作",
    platform: "xiaohongshu",
    tags: ["AI写作", "OpenAI", "小红书", "效率工具", "写作"],
  });
  assert.equal(saved.tags.length, 5);

  const usage: HashtagUsageMap = {};
  const first = pickRotation(saved, 2, usage, now);
  assert.deepEqual(first.tags, ["#AI写作", "#OpenAI"]);
  assert.ok(first.usage["#ai写作"]);

  const second = pickRotation(saved, 2, first.usage, now);
  assert.deepEqual(second.tags, ["#小红书", "#效率工具"]);

  now = new Date("2026-12-07T00:00:00.000Z");
  const third = pickRotation(saved, 2, second.usage, now);
  assert.deepEqual(third.tags, ["#写作", "#AI写作"]);

  const rotated = await store.rotate(saved.id, 2);
  assert.equal(rotated.tags.length, 2);
  const state = await store.list();
  assert.ok(Object.keys(state.usage).length >= 2, "rotation persists usage timestamps");
});

test("studio:hashtag-* handlers create a set and insert its tags exactly once via the save funnel", async () => {
  const original = "# 标签草稿\n\n正文。 #重复 #重复";
  let scheduleCalls = 0;
  const harness = await makeStudioHarness({
    draftMarkdown: original,
    draftTitle: "标签草稿",
    scheduleStore: {
      markReadyForDraft: async () => {
        scheduleCalls += 1;
        return {};
      },
      markAttentionForDraft: async () => {
        scheduleCalls += 1;
        return {};
      },
    },
  });
  const pushesBefore = harness.pushes.length;

  const list = expectOk<HashtagListView>(await harness.handlers["studio:hashtag-list"](undefined));
  assert.equal(list.sets.length, 0);
  assert.ok(list.profiles.some((profile) => profile.id === "xiaohongshu"));

  const saved = expectOk<HashtagSaveResponse>(
    await harness.handlers["studio:hashtag-save"]({
      name: "AI 写作",
      platform: "xiaohongshu",
      tags: ["＃OpenAI", "小红书", "#AI写作", "效率工具", "写作"],
    }),
  );
  const setId = saved.set.id;
  assert.equal(saved.set.tags.length, 5);
  assert.ok(saved.set.tags.includes("#OpenAI"), "full-width ＃ normalizes to half-width");

  const audit = expectOk<HashtagAuditResponse>(
    await harness.handlers["studio:hashtag-audit"]({
      draftId: harness.draftId,
      platform: "xiaohongshu",
    }),
  );
  assert.ok(audit.counts["duplicate-tag"] >= 1);

  const first = expectOk<HashtagInsertResponse>(
    await harness.handlers["studio:hashtag-insert"]({
      draftId: harness.draftId,
      setId,
      count: 5,
    }),
  );
  assert.equal(first.inserted, 5);
  const block = first.content.split("\n\n").pop();
  assert.deepEqual(block!.split(" "), first.tags, "inserted block separates tags after a blank line");

  const second = expectOk<HashtagInsertResponse>(
    await harness.handlers["studio:hashtag-insert"]({
      draftId: harness.draftId,
      setId,
      count: 5,
    }),
  );
  assert.equal(second.inserted, 0);
  assert.equal(second.content, first.content);

  for (const tag of first.tags) {
    const count = first.content.split(tag).length - 1;
    assert.equal(count, 1, `${tag} should appear exactly once`);
  }

  assert.equal(
    expectError(await harness.handlers["studio:hashtag-save"](null)).code,
    "HASHTAG_INVALID_SET",
  );
  assert.equal(
    expectError(
      await harness.handlers["studio:hashtag-audit"]({ markdown: "x", platform: "nope" }),
    ).code,
    "INVALID_PAYLOAD",
  );

  const removed = expectOk<HashtagDeleteResponse>(
    await harness.handlers["studio:hashtag-delete"]({ id: setId }),
  );
  assert.equal(removed.removed, true);

  assert.equal(harness.pushes.length, pushesBefore, "hashtag flows must never push");
  assert.equal(scheduleCalls, 0, "hashtag flows must never touch the schedule store");
});
