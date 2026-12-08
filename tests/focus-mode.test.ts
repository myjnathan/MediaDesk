import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  splitFocusSegments,
  type FocusSegment,
} from "../apps/desktop/src/renderer-react/domain/focus-mode.ts";

function rebuilt(markdown: string, segments: FocusSegment[]): string {
  return segments.map((segment) => markdown.slice(segment.start, segment.end)).join("");
}

function assertPartition(markdown: string, segments: FocusSegment[]): void {
  assert.equal(rebuilt(markdown, segments), markdown, "segments must rebuild the input byte for byte");
  for (let index = 0; index < segments.length; index += 1) {
    const segment = segments[index] as FocusSegment;
    assert.ok(segment.start <= segment.end, "segment range must be ordered");
    if (index > 0) {
      assert.equal(
        (segments[index - 1] as FocusSegment).end,
        segment.start,
        "segments must be contiguous",
      );
    }
  }
  assert.equal(
    segments.filter((segment) => segment.active).length,
    1,
    "exactly one segment is active",
  );
}

test("sentence mode partitions the text and follows the caret's terminator", () => {
  const markdown = "第一句话。第二句话。第三句话。";
  const caret = markdown.indexOf("第二") + 1;
  const split = splitFocusSegments(markdown, caret, "sentence");
  assertPartition(markdown, split.segments);
  const active = split.active as FocusSegment;
  assert.equal(markdown.slice(active.start, active.end), "第二句话。");
  assert.ok(active.start <= caret && caret <= active.end, "the caret sits inside the active sentence");
  const activeIndex = split.segments.indexOf(active);
  assert.equal(activeIndex, 1, "a middle sentence leaves a dim segment on each side");

  // A caret exactly on the first terminator belongs to the following sentence.
  const onTerminator = splitFocusSegments(markdown, markdown.indexOf("。"), "sentence");
  assertPartition(markdown, onTerminator.segments);
  const following = onTerminator.active as FocusSegment;
  assert.equal(markdown.slice(following.start, following.end), "第二句话。");
});

test("sentence mode terminates at a blank line and returns active=null for empty text", () => {
  const markdown = "一句。\n\n下一段。";
  const first = splitFocusSegments(markdown, 0, "sentence");
  assertPartition(markdown, first.segments);
  assert.equal(markdown.slice((first.active as FocusSegment).start, (first.active as FocusSegment).end), "一句。");

  const second = splitFocusSegments(markdown, markdown.indexOf("下一段"), "sentence");
  assertPartition(markdown, second.segments);
  assert.equal(
    markdown.slice((second.active as FocusSegment).start, (second.active as FocusSegment).end),
    "下一段。",
  );

  const empty = splitFocusSegments("", 0, "sentence");
  assert.equal(empty.active, null);
  assert.deepEqual(empty.segments, []);
});

test("paragraph mode returns the whole block and never splits inside a fenced code block", () => {
  const markdown = [
    "第一段文字。",
    "",
    "第二段文字。",
    "",
    "```ts",
    "const a = 1;",
    "",
    "const b = 2;",
    "```",
    "",
    "收尾。",
  ].join("\n");

  const paragraph = splitFocusSegments(markdown, markdown.indexOf("第二段") + 1, "paragraph");
  assertPartition(markdown, paragraph.segments);
  assert.equal(
    markdown.slice((paragraph.active as FocusSegment).start, (paragraph.active as FocusSegment).end),
    "第二段文字。",
  );

  const fence = splitFocusSegments(markdown, markdown.indexOf("const b"), "paragraph");
  assertPartition(markdown, fence.segments);
  const fenceActive = markdown.slice(
    (fence.active as FocusSegment).start,
    (fence.active as FocusSegment).end,
  );
  assert.ok(fenceActive.startsWith("```ts"), `fence block starts at the opening fence: ${fenceActive}`);
  assert.ok(fenceActive.includes("const a = 1;"), "blank line inside the fence stays in the block");
  assert.ok(fenceActive.includes("const b = 2;"));
  assert.ok(fenceActive.endsWith("```"), "fence block ends at the closing fence");
});

test("off mode returns a single undimmed segment covering the text", () => {
  const markdown = "任意正文。\n\n第二段。";
  const split = splitFocusSegments(markdown, 3, "off");
  assert.equal(split.segments.length, 1);
  const only = split.segments[0] as FocusSegment;
  assert.deepEqual(only, { start: 0, end: markdown.length, active: true });
  assert.equal(split.active, only);
});

test("focus-mode styles resolve only from design tokens with no literal hex/rgb", () => {
  const css = readFileSync(
    new URL("../apps/desktop/src/renderer-react/styles/focus-mode.css", import.meta.url),
    "utf8",
  );
  assert.doesNotMatch(css, /#[0-9a-fA-F]{3,8}\b/, "no literal hex colours");
  assert.doesNotMatch(css, /\brgba?\s*\(/i, "no literal rgb colours");
  assert.match(css, /\.focus-active/);
  assert.match(css, /\.focus-dim/);
  assert.match(css, /var\(--text-primary\)/);
  assert.match(css, /var\(--text-muted\)/);
});

test("focus-mode domain stays pure: no fetch, electron or node imports", () => {
  const source = readFileSync(
    new URL("../apps/desktop/src/renderer-react/domain/focus-mode.ts", import.meta.url),
    "utf8",
  );
  assert.doesNotMatch(source, /\bfetch\s*\(/);
  assert.doesNotMatch(source, /from\s+["']electron["']/);
  assert.doesNotMatch(source, /from\s+["']node:/);
});
