import {
  countChars,
  escapeHtml,
  parseMarkdown,
  renderInlineHtml,
  type MarkdownBlock,
} from "./markdown.ts";
import {
  STUDIO_TOKEN_NAMES,
  type StudioTheme,
  type TokenMap,
} from "./tokens.ts";

export const CARD_WIDTH = 1080;
export const CARD_HEIGHT = 1440;
export const CARD_PAGE_CAPACITY = 20;

export interface CardPage {
  index: number;
  width: number;
  height: number;
  title?: string;
  blocks: MarkdownBlock[];
}

export interface BuildCardPagesOptions {
  markdown: string;
  title?: string;
  theme?: StudioTheme;
}

export interface RenderCardPageOptions {
  total: number;
  theme: StudioTheme;
  tokens: TokenMap;
}

function blockWeight(block: MarkdownBlock): number {
  switch (block.type) {
    case "divider":
      return 1;
    case "heading":
      return 2 + Math.ceil(countChars(block.text) / 18);
    case "paragraph":
      return 1 + Math.ceil(countChars(block.text) / 20);
    case "quote":
      return 2 + Math.ceil(countChars(block.text) / 22);
    case "code":
      return 2 + block.text.split("\n").length;
    case "list":
      return (
        1 + block.items.reduce((sum, item) => sum + 1 + Math.ceil(countChars(item) / 22), 0)
      );
  }
}

export function buildCardPages(options: BuildCardPagesOptions): CardPage[] {
  const blocks = parseMarkdown(options.markdown);
  const pages: CardPage[] = [];
  let current: MarkdownBlock[] = [];
  let weight = options.title !== undefined ? 3 : 0;
  let pageTitle: string | undefined = options.title;

  const flush = (): void => {
    if (current.length === 0 && pageTitle === undefined) return;
    const page: CardPage = {
      index: pages.length,
      width: CARD_WIDTH,
      height: CARD_HEIGHT,
      blocks: current,
    };
    if (pageTitle !== undefined) page.title = pageTitle;
    pages.push(page);
    current = [];
    pageTitle = undefined;
    weight = 0;
  };

  for (const block of blocks) {
    const blockWeightValue = blockWeight(block);
    if (current.length > 0 && weight + blockWeightValue > CARD_PAGE_CAPACITY) {
      flush();
    }
    current.push(block);
    weight += blockWeightValue;
  }
  flush();

  return pages;
}

function tokenDeclaration(tokens: TokenMap): string {
  const declarations: string[] = [];
  for (const name of STUDIO_TOKEN_NAMES) {
    const value = tokens[name];
    if (typeof value === "string" && value.length > 0) {
      declarations.push(`${name}: ${value};`);
    }
  }
  return `:root { ${declarations.join(" ")} }`;
}

function renderBlock(block: MarkdownBlock): string {
  switch (block.type) {
    case "heading":
      return `<h${block.level} class="card-heading">${renderInlineHtml(block.text)}</h${block.level}>`;
    case "paragraph":
      return `<p class="card-paragraph">${renderInlineHtml(block.text)}</p>`;
    case "quote":
      return `<blockquote class="card-quote">${renderInlineHtml(block.text)}</blockquote>`;
    case "list": {
      const tag = block.ordered ? "ol" : "ul";
      const items = block.items
        .map((item) => `<li class="card-list-item">${renderInlineHtml(item)}</li>`)
        .join("");
      return `<${tag} class="card-list">${items}</${tag}>`;
    }
    case "code":
      return `<pre class="card-code"><code>${escapeHtml(block.text)}</code></pre>`;
    case "divider":
      return '<hr class="card-divider" />';
  }
}

export function renderCardPageHtml(page: CardPage, options: RenderCardPageOptions): string {
  const content: string[] = [];
  if (page.title !== undefined) {
    content.push(`<h1 class="card-title">${renderInlineHtml(page.title)}</h1>`);
  }
  content.push(...page.blocks.map(renderBlock));

  return [
    "<!doctype html>",
    '<html lang="zh-CN">',
    "<head>",
    '<meta charset="utf-8" />',
    '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; img-src data:" />',
    "<style>",
    tokenDeclaration(options.tokens),
    "* { box-sizing: border-box; }",
    "html, body { margin: 0; padding: 0; }",
    "body { margin: 0; width: 1080px; height: 1440px; box-sizing:border-box; overflow:hidden;",
    "  background: var(--studio-bg); color: var(--studio-fg);",
    '  font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Segoe UI", "Microsoft YaHei", sans-serif; }',
    ".card { width: 1080px; height: 1440px; box-sizing:border-box; overflow:hidden;",
    "  padding: 96px 88px; display: flex; flex-direction: column; gap: 28px; }",
    ".card-title { margin: 0 0 12px; color: var(--studio-title); font-size: 72px; line-height: 1.2; }",
    ".card-heading { margin: 12px 0 0; color: var(--studio-accent); font-size: 52px; line-height: 1.25; }",
    ".card-paragraph { margin: 0; color: var(--studio-fg); font-size: 40px; line-height: 1.55; white-space: pre-wrap; }",
    ".card-list { margin: 0; padding-left: 52px; color: var(--studio-fg); font-size: 40px; line-height: 1.55; }",
    ".card-list-item { margin: 8px 0; }",
    ".card-quote { margin: 0; padding: 24px 32px; border-left: 8px solid var(--studio-accent);",
    "  background: var(--studio-quote-bg); color: var(--studio-muted); font-size: 38px; line-height: 1.5;",
    "  white-space: pre-wrap; }",
    ".card-code { margin: 0; padding: 28px 32px; background: var(--studio-code-bg); color: var(--studio-fg);",
    "  font-size: 30px; line-height: 1.45; white-space: pre-wrap; overflow: hidden; }",
    ".card-divider { border: none; border-top: 2px solid var(--studio-rule); margin: 12px 0; }",
    ".card-footer { margin-top: auto; color: var(--studio-muted); font-size: 26px; }",
    "</style>",
    "</head>",
    `<body class="studio-theme-${options.theme}">`,
    `<main class="card" data-page="${page.index}">`,
    ...content,
    `<footer class="card-footer">${page.index + 1} / ${options.total}</footer>`,
    "</main>",
    "</body>",
    "</html>",
  ].join("\n");
}

export function renderCardHtmlPages(
  pages: CardPage[],
  options: { theme: StudioTheme; tokens: TokenMap },
): string[] {
  return pages.map((page) =>
    renderCardPageHtml(page, { total: pages.length, theme: options.theme, tokens: options.tokens }),
  );
}
