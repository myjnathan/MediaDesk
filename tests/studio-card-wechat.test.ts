import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  countChars,
  parseMarkdown,
  plainText,
  renderInlineHtml,
} from "../packages/core/src/studio/markdown.ts";
import {
  parseDesignTokens,
  resolveStudioTheme,
  STUDIO_TOKEN_NAMES,
} from "../packages/core/src/studio/tokens.ts";
import {
  CARD_HEIGHT,
  CARD_WIDTH,
  buildCardPages,
  renderCardHtmlPages,
  renderCardPageHtml,
} from "../packages/core/src/studio/card-renderer.ts";
import { renderWechatHtml } from "../packages/core/src/studio/wechat-theme.ts";
import {
  LINK_POLICY,
  PLATFORM_LIMITS,
  SENSITIVE_TERMS,
  runGuardrail,
} from "../packages/core/src/studio/guardrail.ts";
import * as draftFirst from "../packages/core/src/studio/draft-first.ts";
import {
  buildEditPrompt,
  buildStyleSection,
  createEditSessionStore,
  createUndoStack,
} from "../packages/core/src/studio/index.ts";
import {
  DRAFT_TARGETS,
  StudioError,
  pushToDrafts,
  type DraftPushInput,
  type DraftPushTransport,
} from "../packages/core/src/studio/draft-first.ts";

const STUDIO_CSS = `
  :root {
    --brand-blue: #0095ff;
    --surface-card: #ffffff;
    --graphite-900: #1d1d1f;
    --graphite-500: #6e6e73;
    --graphite-100: #e5e5ea;
    --graphite-50: #f5f5f7;
  }
  .studio-theme-apple {
    --studio-bg: var(--surface-card);
    --studio-fg: var(--graphite-900);
    --studio-muted: var(--graphite-500);
    --studio-accent: var(--brand-blue);
    --studio-rule: var(--graphite-100);
    --studio-quote-bg: var(--graphite-50);
    --studio-code-bg: var(--graphite-50);
    --studio-title: var(--graphite-900);
  }
  .studio-theme-paper {
    --studio-bg: #faf6ee;
    --studio-fg: #2b2620;
    --studio-muted: #8a7a5f;
    --studio-accent: #b08d57;
    --studio-rule: #e8dcc8;
    --studio-quote-bg: #f3ecdc;
    --studio-code-bg: #f3ecdc;
    --studio-title: #2b2620;
  }
  .studio-theme-ink {
    --studio-bg: #101318;
    --studio-fg: #f2f3f5;
    --studio-muted: #9aa4b2;
    --studio-accent: #4da3ff;
    --studio-rule: #2a313c;
    --studio-quote-bg: #1a2029;
    --studio-code-bg: #1a2029;
    --studio-title: #ffffff;
  }
`;

function themeTokens(theme: "apple" | "paper" | "ink") {
  return resolveStudioTheme(parseDesignTokens(STUDIO_CSS), theme);
}

// --- Task 2: Xiaohongshu 3:4 card rendering -----------------------------------

test("buildCardPages paginates by the documented weight rules and keeps 3:4 pages", () => {
  const markdown = [
    "# 标题",
    "",
    "a".repeat(200),
    "",
    "---",
    "",
    "## 第二",
    "",
    "b".repeat(200),
  ].join("\n");
  const pages = buildCardPages({ markdown, title: "卡片标题" });
  assert.equal(pages.length, 3);
  assert.equal(pages[0]!.kind, "cover");
  assert.deepEqual(
    pages[1]!.blocks.map((block) => block.type),
    ["heading", "paragraph", "divider", "heading"],
  );
  assert.deepEqual(
    pages[2]!.blocks.map((block) => block.type),
    ["paragraph"],
  );
  assert.equal(pages[0]!.title, "卡片标题");
  assert.equal(pages[1]!.title, undefined);
  for (const [index, page] of pages.entries()) {
    assert.equal(page.index, index);
    assert.equal(page.width, CARD_WIDTH);
    assert.equal(page.height, CARD_HEIGHT);
    assert.equal(page.width, 1080);
    assert.equal(page.height, 1440);
    assert.equal(page.width * 4, page.height * 3);
  }
});

test("buildCardPages lets an oversized single block own its page", () => {
  const code = ["```", ...Array.from({ length: 30 }, () => "x"), "```"].join("\n");
  const pages = buildCardPages({ markdown: `${code}\n\n# 后` });
  assert.equal(pages.length, 3);
  assert.equal(pages[1]!.blocks.length, 1);
  assert.equal(pages[1]!.blocks[0]!.type, "code");
  assert.equal(pages[2]!.blocks[0]!.type, "heading");
});

test("renderCardPageHtml is self-contained, themed, and CSP locked down", () => {
  const pages = buildCardPages({ markdown: "# 标题\n\n正文内容", title: "卡片" });
  const html = renderCardPageHtml(pages[0]!, { total: pages.length, theme: "apple", tokens: themeTokens("apple") });
  assert.ok(html.includes("studio-theme-apple"));
  assert.ok(html.includes("var(--studio-"));
  assert.ok(html.includes("default-src 'none'"));
  assert.ok(html.includes("img-src data:"));
  assert.ok(html.includes("1080px"));
  assert.ok(html.includes("1440px"));
  assert.ok(html.includes("box-sizing:border-box"));
  assert.ok(html.includes("overflow:hidden"));
  assert.ok(!html.includes("<script"));
  assert.ok(!/https?:\/\//i.test(html));
  assert.ok(html.includes("#ffffff"));
  assert.ok(html.includes("#0095ff"));

  const paper = renderCardPageHtml(pages[0]!, { total: pages.length, theme: "paper", tokens: themeTokens("paper") });
  const ink = renderCardPageHtml(pages[0]!, { total: pages.length, theme: "ink", tokens: themeTokens("ink") });
  assert.notEqual(html, paper);
  assert.notEqual(paper, ink);
  assert.ok(paper.includes("studio-theme-paper"));
  assert.ok(ink.includes("studio-theme-ink"));
});

test("renderCardHtmlPages returns one HTML document per page in order", () => {
  const pages = buildCardPages({ markdown: "# 一\n\n" + "b".repeat(400) + "\n\n# 二" });
  const htmls = renderCardHtmlPages(pages, { theme: "apple", tokens: themeTokens("apple") });
  assert.equal(htmls.length, pages.length);
  for (const html of htmls) {
    assert.ok(html.includes("<html"));
    assert.ok(html.includes("studio-theme-apple"));
  }
});

// --- Task 3: WeChat rich-text theme ------------------------------------------

test("renderWechatHtml maps every block type to semantic HTML", () => {
  const markdown = [
    "# 一级",
    "",
    "段落 **粗体** 与 `代码` 与 [链接](https://example.com/x)",
    "",
    "- 无序甲",
    "- 无序乙",
    "",
    "1. 有序甲",
    "2. 有序乙",
    "",
    "> 引用文字",
    "",
    "```js",
    "const a = 1;",
    "```",
    "",
    "---",
  ].join("\n");
  const html = renderWechatHtml(parseMarkdown(markdown), {
    title: "公众号标题",
    theme: "apple",
    tokens: themeTokens("apple"),
  });
  assert.ok(html.includes("<h1"));
  assert.ok(html.includes("公众号标题"));
  assert.ok(html.includes("<h1"));
  assert.ok(html.includes("<h1"));
  assert.ok(html.includes("<p"));
  assert.ok(html.includes("<strong>粗体</strong>"));
  assert.ok(html.includes("<code>代码</code>"));
  assert.ok(html.includes('<a href="https://example.com/x"'));
  assert.ok(html.includes("<ul"));
  assert.ok(html.includes("<ol"));
  assert.ok(html.includes("<li"));
  assert.ok(html.includes("<blockquote"));
  assert.ok(html.includes("<pre"));
  assert.ok(html.includes("<hr"));
  assert.ok(!html.includes("<script"));
  assert.ok(!/\son[a-z]+\s*=/i.test(html), "no inline event handlers");
});

test("renderWechatHtml escapes raw HTML and refuses javascript: links", () => {
  const html = renderWechatHtml(
    parseMarkdown("段落 <script>alert(1)</script> 与 [坏](javascript:alert(1))"),
    { theme: "apple", tokens: themeTokens("apple") },
  );
  assert.ok(!html.includes("<script>"));
  assert.ok(html.includes("&lt;script&gt;alert(1)&lt;/script&gt;"));
  assert.ok(!html.includes('<a href="javascript:'));
  assert.ok(html.includes("javascript:alert(1)"));
});

test("renderWechatHtml styles everything with resolved token values and themes differ", () => {
  const blocks = parseMarkdown("# 标题\n\n正文\n\n---");
  const appleTokens = themeTokens("apple");
  const apple = renderWechatHtml(blocks, { title: "T", theme: "apple", tokens: appleTokens });
  const paper = renderWechatHtml(blocks, { title: "T", theme: "paper", tokens: themeTokens("paper") });
  const ink = renderWechatHtml(blocks, { title: "T", theme: "ink", tokens: themeTokens("ink") });

  for (const name of ["--studio-fg", "--studio-accent", "--studio-title", "--studio-rule"]) {
    assert.ok(apple.includes(appleTokens[name]!), `missing token ${name}`);
  }
  assert.notEqual(apple, paper);
  assert.notEqual(paper, ink);
});
