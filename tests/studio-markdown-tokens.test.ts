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
