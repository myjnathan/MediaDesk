import assert from "node:assert/strict";
import test from "node:test";
import { runGuardrail } from "../packages/core/src/studio/guardrail.ts";
import { parseMarkdown, plainText } from "../packages/core/src/studio/markdown.ts";
import {
  LONG_SENTENCE_THRESHOLD,
  runStyleCheck,
} from "../packages/core/src/studio/style-check.ts";
import type { StudioStyleCheckResponse } from "../apps/desktop/src/shared/ipc-contract.ts";
import { expectError, expectOk } from "./helpers/ipc-base-harness.ts";
import { makeStudioHarness } from "./helpers/ipc-studio-harness.ts";

const TERM_CODES = new Set(["CLICHE", "FILLER", "REDUNDANT_COLLOCATION"]);

test("runStyleCheck reports prose clichés and fillers with exact offsets, ignoring code/URLs/images", () => {
  const markdown = [
    "# 标题",
    "",
    "众所周知，其实这个方案再次重申了要点。",
    "",
    "```js",
    "众所周知 其实 基本上 再次重申",
    "```",
    "",
    "行内 `众所周知` 代码与 https://example.com/其实 链接，还有 ![众所周知](https://example.com/a.png) 图片。",
  ].join("\n");

  const report = runStyleCheck(markdown);
  const codes = new Set(report.findings.map((finding) => finding.code));
  assert.ok(codes.has("CLICHE"));
  assert.ok(codes.has("FILLER"));
  assert.ok(codes.has("REDUNDANT_COLLOCATION"));

  for (const finding of report.findings) {
    if (!TERM_CODES.has(finding.code)) continue;
    assert.equal(markdown.slice(finding.start, finding.end), finding.term);
  }

  // Only the prose occurrence survives; code/URL/image occurrences are masked.
  const cliches = report.findings.filter((finding) => finding.code === "CLICHE");
  assert.equal(cliches.length, 1);
  assert.equal(cliches[0]!.term, "众所周知");
  assert.equal(cliches[0]!.start, markdown.indexOf("众所周知"));

  // Findings are sorted ascending by start offset.
  const starts = report.findings.map((finding) => finding.start);
  assert.deepEqual(starts, [...starts].sort((a, b) => a - b));
});

test("runStyleCheck ignores terms inside fenced code, inline code, URLs and image alt text", () => {
  const cases = [
    "```\n众所周知\n```",
    "行内 `众所周知` 代码",
    "链接 https://example.com/众所周知 结束",
    "图片 ![众所周知](https://example.com/x.png) 结束",
  ];
  for (const markdown of cases) {
    const report = runStyleCheck(markdown);
    assert.equal(
      report.findings.filter((finding) => finding.term === "众所周知").length,
      0,
      `unexpected cliché in: ${markdown}`,
    );
  }
});

test("runStyleCheck applies documented long-sentence and repeated-opener thresholds deterministically", () => {
  const short = "这是一句很短的话。";
  const long =
    "这是一个非常长的句子，" + "它包含了许多许多的细节内容，".repeat(5) + "直到最后才结束。";
  assert.ok([...long.replace(/\s+/g, "")].length > LONG_SENTENCE_THRESHOLD);

  assert.equal(
    runStyleCheck(short).findings.filter((finding) => finding.code === "LONG_SENTENCE").length,
    0,
  );
  assert.equal(
    runStyleCheck(long).findings.filter((finding) => finding.code === "LONG_SENTENCE").length,
    1,
  );

  const openers = "首先我们来看甲。首先我们来看乙。首先我们来看丙。首先我们来看丁。";
  const openerReport = runStyleCheck(openers);
  assert.ok(openerReport.findings.some((finding) => finding.code === "REPEATED_OPENER"));

  // Deterministic: the same input yields a deeply equal report.
  assert.deepEqual(runStyleCheck(openers), openerReport);

  const { stats } = openerReport;
  assert.equal(stats.sentences, 4);
  assert.equal(stats.longSentences, 0);
  assert.equal(stats.longSentenceRatio, 0);
  assert.ok(stats.characters > 0);
  assert.ok(Math.abs(stats.averageSentenceLength - stats.characters / stats.sentences) < 1e-9);

  // Style analysis never mutates guardrail or plainText results.
  const guardrailBefore = runGuardrail({ markdown: openers, platform: "wechat-mp" });
  const proseBefore = plainText(parseMarkdown(openers));
  runStyleCheck(openers);
  assert.deepEqual(runGuardrail({ markdown: openers, platform: "wechat-mp" }), guardrailBefore);
  assert.equal(plainText(parseMarkdown(openers)), proseBefore);
});

test("studio:style-check accepts draftId or markdown and rejects malformed payloads without side effects", async () => {
  const original = "# 标题\n\n众所周知，其实很好。";
  const harness = await makeStudioHarness({ draftMarkdown: original });
  const pushesBefore = harness.pushes.length;

  const byDraft = expectOk<StudioStyleCheckResponse>(
    await harness.handlers["studio:style-check"]({ draftId: harness.draftId }),
  );
  assert.ok(byDraft.findings.some((finding) => finding.code === "CLICHE"));
  assert.ok(byDraft.stats.sentences >= 1);

  const byMarkdown = expectOk<StudioStyleCheckResponse>(
    await harness.handlers["studio:style-check"]({ markdown: "众所周知，基本上如此。" }),
  );
  assert.ok(byMarkdown.findings.some((finding) => finding.code === "FILLER"));

  const malformed: unknown[] = [
    {},
    { draftId: harness.draftId, markdown: "x" },
    { markdown: 42 },
    "nope",
    null,
  ];
  for (const payload of malformed) {
    assert.equal(
      expectError(await harness.handlers["studio:style-check"](payload)).code,
      "INVALID_PAYLOAD",
    );
  }

  assert.equal((await harness.runtime.getDraft(harness.draftId)).markdown, original);
  assert.equal(harness.pushes.length, pushesBefore);
});
