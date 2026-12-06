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

// --- Task 1: Markdown subset & design tokens ---------------------------------

test("parseMarkdown recognizes headings, paragraphs, lists, quotes, code, dividers", () => {
  const markdown = [
    "# 标题一",
    "",
    "第一段第一行",
    "第一段第二行",
    "",
    "- 列表一",
    "- 列表二",
    "",
    "1. 有序一",
    "2. 有序二",
    "",
    "> 引用第一行",
    "> 引用第二行",
    "",
    "```ts",
    "const a = 1;",
    "const b = 2;",
    "```",
    "",
    "---",
    "",
    "## 标题二",
  ].join("\n");

  const blocks = parseMarkdown(markdown);
  assert.deepEqual(blocks, [
    { type: "heading", level: 1, text: "标题一" },
    { type: "paragraph", text: "第一段第一行\n第一段第二行" },
    { type: "list", ordered: false, items: ["列表一", "列表二"] },
    { type: "list", ordered: true, items: ["有序一", "有序二"] },
    { type: "quote", text: "引用第一行\n引用第二行" },
    { type: "code", lang: "ts", text: "const a = 1;\nconst b = 2;" },
    { type: "divider" },
    { type: "heading", level: 2, text: "标题二" },
  ]);
});

test("parseMarkdown normalizes CRLF and supports six heading levels", () => {
  const markdown = "# one\r\n\r\n###### six\r\n\r\nplain\r\n";
  const blocks = parseMarkdown(markdown);
  assert.deepEqual(blocks, [
    { type: "heading", level: 1, text: "one" },
    { type: "heading", level: 6, text: "six" },
    { type: "paragraph", text: "plain" },
  ]);
});

test("renderInlineHtml escapes raw HTML and only links http(s) URLs", () => {
  assert.equal(renderInlineHtml("<script>alert(1)</script>"), "&lt;script&gt;alert(1)&lt;/script&gt;");
  assert.equal(renderInlineHtml("**粗体** 与 *斜体* 与 `code`"), "<strong>粗体</strong> 与 <em>斜体</em> 与 <code>code</code>");
  assert.equal(
    renderInlineHtml("[文本](https://example.com/a)"),
    '<a href="https://example.com/a" rel="noopener noreferrer">文本</a>',
  );
  assert.equal(renderInlineHtml("[坏](javascript:alert(1))"), "[坏](javascript:alert(1))");
  assert.equal(renderInlineHtml("a & b < c > d \"q\" 's'"), "a &amp; b &lt; c &gt; d &quot;q&quot; &#39;s&#39;");
});

test("plainText drops markdown structure and countChars counts code points", () => {
  const blocks = parseMarkdown("# 标题\n\n段落\n\n- 甲\n- 乙\n\n---");
  assert.equal(plainText(blocks), "标题\n段落\n甲\n乙");
  assert.equal(countChars("小红书"), 3);
  assert.equal(countChars("😀a"), 2);
});

test("parseDesignTokens reads :root and theme blocks; resolve expands var() safely", () => {
  const css = `
    :root {
      --brand-blue: #0095ff;
      --surface-card: #ffffff;
      --studio-accent: var(--brand-blue);
    }
    .studio-theme-apple {
      --studio-bg: var(--surface-card);
      --studio-fg: #1d1d1f;
      --studio-muted: #6e6e73;
      --studio-accent: var(--brand-blue);
      --studio-rule: #e5e5ea;
      --studio-quote-bg: #f5f5f7;
      --studio-code-bg: #f5f5f7;
      --studio-title: #1d1d1f;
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
  const tokens = parseDesignTokens(css);
  assert.equal(tokens.root["--brand-blue"], "#0095ff");
  assert.equal(tokens.themes.apple["--studio-bg"], "var(--surface-card)");

  const apple = resolveStudioTheme(tokens, "apple");
  assert.equal(apple["--studio-bg"], "#ffffff");
  assert.equal(apple["--studio-accent"], "#0095ff");
  const paper = resolveStudioTheme(tokens, "paper");
  assert.equal(paper["--studio-bg"], "#faf6ee");
  const ink = resolveStudioTheme(tokens, "ink");
  assert.equal(ink["--studio-bg"], "#101318");
  for (const name of STUDIO_TOKEN_NAMES) {
    assert.equal(typeof apple[name], "string");
    assert.notEqual(apple[name], "");
  }
});

test("resolveStudioTheme breaks cycles without throwing", () => {
  const tokens = parseDesignTokens(`
    :root { --a: var(--b); --b: var(--a); --studio-fg: var(--a); }
    .studio-theme-apple { --studio-bg: #fff; }
  `);
  const resolved = resolveStudioTheme(tokens, "apple");
  assert.equal(resolved["--a"], "");
  assert.equal(resolved["--studio-fg"], "");
  assert.equal(resolved["--studio-bg"], "#fff");
});

// --- Task 10: production design-tokens.css regression ------------------------

const REPO_ROOT = fileURLToPath(new URL("..", import.meta.url));
const PRODUCTION_DESIGN_TOKENS = path.join(
  REPO_ROOT,
  "apps/desktop/src/renderer/design-tokens.css",
);

function productionThemeTokens(theme: "apple" | "paper" | "ink") {
  const css = fs.readFileSync(PRODUCTION_DESIGN_TOKENS, "utf8");
  return resolveStudioTheme(parseDesignTokens(css), theme);
}

function isColorValue(value: string | undefined): boolean {
  if (typeof value !== "string" || value.trim().length === 0) return false;
  if (value.includes("var(")) return false;
  return /^(?:#[0-9a-fA-F]{3,8}|(?:rgba?|hsla?)\([^)]*\)|[a-zA-Z]+)$/.test(value.trim());
}

test("production design-tokens.css resolves every studio token for all themes", () => {
  const css = fs.readFileSync(PRODUCTION_DESIGN_TOKENS, "utf8");
  const tokens = parseDesignTokens(css);
  for (const theme of ["apple", "paper", "ink"] as const) {
    const resolved = resolveStudioTheme(tokens, theme);
    for (const name of STUDIO_TOKEN_NAMES) {
      assert.ok(
        isColorValue(resolved[name]),
        `${theme} ${name} must resolve to a non-empty valid value, got ${JSON.stringify(resolved[name])}`,
      );
    }
  }
});

test("production tokens render non-empty quote/code backgrounds in card and WeChat HTML", () => {
  const markdown = "# 标题\n\n> 引用文字\n\n```ts\nconst a = 1;\n```";
  for (const theme of ["apple", "paper", "ink"] as const) {
    const tokens = productionThemeTokens(theme);
    const quoteBg = tokens["--studio-quote-bg"]!;
    const codeBg = tokens["--studio-code-bg"]!;
    assert.ok(quoteBg.trim().length > 0, `${theme} quote background must be non-empty`);
    assert.ok(codeBg.trim().length > 0, `${theme} code background must be non-empty`);

    const pages = buildCardPages({ markdown, theme });
    const body = pages.find((page) => page.kind === "body")!;
    const cardHtml = renderCardPageHtml(body, {
      total: pages.length,
      theme,
      tokens,
    });
    assert.ok(cardHtml.includes('<blockquote class="card-quote">'));
    assert.ok(cardHtml.includes('<pre class="card-code">'));
    assert.ok(
      cardHtml.includes(`--studio-quote-bg: ${quoteBg};`),
      `${theme} card HTML missing non-empty quote background`,
    );
    assert.ok(
      cardHtml.includes(`--studio-code-bg: ${codeBg};`),
      `${theme} card HTML missing non-empty code background`,
    );

    const wechatHtml = renderWechatHtml(parseMarkdown(markdown), { theme, tokens });
    assert.ok(
      wechatHtml.includes(`background:${quoteBg};`),
      `${theme} WeChat HTML missing non-empty quote background`,
    );
    assert.ok(
      wechatHtml.includes(`background:${codeBg};`),
      `${theme} WeChat HTML missing non-empty code background`,
    );
  }
});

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

// --- Task 4: guardrail pure functions ----------------------------------------

test("runGuardrail reports sensitive terms in word-list and position order", () => {
  const markdown = "最好 治愈 加微信";
  const report = runGuardrail({ markdown, platform: "xiaohongshu" });
  const present = SENSITIVE_TERMS.filter((entry) => markdown.includes(entry.term));
  assert.deepEqual(
    report.findings.map((finding) => finding.term),
    present.map((entry) => entry.term),
  );
  assert.deepEqual(
    report.findings.map((finding) => finding.offset),
    present.map((entry) => markdown.indexOf(entry.term)),
  );
  for (const finding of report.findings) {
    assert.equal(finding.code, "SENSITIVE_WORD");
    assert.equal(finding.severity, finding.term === "最好" ? "warn" : "block");
  }
  assert.equal(report.ok, false);
  assert.equal(report.counts.block, report.findings.filter((f) => f.severity === "block").length);
  assert.equal(report.counts.warn, report.findings.filter((f) => f.severity === "warn").length);
});

test("runGuardrail caps sensitive findings at 50", () => {
  const markdown = "治愈".repeat(100);
  const report = runGuardrail({ markdown, platform: "douyin" });
  assert.equal(report.findings.length, 50);
});

test("runGuardrail applies per-platform link policy", () => {
  const allowed = runGuardrail({
    markdown: "阅读 https://mp.weixin.qq.com/s/abc 原文",
    platform: "wechat-mp",
  });
  assert.ok(!allowed.findings.some((finding) => finding.code === "EXTERNAL_LINK"));

  for (const [platform, url] of [
    ["wechat-mp", "https://example.com/x"],
    ["xiaohongshu", "https://mp.weixin.qq.com/s/abc"],
    ["douyin", "https://www.douyin.com/x"],
  ] as const) {
    const report = runGuardrail({ markdown: `链接 ${url}`, platform });
    const finding = report.findings.find((item) => item.code === "EXTERNAL_LINK");
    assert.ok(finding, `${platform} should reject ${url}`);
    assert.equal(finding.severity, "block");
    assert.equal(finding.url, url);
    assert.equal(report.ok, false);
  }

  const invalid = runGuardrail({ markdown: "坏链接 http://", platform: "wechat-mp" });
  assert.ok(invalid.findings.some((finding) => finding.code === "LINK_INVALID"));
  assert.equal(invalid.ok, false);
});

test("runGuardrail enforces Unicode code-point title/body limits per platform", () => {
  const title = runGuardrail({
    title: "😀".repeat(21),
    markdown: "正文",
    platform: "xiaohongshu",
  });
  const titleFinding = title.findings.find((finding) => finding.code === "TITLE_TOO_LONG");
  assert.equal(titleFinding?.limit, 20);
  assert.equal(titleFinding?.actual, 21);

  const body = runGuardrail({
    markdown: "a".repeat(1001),
    platform: "xiaohongshu",
  });
  const bodyFinding = body.findings.find((finding) => finding.code === "BODY_TOO_LONG");
  assert.equal(bodyFinding?.limit, 1000);
  assert.equal(bodyFinding?.actual, 1001);

  assert.deepEqual(PLATFORM_LIMITS["wechat-mp"], { title: 64, body: 20000 });
  assert.deepEqual(PLATFORM_LIMITS.douyin, { title: 55, body: 1000 });
  assert.deepEqual(LINK_POLICY.xiaohongshu, { allow: [] });
});

test("runGuardrail validates 3:4 card aspect ratios", () => {
  const good = runGuardrail({
    markdown: "正文",
    platform: "xiaohongshu",
    cardPages: [{ width: 1080, height: 1440 }],
  });
  assert.ok(!good.findings.some((finding) => finding.code === "CARD_ASPECT_RATIO"));

  const bad = runGuardrail({
    markdown: "正文",
    platform: "xiaohongshu",
    cardPages: [
      { width: 1080, height: 1440 },
      { width: 1000, height: 1000 },
      { width: 0, height: 0 },
    ],
  });
  assert.equal(bad.findings.filter((finding) => finding.code === "CARD_ASPECT_RATIO").length, 2);
  assert.equal(bad.ok, false);
});

test("runGuardrail ok tracks block findings and never echoes unrelated secrets", () => {
  const clean = runGuardrail({ markdown: "普通正文", platform: "douyin" });
  assert.equal(clean.ok, true);
  assert.deepEqual(clean.findings, []);
  assert.equal(clean.counts.block, 0);

  const warned = runGuardrail({ markdown: "最好的选择", platform: "douyin" });
  assert.equal(warned.ok, true);
  assert.equal(warned.counts.warn, 1);

  const blocked = runGuardrail({
    markdown: "治愈 以及 token=super-secret-value",
    platform: "douyin",
  });
  assert.equal(blocked.ok, false);
  assert.ok(!JSON.stringify(blocked).includes("super-secret-value"));
  for (const finding of blocked.findings) assert.equal(blocked.ok, blocked.counts.block === 0);
});

// --- Task 5: Draft-First push ------------------------------------------------

function fakeTransport(): { transport: DraftPushTransport; calls: DraftPushInput[] } {
  const calls: DraftPushInput[] = [];
  return {
    calls,
    transport: {
      async pushToDraftBox(input) {
        calls.push(input);
        return { remoteDraftId: `remote_${input.platform}`, url: `https://drafts.example/${input.draftId}` };
      },
    },
  };
}

test("pushToDrafts calls the transport once per target with drafts-only mode", async () => {
  for (const platform of DRAFT_TARGETS) {
    const { transport, calls } = fakeTransport();
    const input: DraftPushInput = {
      platform,
      draftId: `draft_${platform}`,
      title: "标题",
      markdown: "# 正文",
    };
    const result = await pushToDrafts(input, transport);
    assert.equal(result.mode, "drafts");
    assert.equal(result.autoPublish, false);
    assert.equal(result.platform, platform);
    assert.equal(result.remoteDraftId, `remote_${platform}`);
    assert.equal(calls.length, 1);
    assert.deepEqual(calls[0], input);
  }
});

test("DRAFT_TARGETS includes X as a drafts-only target with no publish path", async () => {
  assert.deepEqual([...DRAFT_TARGETS], ["wechat-mp", "xiaohongshu", "douyin", "x"]);
  assert.equal(draftFirst.isDraftTarget("x"), true);
  assert.equal(draftFirst.isDraftTarget("weibo"), false);

  const { transport, calls } = fakeTransport();
  const result = await pushToDrafts(
    { platform: "x", draftId: "draft_x", title: "标题", markdown: "# 正文" },
    transport,
  );
  assert.equal(result.mode, "drafts");
  assert.equal(result.autoPublish, false);
  assert.equal(result.platform, "x");
  assert.equal("publish" in result, false);
  assert.deepEqual(Object.keys(result).sort(), [
    "autoPublish",
    "mode",
    "platform",
    "remoteDraftId",
    "url",
  ]);
  assert.equal(calls.length, 1);
  assert.equal(calls[0]!.platform, "x");
  assert.equal(typeof (draftFirst as Record<string, unknown>).publishToPlatform, "undefined");
});

test("pushToDrafts rejects unknown platforms and missing transports without calling anything", async () => {
  const { transport, calls } = fakeTransport();
  await assert.rejects(
    pushToDrafts(
      { platform: "myspace" as DraftPushInput["platform"], draftId: "d", title: "t", markdown: "m" },
      transport,
    ),
    (error: unknown) => {
      assert.ok(error instanceof StudioError);
      assert.equal(error.code, "unsupported_platform");
      return true;
    },
  );
  assert.equal(calls.length, 0);

  await assert.rejects(
    pushToDrafts({ platform: "douyin", draftId: "d", title: "t", markdown: "m" }, undefined),
    (error: unknown) => {
      assert.ok(error instanceof StudioError);
      assert.equal(error.code, "push_not_configured");
      return true;
    },
  );
});

test("draft-first module exposes no publish capability", () => {
  const publishKeys = Object.keys(draftFirst).filter((key) => /publish/i.test(key));
  assert.deepEqual(publishKeys, []);
});

// --- Task 6: undo stack, edit sessions & STYLE.md ----------------------------

test("undo stack caps at 100, clears redo on push, and ignores equal pushes", () => {
  const stack = createUndoStack<number>({ limit: 100 });
  for (let value = 0; value < 200; value += 1) stack.push(value);
  assert.equal(stack.size, 100);
  assert.equal(stack.current, 199);
  assert.equal(stack.canUndo, true);
  let undos = 0;
  while (stack.canUndo) {
    stack.undo();
    undos += 1;
  }
  assert.equal(undos, 99);
  assert.equal(stack.current, 100);
  assert.equal(stack.redo(), 101);
  assert.equal(stack.canRedo, true);

  const fresh = createUndoStack<string>();
  assert.equal(fresh.current, undefined);
  assert.equal(fresh.undo(), undefined);
  assert.equal(fresh.redo(), undefined);
  fresh.push("A");
  fresh.push("A");
  assert.equal(fresh.size, 1);
  fresh.push("B");
  fresh.push("C");
  assert.equal(fresh.undo(), "B");
  assert.equal(fresh.canRedo, true);
  fresh.push("D");
  assert.equal(fresh.canRedo, false);
  assert.equal(fresh.current, "D");
});

test("edit sessions isolate drafts, persist status, and reject unknown ids", () => {
  const store = createEditSessionStore();
  assert.deepEqual(store.ensure("draft-A", "a1"), { content: "a1", canUndo: false, canRedo: false });
  assert.deepEqual(store.apply("draft-A", "a2"), { content: "a2", canUndo: true, canRedo: false });
  assert.deepEqual(store.undo("draft-A"), { content: "a1", canUndo: false, canRedo: true });
  assert.deepEqual(store.redo("draft-A"), { content: "a2", canUndo: true, canRedo: false });

  store.ensure("draft-B", "b1");
  store.apply("draft-B", "b2");
  store.undo("draft-A");
  assert.deepEqual(store.status("draft-A"), { content: "a1", canUndo: false, canRedo: true });
  assert.deepEqual(store.status("draft-B"), { content: "b2", canUndo: true, canRedo: false });

  assert.throws(() => store.apply("draft-X", "x"), (error: unknown) => {
    assert.ok(error instanceof StudioError);
    assert.equal(error.code, "edit_context_missing");
    return true;
  });
  assert.throws(() => store.undo("draft-X"), (error: unknown) => {
    assert.equal((error as { code?: string }).code, "edit_context_missing");
    return true;
  });
  store.drop("draft-A");
  assert.throws(() => store.status("draft-A"), (error: unknown) => {
    assert.equal((error as { code?: string }).code, "edit_context_missing");
    return true;
  });
});

test("edit sessions evict the least recently used session past maxSessions", () => {
  const store = createEditSessionStore({ maxSessions: 2 });
  store.ensure("draft-A", "a1");
  store.ensure("draft-B", "b1");
  store.status("draft-A");
  store.ensure("draft-C", "c1");
  assert.doesNotThrow(() => store.status("draft-A"));
  assert.doesNotThrow(() => store.status("draft-C"));
  assert.throws(() => store.status("draft-B"), (error: unknown) => {
    assert.equal((error as { code?: string }).code, "edit_context_missing");
    return true;
  });
});

test("buildStyleSection handles empty, short, and truncated styles", () => {
  assert.equal(buildStyleSection(""), "");
  assert.equal(buildStyleSection("   \n\t"), "");
  assert.equal(buildStyleSection("简洁克制"), "简洁克制");
  const long = "a".repeat(8001);
  const section = buildStyleSection(long);
  assert.equal(section, `${"a".repeat(8000)}\n…`);
  assert.equal(buildStyleSection("abcdef", 3), "abc\n…");
});

test("buildEditPrompt keeps style → draft → selection → message order and caps sizes", () => {
  const prompt = buildEditPrompt({
    styleMarkdown: "STYLE-CONTENT",
    draftMarkdown: "DRAFT-CONTENT",
    selection: "SELECTION-CONTENT",
    message: "MESSAGE-CONTENT",
  });
  const order = ["STYLE-CONTENT", "DRAFT-CONTENT", "SELECTION-CONTENT", "MESSAGE-CONTENT"].map(
    (needle) => prompt.indexOf(needle),
  );
  assert.ok(order.every((index) => index >= 0));
  assert.deepEqual([...order].sort((a, b) => a - b), order);
  assert.ok(prompt.indexOf("【个人风格】") < prompt.indexOf("【当前草稿】"));
  assert.ok(prompt.indexOf("【当前草稿】") < prompt.indexOf("【选段】"));
  assert.ok(prompt.indexOf("【选段】") < prompt.indexOf("【修改要求】"));

  const withoutStyle = buildEditPrompt({
    styleMarkdown: "",
    draftMarkdown: "D",
    message: "M",
  });
  assert.ok(!withoutStyle.includes("【个人风格】"));
  assert.ok(!withoutStyle.includes("【选段】"));
  assert.ok(withoutStyle.includes("【当前草稿】"));

  const capped = buildEditPrompt({
    styleMarkdown: "s".repeat(9000),
    draftMarkdown: "d".repeat(20001),
    selection: "e".repeat(4001),
    message: "f".repeat(2001),
  });
  assert.ok(capped.includes("s".repeat(8000)));
  assert.ok(!capped.includes("s".repeat(8001)));
  assert.ok(capped.includes("d".repeat(20000)));
  assert.ok(!capped.includes("d".repeat(20001)));
  assert.ok(capped.includes("e".repeat(4000)));
  assert.ok(!capped.includes("e".repeat(4001)));
  assert.ok(capped.includes("f".repeat(2000)));
  assert.ok(!capped.includes("f".repeat(2001)));
});
