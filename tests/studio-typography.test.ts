import assert from "node:assert/strict";
import test from "node:test";
import {
  DEFAULT_TYPOGRAPHY_RULES,
  TYPOGRAPHY_RULES,
  applyTypographyHunks,
  buildProtectedMask,
  isTypographyRuleId,
  normalizeTypography,
  type TypographyHunk,
} from "../packages/core/src/studio/typography.ts";
import type {
  StudioTypographyApplyResponse,
  StudioTypographyCheckResponse,
} from "../apps/desktop/src/shared/ipc-contract.ts";
import { expectError, expectOk } from "./helpers/ipc-base-harness.ts";
import { makeStudioHarness } from "./helpers/ipc-studio-harness.ts";

test("normalizeTypography adds CJK/Latin spacing, full-width punctuation and ellipses, and is idempotent", () => {
  const sample = "我用AI写2026年10W+的文章...";
  const report = normalizeTypography(sample);
  assert.equal(report.after, "我用 AI 写 2026 年 10W+ 的文章……");
  assert.equal(report.before, sample);

  const spacing = report.hunks.filter((hunk) => hunk.rule === "cjk-latin-spacing");
  assert.equal(spacing.length, 6);
  for (const hunk of spacing) {
    assert.equal(hunk.kind, "insert");
    assert.equal(hunk.before, "");
    assert.equal(hunk.after, " ");
    assert.equal(hunk.start, hunk.end);
  }
  const ellipsis = report.hunks.filter((hunk) => hunk.rule === "ellipsis");
  assert.equal(ellipsis.length, 1);
  assert.equal(ellipsis[0]!.before, "...");
  assert.equal(ellipsis[0]!.after, "……");

  // A second pass finds nothing to change.
  const again = normalizeTypography(report.after);
  assert.equal(again.after, report.after);
  assert.equal(again.hunks.length, 0);

  // A half-width comma touching Han characters becomes full-width.
  assert.equal(normalizeTypography("我用AI写,很好").after, "我用 AI 写，很好");
});

test("protected spans and numeric tokens are returned byte-identical", () => {
  const fence = ["```js", "const a = 1, b = 2; // 代码里的,标点...", "```"].join("\n");
  const inline = "`const x = \"1,2\"...`";
  const url = "https://a.com/x?b=1,2";
  const image = "![封面图](asset://media/1.png)";
  const wiki = "[[draft-1|我的草稿]]";
  const numbers = ["1.5", "v1.2", "9:30", "3-5", "a@b.co"];
  const markdown = [
    "# 标题",
    "",
    "正文English文本。",
    "",
    fence,
    "",
    `行内 ${inline} 代码。`,
    "",
    `链接 ${url} 结束。`,
    "",
    `图片 ${image} 结束。`,
    "",
    `${wiki} 引用。`,
    "",
    `数值 ${numbers.join(" / ")} 保留。`,
  ].join("\n");

  const report = normalizeTypography(markdown);
  assert.ok(report.after.includes(fence), "fenced code must be byte-identical");
  for (const literal of [inline, url, image, wiki, ...numbers]) {
    assert.ok(report.after.includes(literal), `protected token changed: ${literal}`);
  }
  assert.ok(report.after.includes("1,2"), "protected commas must not become full-width");
  assert.ok(!report.after.includes("1，2"));
  assert.ok(report.after.includes("正文 English 文本。"), "prose still gets spacing");
});

test("disabling a rule removes exactly its hunks while the remaining rules apply", () => {
  const markdown = '他说"你好",然后走了...';
  const full = normalizeTypography(markdown);
  assert.equal(full.after, "他说“你好”，然后走了……");
  assert.ok(full.counts.quotes > 0);

  const noQuotes = normalizeTypography(markdown, { quotes: false });
  assert.equal(noQuotes.after, '他说"你好"，然后走了……');
  assert.equal(noQuotes.counts.quotes, 0);
  assert.ok(noQuotes.hunks.every((hunk) => hunk.rule !== "quotes"));
  assert.ok(noQuotes.counts["fullwidth-punctuation"] > 0);
  assert.ok(noQuotes.counts.ellipsis > 0);

  // Only the disabled rule's hunks disappear; every other hunk is identical.
  const kept = full.hunks.filter((hunk) => hunk.rule !== "quotes");
  assert.deepEqual(
    noQuotes.hunks.map(({ rule, start, end, before, after }) => ({ rule, start, end, before, after })),
    kept.map(({ rule, start, end, before, after }) => ({ rule, start, end, before, after })),
  );
});

test("hunks carry original offsets and applying a subset leaves unselected spans untouched", () => {
  const markdown = "我用AI写文章...真好";
  const report = normalizeTypography(markdown);
  for (const hunk of report.hunks) {
    assert.equal(markdown.slice(hunk.start, hunk.end), hunk.before);
    assert.equal(hunk.after !== hunk.before, true);
    assert.ok(["insert", "replace", "delete"].includes(hunk.kind));
  }
  const all = applyTypographyHunks(
    markdown,
    report.hunks,
    report.hunks.map((hunk) => hunk.id),
  );
  assert.equal(all, report.after);

  const ellipsis = report.hunks.filter((hunk) => hunk.rule === "ellipsis");
  assert.equal(ellipsis.length, 1);
  const subset = applyTypographyHunks(markdown, report.hunks, [ellipsis[0]!.id]);
  assert.equal(subset, "我用AI写文章……真好");
  assert.ok(subset.includes("我用AI写文章"), "unselected spacing spans must stay untouched");

  // A stale base or an out-of-range hunk is rejected instead of silently applied.
  assert.throws(() => applyTypographyHunks("我用AI写文章……真好", report.hunks, [ellipsis[0]!.id]));
  const outside: TypographyHunk = {
    id: "typo-x",
    rule: "ellipsis",
    kind: "replace",
    start: markdown.length + 1,
    end: markdown.length + 2,
    before: "x",
    after: "y",
  };
  assert.throws(() => applyTypographyHunks(markdown, [outside], ["typo-x"]));
});

test("rule ids are validated against the registry", () => {
  assert.equal(TYPOGRAPHY_RULES.length, 6);
  for (const rule of TYPOGRAPHY_RULES) {
    assert.equal(isTypographyRuleId(rule.id), true);
    assert.equal(DEFAULT_TYPOGRAPHY_RULES[rule.id], true);
  }
  for (const bad of ["nope", "", 42, null, undefined]) assert.equal(isTypographyRuleId(bad), false);

  const mask = buildProtectedMask("`code` 正文");
  assert.equal(mask[0], true);
  assert.equal(mask[mask.length - 1], false);
});

test("studio:typography-check reports hunks and a paragraph preview without mutating the draft", async () => {
  const original = "# 原始标题\n\n我用AI写文章...";
  const harness = await makeStudioHarness({ draftMarkdown: original, draftTitle: "原始标题" });
  const pushesBefore = harness.pushes.length;

  const byMarkdown = expectOk<StudioTypographyCheckResponse>(
    await harness.handlers["studio:typography-check"]({ markdown: "我用AI写文章..." }),
  );
  assert.equal(byMarkdown.before, "我用AI写文章...");
  assert.equal(byMarkdown.after, "我用 AI 写文章……");
  assert.ok(byMarkdown.hunks.some((hunk) => hunk.rule === "cjk-latin-spacing" && hunk.kind === "insert"));
  assert.ok(byMarkdown.hunks.some((hunk) => hunk.rule === "ellipsis"));
  assert.deepEqual(byMarkdown.rules.map((rule) => rule.id), TYPOGRAPHY_RULES.map((rule) => rule.id));
  assert.equal(byMarkdown.paragraphHunks.length, 1, "only the changed paragraph is previewed");

  const byDraft = expectOk<StudioTypographyCheckResponse>(
    await harness.handlers["studio:typography-check"]({ draftId: harness.draftId }),
  );
  assert.equal(byDraft.after, "# 原始标题\n\n我用 AI 写文章……");

  const disabled = expectOk<StudioTypographyCheckResponse>(
    await harness.handlers["studio:typography-check"]({
      markdown: "你好,世界...",
      enabled: { "fullwidth-punctuation": false },
    }),
  );
  assert.equal(disabled.after, "你好,世界……");
  assert.equal(disabled.counts["fullwidth-punctuation"], 0);

  const malformed: unknown[] = [
    {},
    { draftId: harness.draftId, markdown: original },
    { markdown: 42 },
    { markdown: "x", enabled: "nope" },
    { markdown: "x", enabled: { "not-a-rule": true } },
    null,
  ];
  for (const payload of malformed) {
    assert.equal(
      expectError(await harness.handlers["studio:typography-check"](payload)).code,
      "INVALID_PAYLOAD",
    );
  }
  assert.equal(
    expectError(await harness.handlers["studio:typography-check"]({ draftId: "missing" })).code,
    "DRAFT_NOT_FOUND",
  );

  assert.equal((await harness.runtime.getDraft(harness.draftId)).markdown, original);
  assert.equal(harness.pushes.length, pushesBefore);
});

test("studio:typography-apply saves only the accepted hunks through the save funnel", async () => {
  const original = "# 原始标题\n\n我用AI写文章...";
  let scheduleCalls = 0;
  const harness = await makeStudioHarness({
    draftMarkdown: original,
    draftTitle: "原始标题",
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

  const check = expectOk<StudioTypographyCheckResponse>(
    await harness.handlers["studio:typography-check"]({ draftId: harness.draftId }),
  );
  const accepted = check.hunks.filter((hunk) => hunk.rule !== "ellipsis").map((hunk) => hunk.id);
  assert.ok(accepted.length > 0);

  const applied = expectOk<StudioTypographyApplyResponse>(
    await harness.handlers["studio:typography-apply"]({
      draftId: harness.draftId,
      markdown: original,
      acceptedHunkIds: accepted,
    }),
  );
  const expected = applyTypographyHunks(original, check.hunks, accepted);
  assert.equal(applied.applied, accepted.length);
  assert.equal(applied.content, expected);
  assert.ok(expected.includes("……") === false, "rejected ellipsis hunk must not apply");
  assert.equal((await harness.runtime.getDraft(harness.draftId)).markdown, expected);

  const history = expectOk<{ versions: { source: string }[] }>(
    await harness.handlers["studio:history-list"]({ draftId: harness.draftId }),
  );
  assert.ok(history.versions.some((version) => version.source === "manual-save"));

  const invalid: unknown[] = [
    {},
    { draftId: harness.draftId, markdown: original },
    { draftId: harness.draftId, markdown: 42, acceptedHunkIds: [] },
    { draftId: harness.draftId, markdown: original, acceptedHunkIds: "typo-1" },
    { draftId: harness.draftId, markdown: original, acceptedHunkIds: ["missing"] },
    { draftId: harness.draftId, markdown: original, acceptedHunkIds: [], enabled: { nope: true } },
    null,
  ];
  for (const payload of invalid) {
    assert.equal(
      expectError(await harness.handlers["studio:typography-apply"](payload)).code,
      "INVALID_PAYLOAD",
    );
  }
  assert.equal(
    expectError(
      await harness.handlers["studio:typography-apply"]({
        draftId: "missing",
        markdown: original,
        acceptedHunkIds: [],
      }),
    ).code,
    "DRAFT_NOT_FOUND",
  );

  // An empty selection is a no-op and never saves.
  const noop = expectOk<StudioTypographyApplyResponse>(
    await harness.handlers["studio:typography-apply"]({
      draftId: harness.draftId,
      markdown: expected,
      acceptedHunkIds: [],
    }),
  );
  assert.equal(noop.applied, 0);
  assert.equal(noop.content, expected);

  assert.equal(harness.pushes.length, pushesBefore, "typography apply must never push");
  assert.equal(scheduleCalls, 0, "typography apply must never touch the schedule");
});
