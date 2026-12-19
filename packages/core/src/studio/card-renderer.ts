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
import {
  CARD_ILLUSTRATION_CSS,
  coverVisualHeight,
  measureCoverTypography,
  planCardCoverIllustration,
  renderCardIllustration,
  type CardCoverIllustration,
} from "./card-illustration.ts";
import {
  planCardCoverImage,
  type CardCoverImage,
  type CardMaterialAsset,
} from "./card-material.ts";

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
  illustration?: CardCoverIllustration;
  coverImage?: CardCoverImage;
}

export interface BuildCardPagesOptions {
  markdown: string;
  title?: string;
  subtitle?: string;
  theme?: StudioTheme;
  scale?: CardPageScale;
  /** Set false to disable automatic local media-library cover selection. */
  autoMedia?: boolean;
  /** Set false to disable the original SVG illustration fallback. */
  autoIllustration?: boolean;
  mediaAssets?: readonly CardMaterialAsset[];
}

export interface RenderCardPageOptions {
  total: number;
  imageSources?: ReadonlyMap<string, string>;
  theme: StudioTheme;
  tokens: TokenMap;
  fonts?: { title?: string; body?: string };
}

// One grammar for both desktop authorization and HTML generation.
export function cardPhotoPattern(): RegExp {
  return /!\[((?:\\.|[^\]\\])*)\]\(\s*([^\n)]*?)\s*\)/g;
}

const PHOTO = cardPhotoPattern();
const SAFE_DATA_IMAGE = /^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/]+=*$/;

function cardInline(text: string, images?: ReadonlyMap<string, string>): string {
  let result = "";
  let start = 0;
  for (const match of text.matchAll(PHOTO)) {
    result += renderInlineHtml(text.slice(start, match.index));
    const source = images?.get(match[2]!.trim());
    result += source && SAFE_DATA_IMAGE.test(source)
      ? `<img class="card-photo" src="${source}" alt="${escapeHtml(match[1]!)}">`
      : '<span class="card-missing">请从素材库重新插入图片</span>';
    start = match.index! + match[0].length;
  }
  return result + renderInlineHtml(text.slice(start));
}

function cardBlocks(markdown: string): MarkdownBlock[] {
  const blocks: MarkdownBlock[] = [];
  for (const block of parseMarkdown(markdown)) {
    if (block.type !== "paragraph") { blocks.push(block); continue; }
    const prev = blocks.at(-1);
    if (prev?.type === "paragraph" && prev.text.match(PHOTO) && /^图[一二三四五六七八九十0-9]+/.test(block.text)) {
      prev.text += "\n" + block.text;
      continue;
    }
    let start = 0;
    let seen = false;
    for (const m of block.text.matchAll(PHOTO)) {
      if (seen) {
        blocks.push({ type: "paragraph", text: block.text.slice(start, m.index).trim() });
        start = m.index!;
      }
      seen = true;
    }
    blocks.push({ type: "paragraph", text: block.text.slice(start) });
  }
  return blocks;
}

function blockWeight(block: MarkdownBlock): number {
  switch (block.type) {
    case "divider":
      return 1;
    case "heading":
      return 2 + Math.ceil(countChars(block.text) / 18);
    case "paragraph":
      if (block.text.match(PHOTO)) return 8 + Math.ceil(countChars(block.text.replace(PHOTO, "")) / 20);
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

  const blocks = cardBlocks(options.markdown);
  const hasPhoto = blocks.some((block) => {
    if (block.type === "list") {
      return block.items.some((item) => cardPhotoPattern().test(item));
    }
    if (block.type === "code" || block.type === "divider") return false;
    return cardPhotoPattern().test(block.text);
  });
  if (!hasPhoto) {
    const visualHeight = coverVisualHeight(options.title, options.subtitle);
    const coverImage =
      visualHeight !== null && options.autoMedia !== false
        ? planCardCoverImage({
            markdown: options.markdown,
            title: options.title,
            subtitle: options.subtitle,
            assets: options.mediaAssets ?? [],
            height: visualHeight,
          })
        : null;
    if (coverImage) {
      cover.coverImage = coverImage;
    } else if (options.autoIllustration !== false) {
      const illustration = planCardCoverIllustration({
        markdown: options.markdown,
        title: options.title,
        subtitle: options.subtitle,
        hasPhoto,
      });
      if (illustration) cover.illustration = illustration;
    }
  }
  for (let i = 0; i < blocks.length;) {
    const start = i;
    while (blocks[i]?.type === "heading" && i + 1 < blocks.length) i++;
    const group = blocks.slice(start, ++i);
    const cost = group.reduce((sum, block) => sum + blockWeight(block), 0);
    if (current.length && weight + cost > CARD_PAGE_CAPACITY) flush();
    current.push(...group);
    weight += cost;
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

function renderBlock(block: MarkdownBlock, images?: ReadonlyMap<string, string>): string {
  switch (block.type) {
    case "heading":
      return `<h${block.level} class="card-heading">${cardInline(block.text, images)}</h${block.level}>`;
    case "paragraph":
      return `<p class="card-paragraph">${cardInline(block.text, images)}</p>`;
    case "quote":
      return `<blockquote class="card-quote">${cardInline(block.text, images)}</blockquote>`;
    case "list": {
      const tag = block.ordered ? "ol" : "ul";
      const items = block.items
        .map((item) => `<li class="card-list-item">${cardInline(item, images)}</li>`)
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
  return blocks.map(block => renderBlock(block)).join("\n");
}

export function renderCardPageHtml(page: CardPage, options: RenderCardPageOptions): string {
  const px = (value: number): string => `${value * page.scale}px`;
  const bodyFont =
    options.fonts?.body ??
    '-apple-system, BlinkMacSystemFont, "PingFang SC", "Segoe UI", "Microsoft YaHei", sans-serif';
  const titleFont = options.fonts?.title ?? bodyFont;
  const content: string[] = [];
  const coverTypography =
    page.kind === "cover" ? measureCoverTypography(page.title, page.subtitle) : null;
  const illustration = page.kind === "cover" && page.illustration ? page.illustration : null;
  const coverImage = page.kind === "cover" && page.coverImage ? page.coverImage : null;

  if (page.kind === "cover") {

    if (page.title !== undefined) {
      content.push(`<h1 class="card-title">${cardInline(page.title)}</h1>`);
    }
    if (page.subtitle !== undefined) {
      content.push(`<p class="card-subtitle">${cardInline(page.subtitle)}</p>`);
    }
    if (coverImage) {
      const source = options.imageSources?.get(coverImage.ref);
      if (source && SAFE_DATA_IMAGE.test(source)) {
        content.push(
          `<div class="card-cover-image" data-cover-image="${escapeHtml(coverImage.assetId)}" style="height:${px(coverImage.height)}"><img class="card-cover-image-img" src="${source}" alt="${escapeHtml(coverImage.alt)}"></div>`,
        );
      } else {
        content.push(
          `<div class="card-cover-image card-cover-image--missing" data-cover-image="${escapeHtml(coverImage.assetId)}" style="height:${px(coverImage.height)}"><span class="card-missing">图片暂不可用，请重新选择素材</span></div>`,
        );
      }
    } else if (illustration) {
      content.push(
        `<div class="card-illustration" data-illustration="${illustration.kind}" role="img" aria-label="${escapeHtml(illustration.label)}" style="height:${px(illustration.height)}">${renderCardIllustration(illustration.kind)}</div>`,
      );
    }
  } else {
    content.push(...page.blocks.map(block => renderBlock(block, options.imageSources)));
  }

  // Reserve space for the footer and punctuation wrapping before enlarging short notes.
  const shortNote = page.kind === "body" && page.blocks.reduce((height, block) => {
    if (block.type !== "heading" && block.type !== "paragraph") return Infinity;
    if (block.text.match(PHOTO)) return Infinity;
    const perLine = block.type === "heading" ? 15 : 18;
    const lines = block.text.split("\n").reduce((n, line) => n + Math.max(1, Math.ceil(countChars(line) / perLine)), 0);
    return height + lines * 88 + 44;
  }, 0) <= 1050;
  const mainClass =
    page.kind === "cover"
      ? coverImage
        ? "card card-cover card-cover--media"
        : illustration
          ? "card card-cover card-cover--illustrated"
          : "card card-cover"
      : "card";
  const coverStyle = coverTypography
    ? ` style="--card-title-size:${px(coverTypography.titleSize)};--card-subtitle-size:${px(coverTypography.subtitleSize)}"`
    : "";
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
    `.card-title { margin: 0 0 ${px(12)}; color: var(--studio-title); font-family: ${titleFont}; font-size: ${px(84)}; line-height: 1.2; }`,
    `.card-subtitle { margin: 0; color: var(--studio-muted); font-size: ${px(36)}; line-height: 1.5; }`,
    `.card-heading { margin: ${px(12)} 0 0; color: var(--studio-accent); font-size: ${px(52)}; line-height: 1.25; }`,
    ".card > * { overflow-wrap:anywhere; }",
    `.card-photo { display:block; width:100%; height:${px(430)}; object-fit:contain; margin:0 auto; }`,
    `.card-paragraph:has(.card-photo) { font-size:${px(32)}; color:var(--studio-muted); text-align:center; }`,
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
    ...(shortNote ? [
      `.card { gap:${px(40)}; padding-top:${px(148)}; }`,
      `.card-paragraph { font-size:${px(48)}; line-height:1.75; text-wrap:pretty; }`,
      `.card-heading { font-size:${px(58)}; text-wrap:balance; }`,
    ] : []),
    CARD_ILLUSTRATION_CSS.replace(/(\d+)px/g, (_, value) => px(Number(value))),
    `.card-cover--media { align-items:stretch; justify-content:center; text-align:left; gap:0; padding:${px(96)} ${px(88)} ${px(88)}; }`,
    `.card-cover--media .card-title { margin:0 0 ${px(24)}; font-size:var(--card-title-size,84px); line-height:1.2; }`,
    `.card-cover--media .card-subtitle { margin:0 0 ${px(32)}; font-size:var(--card-subtitle-size,36px); line-height:1.5; }`,
    `.card-cover-image { flex:0 0 auto; width:100%; margin:0; border-radius:${px(44)}; overflow:hidden; background:var(--studio-quote-bg); box-shadow:inset 0 0 0 ${px(2)} var(--studio-rule); }`,
    ".card-cover-image img { display:block; width:100%; height:100%; object-fit:contain; object-position:center; }",
    `.card-cover-image--missing { display:flex; align-items:center; justify-content:center; color:var(--studio-muted); font-size:${px(32)}; }`,
    "</style>",
    "</head>",
    `<body class="studio-theme-${options.theme}">`,
    `<main class="${mainClass}" data-page="${page.index}"${coverStyle}>`,
    ...content,
    ...footer,
    "</main>",
    "</body>",
    "</html>",
  ].join("\n");
}

export function renderCardHtmlPages(
  pages: CardPage[],
  options: Omit<RenderCardPageOptions, "total">,
): string[] {
  return pages.map((page) =>
    renderCardPageHtml(page, { ...options, total: pages.length }),
  );
}
