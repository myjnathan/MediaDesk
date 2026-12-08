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

export type CardPageScale = 1 | 2;

export const CARD_BASE_WIDTH = 1080;
export const CARD_BASE_HEIGHT = 1440;
export const CARD_WIDTH = 1080;
export const CARD_HEIGHT = 1440;
const CARD_PAGE_CAPACITY = 20;

export interface CardPage {
  index: number;
  kind: "cover" | "body";
  scale: CardPageScale;
  width: number;
  height: number;
  title?: string;
  subtitle?: string;
  blocks: MarkdownBlock[];
}

export interface BuildCardPagesOptions {
  markdown: string;
  title?: string;
  subtitle?: string;
  theme?: StudioTheme;
  scale?: CardPageScale;
}

export interface RenderCardPageOptions {
  total: number;
  theme: StudioTheme;
  tokens: TokenMap;
  fonts?: { title?: string; body?: string };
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
  const scale = options.scale ?? 1;
  const width = CARD_BASE_WIDTH * scale;
  const height = CARD_BASE_HEIGHT * scale;
  const cover: CardPage = { index: 0, kind: "cover", scale, width, height, blocks: [] };
  if (options.title !== undefined) cover.title = options.title;
  if (options.subtitle !== undefined) cover.subtitle = options.subtitle;
  const pages: CardPage[] = [cover];

  let current: MarkdownBlock[] = [];
  let weight = 0;

  const flush = (): void => {
    if (current.length === 0) return;
    pages.push({
      index: pages.length,
      kind: "body",
      scale,
      width,
      height,
      blocks: current,
    });
    current = [];
    weight = 0;
  };

  for (const block of parseMarkdown(options.markdown)) {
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

export function renderBlockListHtml(blocks: MarkdownBlock[]): string {
  return blocks.map(renderBlock).join("\n");
}

const THEME_BADGES: Record<StudioTheme, string> = {
  apple: "Apple",
  paper: "Paper",
  ink: "Ink",
};

export function renderCardPageHtml(page: CardPage, options: RenderCardPageOptions): string {
  const px = (value: number): string => `${value * page.scale}px`;
  const bodyFont =
    options.fonts?.body ??
    '-apple-system, BlinkMacSystemFont, "PingFang SC", "Segoe UI", "Microsoft YaHei", sans-serif';
  const titleFont = options.fonts?.title ?? bodyFont;
  const content: string[] = [];

  if (page.kind === "cover") {
    content.push(`<span class="card-badge">${escapeHtml(THEME_BADGES[options.theme])}</span>`);
    if (page.title !== undefined) {
      content.push(`<h1 class="card-title">${renderInlineHtml(page.title)}</h1>`);
    }
    if (page.subtitle !== undefined) {
      content.push(`<p class="card-subtitle">${renderInlineHtml(page.subtitle)}</p>`);
    }
  } else {
    content.push(...page.blocks.map(renderBlock));
  }

  const mainClass = page.kind === "cover" ? "card card-cover" : "card";
  const footer =
    page.kind === "body"
      ? [`<footer class="card-footer">${page.index + 1} / ${options.total}</footer>`]
      : [];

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
    `body { margin: 0; width: ${px(CARD_BASE_WIDTH)}; height: ${px(CARD_BASE_HEIGHT)}; box-sizing:border-box; overflow:hidden;`,
    "  background: var(--studio-bg); color: var(--studio-fg);",
    '  font-family: ' + bodyFont + '; }',
    `.card { position: relative; width: ${px(CARD_BASE_WIDTH)}; height: ${px(CARD_BASE_HEIGHT)}; box-sizing:border-box; overflow:hidden;`,
    `  padding: ${px(96)} ${px(88)}; display: flex; flex-direction: column; gap: ${px(28)}; }`,
    `.card-cover { align-items: center; justify-content: center; text-align: center; gap: ${px(20)}; }`,
    `.card-badge { position: absolute; top: ${px(48)}; right: ${px(56)}; padding: ${px(8)} ${px(18)};`,
    "  border-radius: 999px; background: var(--studio-quote-bg); color: var(--studio-accent);",
    `  font-size: ${px(22)}; letter-spacing: ${px(2)}; text-transform: uppercase; }`,
    `.card-title { margin: 0 0 ${px(12)}; color: var(--studio-title); font-family: ${titleFont}; font-size: ${px(84)}; line-height: 1.2; }`,
    `.card-subtitle { margin: 0; color: var(--studio-muted); font-size: ${px(36)}; line-height: 1.5; }`,
    `.card-heading { margin: ${px(12)} 0 0; color: var(--studio-accent); font-size: ${px(52)}; line-height: 1.25; }`,
    `.card-paragraph { margin: 0; color: var(--studio-fg); font-size: ${px(40)}; line-height: 1.55; white-space: pre-wrap; }`,
    `.card-list { margin: 0; padding-left: ${px(52)}; color: var(--studio-fg); font-size: ${px(40)}; line-height: 1.55; }`,
    `.card-list-item { margin: ${px(8)} 0; }`,
    `.card-quote { margin: 0; padding: ${px(24)} ${px(32)}; border-left: ${px(8)} solid var(--studio-accent);`,
    `  background: var(--studio-quote-bg); color: var(--studio-muted); font-size: ${px(38)}; line-height: 1.5;`,
    "  white-space: pre-wrap; }",
    `.card-code { margin: 0; padding: ${px(28)} ${px(32)}; background: var(--studio-code-bg); color: var(--studio-fg);`,
    `  font-size: ${px(30)}; line-height: 1.45; white-space: pre-wrap; overflow: hidden; }`,
    `.card-divider { border: none; border-top: ${px(2)} solid var(--studio-rule); margin: ${px(12)} 0; }`,
    `.card-footer { margin-top: auto; color: var(--studio-muted); font-size: ${px(26)}; }`,
    "</style>",
    "</head>",
    `<body class="studio-theme-${options.theme}">`,
    `<main class="${mainClass}" data-page="${page.index}">`,
    ...content,
    ...footer,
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
