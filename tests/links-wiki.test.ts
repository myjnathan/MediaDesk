import assert from "node:assert/strict";
import test from "node:test";
import {
  LinksError,
  collectBacklinks,
  collectUnlinkedMentions,
  convertMention,
  parseWikiLinks,
  type LinkableDraft,
} from "../packages/core/src/links/index.ts";
import type {
  LinksBacklinksResponse,
  LinksConvertResponse,
  LinksUnlinkedResponse,
} from "../apps/desktop/src/shared/ipc-studio-types.ts";
import { expectError, expectOk } from "./helpers/ipc-base-harness.ts";
import { makeStudioHarness } from "./helpers/ipc-studio-harness.ts";

function isInvalidPayload(error: unknown): boolean {
  return error instanceof LinksError && error.code === "INVALID_PAYLOAD";
}

test("parseWikiLinks extracts [[title]] and [[draftId|label]] with exact source offsets", () => {
  const markdown = "开头 [[甲]] 中段 [[draft-b|乙别名]] 结尾";
  const links = parseWikiLinks(markdown);
  assert.equal(links.length, 2);

  const firstStart = markdown.indexOf("[[甲]]");
  const secondStart = markdown.indexOf("[[draft-b|乙别名]]");
  assert.deepEqual(links[0], {
    start: firstStart,
    end: firstStart + "[[甲]]".length,
    target: "甲",
    label: null,
    raw: "[[甲]]",
  });
  assert.deepEqual(links[1], {
    start: secondStart,
    end: secondStart + "[[draft-b|乙别名]]".length,
    target: "draft-b",
    label: "乙别名",
    raw: "[[draft-b|乙别名]]",
  });
  for (const link of links) assert.equal(markdown.slice(link.start, link.end), link.raw);

  // Deeply equal output on repeated runs.
  assert.deepEqual(parseWikiLinks(markdown), links);

  // Empty targets are skipped; an empty alias degrades to null.
  assert.deepEqual(parseWikiLinks("[[   ]]"), []);
  assert.deepEqual(parseWikiLinks("[[a|]]")[0]?.label, null);
  // An unterminated opener never throws.
  assert.deepEqual(parseWikiLinks("开头 [[未闭合 结尾"), []);
});

test("parseWikiLinks ignores fenced code, inline code and URL spans", () => {
  const cases = [
    "```js\n[[甲]]\n```",
    "~~~\n[[甲]]\n~~~",
    "行内 `[[甲]]` 代码",
    "https://example.com/[[甲]]",
    "[链接](https://example.com/[[甲]])",
    "![图](https://example.com/[[甲]].png)",
  ];
  for (const markdown of cases) {
    assert.deepEqual(parseWikiLinks(markdown), [], `unexpected link in: ${markdown}`);
  }
  const mixed = "正文 [[真链接]]\n```\n[[假链接]]\n```\n收尾";
  const links = parseWikiLinks(mixed);
  assert.equal(links.length, 1);
  assert.equal(links[0]!.target, "真链接");
});

test("collectBacklinks resolves exact draft ids and trimmed titles, excluding self and similar titles", () => {
  const drafts: LinkableDraft[] = [
    { id: "draft-a", title: "来源甲", markdown: "开头 [[目标]]，另见 [[draft-b|别名]]。" },
    { id: "draft-b", title: "目标", markdown: "自链 [[目标]] 与自链 [[draft-b]]。" },
    { id: "draft-c", title: "目标续", markdown: "相似标题 [[目标续]]。" },
  ];
  const target = drafts[1]!;
  const backlinks = collectBacklinks(target, drafts);

  assert.equal(backlinks.length, 2);
  for (const mention of backlinks) {
    assert.equal(mention.draftId, "draft-a");
    assert.ok(mention.end > mention.start);
    assert.ok(mention.context.includes("目标"));
    assert.equal(drafts[0]!.markdown.slice(mention.start, mention.end).startsWith("[["), true);
  }
  assert.equal(backlinks[0]!.start, drafts[0]!.markdown.indexOf("[[目标]]"));
  assert.equal(backlinks[0]!.end, backlinks[0]!.start + "[[目标]]".length);

  // Self links in the target and the similar-title draft are excluded.
  assert.equal(collectBacklinks(target, [target]).length, 0);
  assert.equal(collectBacklinks(target, drafts).some((m) => m.draftId === "draft-c"), false);
  // Deterministic.
  assert.deepEqual(collectBacklinks(target, drafts), backlinks);
});

test("collectUnlinkedMentions returns plain prose occurrences outside code/URL/wiki spans, sorted", () => {
  const target: LinkableDraft = { id: "draft-b", title: "目标", markdown: "目标 自己提及。" };
  const source: LinkableDraft = {
    id: "draft-a",
    title: "来源甲",
    markdown: [
      "目标 出现一次。",
      "`目标` 在行内代码。",
      "```",
      "目标 在围栏代码。",
      "```",
      "[[目标]] 是链接。",
      "https://example.com/目标 是网址。",
      "再一次 目标 出现。",
    ].join("\n"),
  };
  const mentions = collectUnlinkedMentions(target, [source, target]);

  assert.equal(mentions.length, 2);
  assert.ok(mentions[0]!.start < mentions[1]!.start);
  for (const mention of mentions) {
    assert.equal(mention.draftId, "draft-a");
    assert.equal(source.markdown.slice(mention.start, mention.end), "目标");
    assert.equal(mention.text, "目标");
    assert.ok(mention.context.includes("目标"));
  }
  assert.deepEqual(
    mentions.map((mention) => mention.start),
    mentions.map((mention) => mention.start).sort((a, b) => a - b),
  );
});

test("convertMention rewrites exactly the matched span and rejects stale or overlapping offsets", () => {
  const markdown = "前言 目标 结尾";
  const start = markdown.indexOf("目标");
  const end = start + "目标".length;
  const result = convertMention(markdown, {
    start,
    end,
    expectedText: "目标",
    targetId: "draft-b",
  });

  assert.equal(result.inserted, "[[draft-b|目标]]");
  assert.equal(result.markdown, "前言 [[draft-b|目标]] 结尾");
  assert.equal(result.markdown.slice(0, start), markdown.slice(0, start));
  assert.equal(result.markdown.slice(result.end), markdown.slice(end));
  assert.equal(result.end, result.start + result.inserted.length);
  // Input is untouched.
  assert.equal(markdown, "前言 目标 结尾");

  // Stale offsets (text no longer matches) fail without producing markdown.
  assert.throws(
    () => convertMention(markdown, { start, end, expectedText: "别处", targetId: "draft-b" }),
    isInvalidPayload,
  );
  assert.throws(
    () => convertMention(markdown, { start: -1, end: 2, expectedText: "前", targetId: "draft-b" }),
    isInvalidPayload,
  );

  // Overlapping an existing wiki link is refused.
  const linked = "看 [[目标]] 结束";
  const inside = linked.indexOf("目标");
  assert.throws(
    () =>
      convertMention(linked, {
        start: inside,
        end: inside + 2,
        expectedText: "目标",
        targetId: "draft-b",
      }),
    isInvalidPayload,
  );

  // A target id that would break the link syntax is refused.
  assert.throws(
    () => convertMention(markdown, { start, end, expectedText: "目标", targetId: "a|b" }),
    isInvalidPayload,
  );
});

test("links IPC scans drafts on demand and converts without any push or schedule call", async () => {
  const harness = await makeStudioHarness({
    draftTitle: "目标稿",
    draftMarkdown: "# 目标稿\n\n正文内容。",
  });
  const targetId = harness.draftId;
  const source = await harness.runtime.createDraft({
    title: "来源稿",
    markdown: "开头 [[目标稿]]，另见 目标稿 文字。\n结尾",
  });
  const pushesBefore = harness.pushes.length;

  const backlinks = expectOk<LinksBacklinksResponse>(
    await harness.handlers["links:backlinks"]({ draftId: targetId }),
  );
  assert.equal(backlinks.draftId, targetId);
  assert.equal(backlinks.draftTitle, "目标稿");
  assert.ok(backlinks.backlinks.some((mention) => mention.draftId === source.id));

  const unlinked = expectOk<LinksUnlinkedResponse>(
    await harness.handlers["links:unlinked"]({ draftId: targetId }),
  );
  const mention = unlinked.mentions.find((item) => item.draftId === source.id);
  assert.ok(mention);
  assert.equal(source.markdown.slice(mention.start, mention.end), "目标稿");

  const converted = expectOk<LinksConvertResponse>(
    await harness.handlers["links:convert"]({
      draftId: source.id,
      targetId,
      start: mention.start,
      end: mention.end,
      expectedText: mention.text,
    }),
  );
  const saved = await harness.runtime.getDraft(source.id);
  assert.equal(saved.markdown, converted.markdown);
  assert.ok(saved.markdown.includes(`[[${targetId}|目标稿]]`));
  assert.equal(harness.pushes.length, pushesBefore);

  // After the rewrite the mention moves from unlinked to linked.
  const backlinksAfter = expectOk<LinksBacklinksResponse>(
    await harness.handlers["links:backlinks"]({ draftId: targetId }),
  );
  assert.equal(backlinksAfter.backlinks.filter((item) => item.draftId === source.id).length, 2);
  const unlinkedAfter = expectOk<LinksUnlinkedResponse>(
    await harness.handlers["links:unlinked"]({ draftId: targetId }),
  );
  assert.equal(unlinkedAfter.mentions.filter((item) => item.draftId === source.id).length, 0);

  // A stale convert is rejected and leaves the stored draft unchanged.
  const before = saved.markdown;
  const stale = expectError(
    await harness.handlers["links:convert"]({
      draftId: source.id,
      targetId,
      start: mention.start,
      end: mention.end,
      expectedText: mention.text,
    }),
  );
  assert.equal(stale.code, "INVALID_PAYLOAD");
  assert.equal((await harness.runtime.getDraft(source.id)).markdown, before);
  assert.equal(harness.pushes.length, pushesBefore);

  // Malformed payloads and unknown drafts are reported structurally.
  assert.equal(
    expectError(await harness.handlers["links:backlinks"]({})).code,
    "INVALID_PAYLOAD",
  );
  assert.equal(
    expectError(await harness.handlers["links:backlinks"]({ draftId: "missing" })).code,
    "DRAFT_NOT_FOUND",
  );
});
