import assert from "node:assert/strict";
import test from "node:test";
import {
  THREAD_LIMIT_BOUNDS,
  X_THREAD_DEFAULT_LIMIT,
  X_THREAD_LONG_FORM_LIMIT,
  composeThreadPlan,
  joinThreadPosts,
  splitThreadPosts,
  xWeightedLength,
  type ThreadPlan,
} from "../packages/core/src/studio/thread-split.ts";

// A post boundary may never fall between two ASCII word characters (a mid-word
// split). CJK glyphs are individual "words", so a boundary between them is fine.
const ASCII_WORD = /[A-Za-z0-9_]/;
function isAsciiWord(ch: string | undefined): boolean {
  return ch !== undefined && ASCII_WORD.test(ch);
}

function bodiesOf(plan: ThreadPlan): string[] {
  return plan.posts.map((post) => post.body);
}

const MIXED_SOURCE = [
  "# 标题：深入理解 TypeScript",
  "",
  "TypeScript 是 JavaScript 的超集，它增加了静态类型系统，让大型项目更易维护。",
  "",
  "下面是一段内联代码 `const x: number = 1;` 和一个链接 https://www.typescriptlang.org/docs/handbook/intro.html 。",
  "",
  "```ts",
  "const y = 2;",
  "```",
  "",
  "最后一段总结，强调类型安全与开发体验的平衡。",
].join("\n");

test("xWeightedLength counts ASCII, wide glyphs and links", () => {
  assert.equal(xWeightedLength("hello"), 5);
  assert.equal(xWeightedLength("你好"), 4);
  assert.equal(xWeightedLength("こんにちは"), 10);
  assert.equal(xWeightedLength("😀"), 2);
  assert.equal(xWeightedLength("　"), 2);
  assert.equal(xWeightedLength("https://example.com/very/long/url"), 23);
  assert.equal(xWeightedLength("a https://x.co b"), 1 + 1 + 23 + 1 + 1);
});

test("splitThreadPosts never splits protected spans or mid-word and stays within the limit", () => {
  const limit = 100;
  const result = splitThreadPosts(MIXED_SOURCE, { limit });
  assert.equal(result.ok, true);
  if (!result.ok) return;
  const plan = result.plan;

  assert.ok(plan.postCount > 1, "the mixed draft should span several posts");
  assert.equal(bodiesOf(plan).join(""), MIXED_SOURCE, "posts must reproduce the source exactly");

  for (const post of plan.posts) {
    assert.ok(
      post.xWeightedLength <= limit,
      `post ${post.index} weighted ${post.xWeightedLength} exceeds ${limit}`,
    );
    assert.equal(post.overflow, false);
    assert.equal(post.xWeightedLength, xWeightedLength(post.text));
    assert.equal(post.numbering, "");
  }

  for (const span of [
    "```ts\nconst y = 2;\n```",
    "`const x: number = 1;`",
    "https://www.typescriptlang.org/docs/handbook/intro.html",
  ]) {
    const holders = plan.posts.filter((post) => post.body.includes(span));
    assert.equal(holders.length, 1, `protected span must live in exactly one post: ${span}`);
  }

  let offset = 0;
  for (const post of plan.posts) {
    offset += post.body.length;
    if (offset > 0 && offset < MIXED_SOURCE.length) {
      assert.ok(
        !(isAsciiWord(MIXED_SOURCE[offset - 1]) && isAsciiWord(MIXED_SOURCE[offset])),
        `boundary ${offset} splits a word: ${JSON.stringify(MIXED_SOURCE.slice(offset - 4, offset + 4))}`,
      );
    }
  }
});

test("numbering prefixes are counted and the denominator equals the post count", () => {
  const source = "alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu";
  const limit = 30;
  const result = splitThreadPosts(source, { limit, numbering: true });
  assert.equal(result.ok, true);
  if (!result.ok) return;
  const plan = result.plan;

  assert.ok(plan.postCount > 1);
  assert.equal(plan.numbering, true);
  assert.equal(bodiesOf(plan).join(""), source);
  for (const post of plan.posts) {
    assert.equal(post.numbering, `${post.index + 1}/${plan.postCount}\n`);
    assert.equal(post.text, `${post.numbering}${post.body}`);
    assert.equal(post.position, post.index + 1);
    assert.ok(post.xWeightedLength <= limit, `post ${post.index} weighted ${post.xWeightedLength} > ${limit}`);
  }
  assert.equal(
    plan.totalWeighted,
    plan.posts.reduce((sum, post) => sum + post.xWeightedLength, 0),
  );
});

test("empty and under-limit sources pack deterministically into 0 or 1 post", () => {
  const empty = splitThreadPosts("   \n\t\n ");
  assert.equal(empty.ok, true);
  if (empty.ok) assert.equal(empty.plan.postCount, 0);

  const single = splitThreadPosts("a short post", { limit: X_THREAD_DEFAULT_LIMIT });
  assert.equal(single.ok, true);
  if (single.ok) {
    assert.equal(single.plan.postCount, 1);
    assert.equal(single.plan.posts[0]!.body, "a short post");
    assert.equal(single.plan.posts[0]!.overflow, false);
  }

  const source = "repeat me ".repeat(40);
  const first = splitThreadPosts(source, { limit: 50 });
  const second = splitThreadPosts(source, { limit: 50 });
  assert.deepEqual(first, second, "repeated runs must be byte-identical");
});

test("unrepresentable tokens fail with SINGLE_TOKEN_TOO_LONG and never throw", () => {
  const longUrl = `https://example.com/${"a".repeat(40)}`;
  const urlResult = splitThreadPosts(longUrl, { limit: 10 });
  assert.equal(urlResult.ok, false);
  if (!urlResult.ok) {
    assert.equal(urlResult.code, "SINGLE_TOKEN_TOO_LONG");
    assert.equal(typeof urlResult.offset, "number");
    assert.match(urlResult.message, /exceeds/);
  }

  const longWord = "x".repeat(50);
  const wordResult = splitThreadPosts(longWord, { limit: 20 });
  assert.equal(wordResult.ok, false);
  if (!wordResult.ok) assert.equal(wordResult.code, "SINGLE_TOKEN_TOO_LONG");

  assert.doesNotThrow(() => splitThreadPosts(longWord, { limit: 1 }));
});

test("wide glyphs count as two and links as 23 when packing", () => {
  const han = "类型".repeat(10);
  const result = splitThreadPosts(han, { limit: 20 });
  assert.equal(result.ok, true);
  if (!result.ok) return;
  for (const post of result.plan.posts) {
    assert.equal(post.xWeightedLength, 2 * [...post.body].length);
    assert.ok(post.xWeightedLength <= 20);
  }
  assert.equal(bodiesOf(result.plan).join(""), han);
});

test("joinThreadPosts joins posts with a blank line", () => {
  const plan = composeThreadPlan(["a", "b", "c"], { limit: 280, numbering: false });
  assert.equal(joinThreadPosts(plan), "a\n\nb\n\nc");
});

test("composeThreadPlan derives positions, remaining and overflow", () => {
  const plan = composeThreadPlan(["hello", "x".repeat(300)], { limit: 280, numbering: false });
  assert.equal(plan.postCount, 2);
  assert.equal(plan.posts[0]!.position, 1);
  assert.equal(plan.posts[0]!.remaining, 280 - 5);
  assert.equal(plan.posts[0]!.overflow, false);
  assert.equal(plan.posts[1]!.overflow, true);
  assert.ok(plan.posts[1]!.remaining < 0);
});

test("splitThreadPosts breaks at the highest-level boundary that fits", () => {
  // Two complete paragraphs whose combined weight exceeds the limit, but each
  // fits on its own. The split must land on the paragraph break, not at the last
  // word that happens to fit inside the first paragraph's overflow.
  const source = [
    "Alpha beta gamma delta epsilon zeta eta theta iota kappa.",
    "",
    "Lambda mu nu xi omicron pi rho sigma tau upsilon phi.",
  ].join("\n");
  const limit = 60;
  const result = splitThreadPosts(source, { limit });
  assert.equal(result.ok, true);
  if (!result.ok) return;

  assert.equal(bodiesOf(result.plan).join(""), source);
  assert.ok(result.plan.postCount >= 2);
  // The first post ends exactly at the paragraph break (the newline run that
  // separates the two paragraphs lives between the posts, folded to the first).
  assert.ok(
    result.plan.posts[0]!.body.endsWith("\n\n"),
    `expected a paragraph break, got ${JSON.stringify(result.plan.posts[0]!.body)}`,
  );
  assert.ok(
    result.plan.posts[1]!.body.startsWith("Lambda"),
    `expected the second paragraph to start the next post, got ${JSON.stringify(result.plan.posts[1]!.body)}`,
  );
});

test("limit bounds and defaults are exported", () => {
  assert.equal(X_THREAD_DEFAULT_LIMIT, 280);
  assert.equal(X_THREAD_LONG_FORM_LIMIT, 25_000);
  assert.deepEqual(THREAD_LIMIT_BOUNDS, { min: 1, max: 25_000 });
});
