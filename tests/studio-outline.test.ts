import assert from "node:assert/strict";
import test from "node:test";
import type { StudioOutlineResponse } from "../apps/desktop/src/shared/ipc-studio-types.ts";
import { countWords } from "../packages/core/src/goals/word-count.ts";
import { moveSection, parseOutline } from "../packages/core/src/studio/outline.ts";
import { expectError, expectOk } from "./helpers/ipc-base-harness.ts";
import { makeStudioHarness } from "./helpers/ipc-studio-harness.ts";

const ARTICLE = [
  "# 第一章 开篇",
  "",
  "正文 TypeScript 类型系统。",
  "",
  "## 1.1 小节",
  "",
  "更多 words here。",
  "",
  "# 第二章 进阶",
  "",
  "结束。",
].join("\n");

function nonWhitespace(text: string): number {
  let total = 0;
  for (const char of text) if (!/\s/u.test(char)) total += 1;
  return total;
}

test("parseOutline returns headings in order with exact spans and section ranges", () => {
  const outline = parseOutline(ARTICLE);
  assert.deepEqual(
    outline.headings.map((heading) => [heading.level, heading.text]),
    [
      [1, "第一章 开篇"],
      [2, "1.1 小节"],
      [1, "第二章 进阶"],
    ],
  );

  for (const heading of outline.headings) {
    const line = ARTICLE.slice(heading.start, heading.end);
    assert.equal(line, `${"#".repeat(heading.level)} ${heading.text}`);
    assert.ok(!line.includes("\n"));
    assert.equal(heading.sectionStart, heading.start);
    assert.equal(heading.index, outline.headings.indexOf(heading));
  }

  // A section ends at the next heading of equal or higher level, or EOF. The
  // deeper "## 1.1" heading is folded into the first chapter's section.
  assert.equal(outline.headings[0]!.sectionEnd, outline.headings[2]!.start);
  assert.equal(outline.headings[1]!.sectionEnd, outline.headings[2]!.start);
  assert.equal(outline.headings[2]!.sectionEnd, ARTICLE.length);

  for (const heading of outline.headings) {
    const section = ARTICLE.slice(heading.sectionStart, heading.sectionEnd);
    assert.equal(heading.words, countWords(section));
    assert.equal(heading.characters, nonWhitespace(section));
  }
  assert.equal(outline.stats.headings, 3);
  assert.equal(
    outline.stats.words,
    outline.headings.reduce((sum, heading) => sum + heading.words, 0),
  );
  assert.equal(
    outline.stats.characters,
    outline.headings.reduce((sum, heading) => sum + heading.characters, 0),
  );
});

test("parseOutline counts each CJK character and each Latin word as one", () => {
  const outline = parseOutline("# 你好世界\nhello world");
  assert.equal(outline.headings.length, 1);
  assert.equal(outline.headings[0]!.text, "你好世界");
  assert.equal(outline.headings[0]!.words, 6);
  assert.equal(outline.headings[0]!.characters, nonWhitespace("# 你好世界\nhello world"));
});

test("parseOutline ignores headings inside frontmatter, fences and inline code", () => {
  const markdown = [
    "---",
    'title: "# 不是标题"',
    "---",
    "# 真标题",
    "",
    "```md",
    "# 代码里的标题",
    "```",
    "",
    "`跨行的内联代码",
    "# 内联标题",
    "结束`",
    "",
    "## 真小节",
  ].join("\n");
  const outline = parseOutline(markdown);
  assert.deepEqual(
    outline.headings.map((heading) => heading.text),
    ["真标题", "真小节"],
  );
  for (const text of ["不是标题", "代码里的标题", "内联标题"]) {
    assert.ok(!outline.headings.some((heading) => heading.text === text), `leaked ${text}`);
  }
});

test("moveSection reorders blocks deterministically and keeps unrelated text intact", () => {
  const doc = "# A\n\na\n\n# B\n\nb\n\n# C\n\nc";
  const down = moveSection(doc, 0, 2);
  assert.equal(down.ok, true);
  if (!down.ok) return;
  assert.deepEqual(
    down.outline.headings.map((heading) => heading.text),
    ["B", "C", "A"],
  );
  assert.ok(down.markdown.includes("# A\n\na"), "moved block must keep its full body");
  assert.ok(down.markdown.includes("# B\n\nb"), "unrelated B block must survive byte for byte");
  assert.ok(down.markdown.includes("# C\n\nc"), "unrelated C block must survive byte for byte");
  assert.ok(down.markdown.startsWith("# B\n\nb\n\n# C\n\nc"), "down-move lands after the target");
  const movedA = down.outline.headings[2]!;
  assert.equal(
    down.markdown.slice(movedA.sectionStart, movedA.sectionEnd),
    "# A\n\na\n\n",
  );

  const up = moveSection(doc, 2, 0);
  assert.equal(up.ok, true);
  if (!up.ok) return;
  assert.deepEqual(
    up.outline.headings.map((heading) => heading.text),
    ["C", "A", "B"],
  );
  assert.ok(up.markdown.startsWith("# C\n\nc"), "up-move lands before the target");
  assert.ok(up.markdown.includes("# A\n\na"));
  assert.ok(up.markdown.includes("# B\n\nb"));

  const same = moveSection(doc, 1, 1);
  assert.equal(same.ok, true);
  if (same.ok) assert.equal(same.markdown, doc);
});

test("moveSection rejects out-of-range and non-integer indices without mutation", () => {
  const doc = "# A\n\na\n\n# B\n\nb";
  for (const [from, to] of [
    [-1, 0],
    [0, 2],
    [2, 0],
    [0.5, 0],
    [0, 1.5],
  ] as const) {
    const result = moveSection(doc, from, to);
    assert.equal(result.ok, false, `move(${from}, ${to}) should fail`);
    if (!result.ok) {
      assert.equal(result.code, "OUTLINE_INVALID_INDEX");
      assert.equal("markdown" in result, false);
    }
  }
  const empty = moveSection("no headings here", 0, 1);
  assert.equal(empty.ok, false);
  if (!empty.ok) assert.equal(empty.code, "OUTLINE_INVALID_INDEX");
});

test("studio:outline accepts markdown or a draft id and returns headings plus stats", async () => {
  const harness = await makeStudioHarness();
  const fromMarkdown = expectOk<StudioOutlineResponse>(
    await harness.handlers["studio:outline"]({ markdown: ARTICLE }),
  );
  assert.equal(fromMarkdown.headings.length, 3);
  assert.equal(fromMarkdown.stats.headings, 3);

  const fromDraft = expectOk<StudioOutlineResponse>(
    await harness.handlers["studio:outline"]({ draftId: harness.draftId }),
  );
  assert.equal(fromDraft.headings[0]!.text, "原始标题");
});

test("studio:outline rejects malformed payloads with INVALID_PAYLOAD", async () => {
  const harness = await makeStudioHarness();
  const invalid: unknown[] = [
    null,
    [],
    {},
    { draftId: harness.draftId, markdown: ARTICLE },
    { markdown: 42 },
    { markdown: null },
    { draftId: 42 },
    { draftId: "" },
    { draftId: "   " },
  ];
  for (const payload of invalid) {
    const result = await harness.handlers["studio:outline"](payload);
    assert.equal(result.ok, false, `payload accepted: ${JSON.stringify(payload)}`);
    if (!result.ok) assert.equal(result.error.code, "INVALID_PAYLOAD");
  }
  const missing = await harness.handlers["studio:outline"]({ draftId: "missing" });
  assert.equal(missing.ok, false);
  if (!missing.ok) assert.equal(missing.error.code, "DRAFT_NOT_FOUND");
});

test("studio:outline never mutates the draft, schedule or pushes", async () => {
  let scheduleCalls = 0;
  const harness = await makeStudioHarness({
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
  const before = (await harness.runtime.getDraft(harness.draftId)).markdown;
  expectOk<StudioOutlineResponse>(await harness.handlers["studio:outline"]({ markdown: ARTICLE }));
  expectOk<StudioOutlineResponse>(
    await harness.handlers["studio:outline"]({ draftId: harness.draftId }),
  );
  assert.equal(harness.pushes.length, 0, "outline must never push drafts");
  assert.equal(scheduleCalls, 0, "outline must never touch the schedule");
  assert.equal((await harness.runtime.getDraft(harness.draftId)).markdown, before);
  expectError(await harness.handlers["studio:outline"]({}));
});
