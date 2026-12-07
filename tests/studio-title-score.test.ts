import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import {
  analyzeTitle,
  TITLE_IDEAL_MAX_UNITS,
  TITLE_MAX_CHARS,
  weightedTitleLength,
} from "../packages/core/src/studio/title-score.ts";
import type { StudioTitleScoreResponse } from "../apps/desktop/src/shared/ipc-contract.ts";
import { expectError, expectOk } from "./helpers/ipc-base-harness.ts";
import { makeStudioHarness } from "./helpers/ipc-studio-harness.ts";

function reportOf(title: string) {
  const result = analyzeTitle(title);
  if (!result.ok) assert.fail(`expected a report for ${JSON.stringify(title)}: ${result.message}`);
  return result.report;
}

test("analyzeTitle is deterministic and rewards concrete, curiosity-driven titles", () => {
  const good = reportOf("3个习惯，让你每天多睡1小时？");
  const bland = reportOf("关于睡眠");
  assert.ok(good.score > bland.score, `expected ${good.score} > ${bland.score}`);

  // Repeated runs return deeply equal output with stable suggestion ordering.
  assert.deepEqual(analyzeTitle("3个习惯，让你每天多睡1小时？"), analyzeTitle("3个习惯，让你每天多睡1小时？"));
  assert.deepEqual(good, reportOf("3个习惯，让你每天多睡1小时？"));

  assert.deepEqual(
    good.dimensions.map((dimension) => dimension.key),
    ["length", "numbers", "hook", "frontLoad", "clarity", "safety"],
  );
  assert.equal(good.dimensions.reduce((sum, dimension) => sum + dimension.max, 0), 100);

  // The score clamps to 0..100 for every shape of title.
  const samples = [
    "震惊！速看！！！",
    "关于睡眠",
    "3个习惯，让你每天多睡1小时？",
    "这是一个非常非常长的标题".repeat(3),
  ];
  for (const sample of samples) {
    const score = reportOf(sample).score;
    assert.ok(score >= 0 && score <= 100, `out of range: ${score}`);
  }
});

test("analyzeTitle reads no wall clock, randomness or network", () => {
  const source = fs.readFileSync(
    new URL("../packages/core/src/studio/title-score.ts", import.meta.url),
    "utf8",
  );
  for (const banned of ["Math.random", "Date.now", "new Date", "fetch(", "node:http", "node:net"]) {
    assert.ok(!source.includes(banned), `unexpected ${banned} in title-score source`);
  }
});

test("clickbait, punctuation and over-length rules fire with exact matched spans", () => {
  const clickable = "震惊！速看这个秘密";
  const clickReport = reportOf(clickable);
  assert.ok(clickReport.findings.some((finding) => finding.code === "TITLE_CLICKBAIT" && finding.term === "震惊"));
  assert.ok(clickReport.findings.some((finding) => finding.code === "TITLE_CLICKBAIT" && finding.term === "速看"));

  for (const title of ["太夸张了!!!", "真的吗？？"]) {
    const finding = reportOf(title).findings.find((item) => item.code === "TITLE_PUNCT_ABUSE");
    assert.ok(finding, `no TITLE_PUNCT_ABUSE for ${title}`);
    assert.equal(title.slice(finding.start, finding.end), finding.term);
  }

  const longTitle = "这是一个非常非常长的标题".repeat(3) + "，需要缩短";
  assert.ok(weightedTitleLength(longTitle) > TITLE_IDEAL_MAX_UNITS);
  const long = reportOf(longTitle);
  const tooLong = long.findings.find((finding) => finding.code === "TITLE_TOO_LONG");
  assert.ok(tooLong);
  assert.equal(longTitle.slice(tooLong.start, tooLong.end), tooLong.term);
  assert.ok(long.suggestions.some((suggestion) => suggestion.id === "SHORTEN" && suggestion.text === "缩短到 20 字内"));

  // Findings are sorted ascending by start offset.
  const starts = long.findings.map((finding) => finding.start);
  assert.deepEqual(starts, [...starts].sort((a, b) => a - b));
});

test("a title without digits yields the 加入具体数字 hint, and adding a number drops it", () => {
  const bland = reportOf("关于睡眠");
  assert.ok(bland.suggestions.some((suggestion) => suggestion.id === "ADD_NUMBERS" && suggestion.text === "加入具体数字"));
  const concrete = reportOf("3个习惯，让你每天多睡1小时？");
  assert.ok(!concrete.suggestions.some((suggestion) => suggestion.id === "ADD_NUMBERS"));
});

test("malformed titles return a structured TITLE_INVALID_PAYLOAD", () => {
  const cases: unknown[] = [42, null, undefined, {}, [], "", "   ", "\n\t ", "a".repeat(TITLE_MAX_CHARS + 1)];
  for (const value of cases) {
    const result = analyzeTitle(value);
    assert.equal(result.ok, false, `expected failure for ${String(value)}`);
    if (result.ok) assert.fail("expected failure");
    assert.equal(result.code, "TITLE_INVALID_PAYLOAD");
    assert.ok(result.message.length > 0);
  }
});

test("studio:title-score validates payloads and never mutates the draft or pushes", async () => {
  const original = "# 原始标题\n\n原始正文";
  const harness = await makeStudioHarness({ draftMarkdown: original, draftTitle: "关于睡眠" });
  const pushesBefore = harness.pushes.length;

  const valid = expectOk<StudioTitleScoreResponse>(
    await harness.handlers["studio:title-score"]({ title: "3个习惯，让你每天多睡1小时？" }),
  );
  assert.ok(valid.score > 0);
  assert.deepEqual(valid.findings, []);

  const malformed: unknown[] = [
    {},
    { title: 42 },
    { title: "   " },
    { title: "a".repeat(TITLE_MAX_CHARS + 1) },
    "nope",
    null,
  ];
  for (const payload of malformed) {
    assert.equal(
      expectError(await harness.handlers["studio:title-score"](payload)).code,
      "INVALID_PAYLOAD",
    );
  }

  assert.equal((await harness.runtime.getDraft(harness.draftId)).markdown, original);
  assert.equal(harness.pushes.length, pushesBefore);
});
