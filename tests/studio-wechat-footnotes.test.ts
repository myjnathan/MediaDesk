import assert from "node:assert/strict";
import test from "node:test";
import { compileWechatHtml } from "../packages/core/src/studio/wechat-theme.ts";
import {
  appendFootnoteListText,
  createFootnoteState,
  isWechatArticleUrl,
  renderCompiledInlineWithFootnotes,
} from "../packages/core/src/studio/wechat-footnotes.ts";
import { parseMarkdown, plainText } from "../packages/core/src/studio/markdown.ts";
import { runGuardrail } from "../packages/core/src/studio/guardrail.ts";
import type { TokenMap } from "../packages/core/src/studio/tokens.ts";
import type { StudioCopyWechatResponse, StudioWechatRenderResponse } from "../apps/desktop/src/shared/ipc-contract.ts";
import { expectError, expectOk } from "./helpers/ipc-base-harness.ts";
import { makeStudioHarness } from "./helpers/ipc-studio-harness.ts";

const TOKENS: TokenMap = {
  "--studio-bg": "#ffffff",
  "--studio-fg": "#1d1d1f",
  "--studio-muted": "#6e6e73",
  "--studio-accent": "#0095ff",
  "--studio-rule": "#d2d2d7",
  "--studio-quote-bg": "#f5f5f7",
  "--studio-code-bg": "#f2f2f7",
  "--studio-title": "#1d1d1f",
};

function compile(markdown: string, footnotes: boolean) {
  return compileWechatHtml({ markdown, theme: "apple", tokens: TOKENS, footnotes });
}

const EXTERNAL_MARKDOWN = [
  "[示例一](https://example.com/a) 与 [示例二](https://example.com/b) 然后 [示例一再现](https://example.com/a)。",
  "",
  "公众号 [站内文章](https://mp.weixin.qq.com/s/abc)。",
].join("\n");

test("external links become superscript refs in first-appearance order and reuse numbers", () => {
  const result = compile(EXTERNAL_MARKDOWN, true);
  assert.equal(result.footnotes.length, 2);
  assert.deepEqual(
    result.footnotes.map((entry) => ({ number: entry.number, url: entry.url })),
    [
      { number: 1, url: "https://example.com/a" },
      { number: 2, url: "https://example.com/b" },
    ],
  );
  assert.equal((result.html.match(/<sup class="wechat-footnote-ref"/g) ?? []).length, 3);
  const firstOne = result.html.indexOf('class="wechat-footnote-ref" data-footnote="1"');
  const firstTwo = result.html.indexOf('class="wechat-footnote-ref" data-footnote="2"');
  assert.ok(firstOne >= 0 && firstTwo > firstOne, "refs are numbered in first-appearance order");
  assert.ok(result.html.includes(">[1]</sup>"));
  assert.ok(result.html.includes(">[2]</sup>"));
  assert.equal((result.html.match(/class="wechat-footnote-item"/g) ?? []).length, 2);
  assert.ok(result.html.includes("引用链接"));
  assert.ok(result.html.includes('data-footnote-count="2"'));
});

test("mp.weixin.qq.com links stay clickable anchors instead of footnotes", () => {
  const result = compile(EXTERNAL_MARKDOWN, true);
  assert.ok(
    result.html.includes(
      '<a href="https://mp.weixin.qq.com/s/abc" rel="noopener noreferrer"',
    ),
  );
  assert.ok(result.html.includes(">站内文章</a>"));
  assert.ok(!result.footnotes.some((entry) => isWechatArticleUrl(entry.url)));
  assert.equal(isWechatArticleUrl("https://mp.weixin.qq.com/s/abc"), true);
  assert.equal(isWechatArticleUrl("https://example.com/a"), false);
  assert.equal(isWechatArticleUrl("not a url"), false);
});

const SAFETY_MARKDOWN = [
  "行内 `https://code.example/inline` 保持。",
  "",
  "```js",
  'const u = "https://code.example/fenced";',
  "```",
  "",
  "![图](https://img.example/pic.png)",
  "",
  "裸链接 https://bare.example/path 也会转换。",
  "",
  "恶意 [<script>alert(1)</script>](https://evil.example/x) 标签。",
].join("\n");

test("code, fenced blocks and images stay untouched while bare URLs convert", () => {
  const result = compile(SAFETY_MARKDOWN, true);
  const urls = result.footnotes.map((entry) => entry.url);
  assert.ok(!urls.includes("https://code.example/inline"), "inline code must not be footnoted");
  assert.ok(!urls.includes("https://code.example/fenced"), "fenced code must not be footnoted");
  assert.ok(!urls.includes("https://img.example/pic.png"), "image sources must not be footnoted");
  assert.ok(urls.includes("https://bare.example/path"), "bare URLs are converted");
  assert.ok(result.html.includes("https://code.example/inline"));
  assert.ok(result.html.includes("<img src=\"https://img.example/pic.png\" alt=\"图\""));
});

test("labels and URLs are HTML-escaped so a hostile label cannot inject tags", () => {
  const result = compile(SAFETY_MARKDOWN, true);
  assert.ok(!result.html.includes("<script>"));
  assert.ok(result.html.includes("&lt;script&gt;alert(1)&lt;/script&gt;"));
  const evil = result.footnotes.find((entry) => entry.url === "https://evil.example/x");
  assert.ok(evil !== undefined);
  assert.ok(result.html.includes('href="https://evil.example/x"'));
});

test("turning footnotes off reproduces the pre-change output byte-for-byte", () => {
  const markdown = "见 [链接](https://example.com/x)";
  const off = compile(markdown, false);
  assert.equal(
    off.html,
    '<p style="color:#1d1d1f;font-size:16px;line-height:1.75;margin:0 0 16px;">见 <a href="https://example.com/x" rel="noopener noreferrer" style="color:#0095ff;text-decoration:underline;">链接</a></p>',
  );
  assert.ok(!off.html.includes("wechat-footnote"));
  assert.ok(!off.html.includes("引用链接"));
  assert.deepEqual(off.footnotes, []);
  assert.equal(off.text, plainText(parseMarkdown(markdown)));
});

test("repeated compiles are byte-identical with footnotes on and off", () => {
  const onFirst = compile(EXTERNAL_MARKDOWN, true);
  const onSecond = compile(EXTERNAL_MARKDOWN, true);
  assert.equal(onFirst.html, onSecond.html);
  assert.deepEqual(onFirst.footnotes, onSecond.footnotes);
  const offFirst = compile(EXTERNAL_MARKDOWN, false);
  const offSecond = compile(EXTERNAL_MARKDOWN, false);
  assert.equal(offFirst.html, offSecond.html);
});

test("guardrail findings are unchanged and the plain-text alternative ends with the list", () => {
  const on = compile(EXTERNAL_MARKDOWN, true);
  const off = compile(EXTERNAL_MARKDOWN, false);
  assert.deepEqual(on.warnings, off.warnings);
  assert.deepEqual(
    runGuardrail({ markdown: EXTERNAL_MARKDOWN, platform: "wechat-mp" }),
    runGuardrail({ markdown: EXTERNAL_MARKDOWN, platform: "wechat-mp" }),
  );
  assert.equal(on.text, appendFootnoteListText(off.text, on.footnotes));
  assert.ok(on.text.endsWith("引用链接\n[1] 示例一 (https://example.com/a)\n[2] 示例二 (https://example.com/b)"));
});

test("the inline renderer numbers a single run through shared state", () => {
  const state = createFootnoteState();
  const html = renderCompiledInlineWithFootnotes(
    "[A](https://a.example/x) [B](https://b.example/y) [A再来](https://a.example/x)",
    TOKENS,
    state,
  );
  assert.equal(state.entries.length, 2);
  assert.equal((html.match(/data-footnote="1"/g) ?? []).length, 2);
  assert.equal((html.match(/data-footnote="2"/g) ?? []).length, 1);
});

test("studio:wechat-theme round-trips the per-draft footnote toggle", async () => {
  const harness = await makeStudioHarness({ draftMarkdown: EXTERNAL_MARKDOWN });
  const on = expectOk<StudioWechatRenderResponse>(
    await harness.handlers["studio:wechat-theme"]({
      markdown: EXTERNAL_MARKDOWN,
      theme: "apple",
      footnotes: true,
    }),
  );
  assert.equal(on.footnotes.length, 2);
  assert.ok(on.html.includes("引用链接"));
  assert.ok(on.html.includes('class="wechat-footnote-ref"'));

  const off = expectOk<StudioWechatRenderResponse>(
    await harness.handlers["studio:wechat-theme"]({
      markdown: EXTERNAL_MARKDOWN,
      theme: "apple",
      footnotes: false,
    }),
  );
  assert.deepEqual(off.footnotes, []);
  assert.ok(!off.html.includes("wechat-footnote"));

  assert.equal(
    expectError(
      await harness.handlers["studio:wechat-theme"]({
        markdown: "正文",
        theme: "apple",
        footnotes: "yes",
      }),
    ).code,
    "INVALID_PAYLOAD",
  );
});

test("studio:copy-wechat writes the numbered list into the plain-text alternative", async () => {
  const calls: Array<{ text: string; html?: string }> = [];
  const harness = await makeStudioHarness({
    draftMarkdown: EXTERNAL_MARKDOWN,
    clipboard: { write: (data) => calls.push(data) },
  });
  const result = expectOk<StudioCopyWechatResponse>(
    await harness.handlers["studio:copy-wechat"]({
      markdown: EXTERNAL_MARKDOWN,
      theme: "apple",
      footnotes: true,
    }),
  );
  assert.equal(calls.length, 1);
  assert.equal(result.html, calls[0]!.html);
  assert.ok(calls[0]!.text.includes("引用链接"));
  assert.ok(calls[0]!.text.includes("[1] 示例一 (https://example.com/a)"));
  assert.ok(calls[0]!.html?.includes("引用链接"));
});
