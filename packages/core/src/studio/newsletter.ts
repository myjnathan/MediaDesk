import { escapeHtml, parseMarkdown, type MarkdownBlock } from "./markdown.ts";
import type { StudioTheme, TokenMap } from "./tokens.ts";
import { assetIdFromRef, isAssetRef } from "../media/markdown.ts";

const NEWSLETTER_MAX_SUBJECT_LENGTH = 300;
const NEWSLETTER_MAX_PREHEADER_LENGTH = 140;
const NEWSLETTER_CONTENT_WIDTH = 600;

const FONT_STACK =
  '"PingFang SC","Hiragino Sans GB","Microsoft YaHei","Heiti SC","Noto Sans CJK SC",sans-serif';

export interface NewsletterAssetInput {
  id: string;
  mime: string;
  fileName: string;
  bytes: Uint8Array;
}

export interface NewsletterCompileInput {
  markdown: string;
  title?: string;
  subject: string;
  preheader: string;
  theme: StudioTheme;
  tokens: TokenMap;
  assets?: readonly NewsletterAssetInput[];
}

export type NewsletterErrorCode = "NEWSLETTER_INVALID_INPUT" | "MEDIA_ASSET_MISSING";

export type NewsletterCompileResult =
  | {
      ok: true;
      subject: string;
      preheader: string;
      theme: StudioTheme;
      html: string;
      text: string;
      cidIds: string[];
    }
  | { ok: false; code: NewsletterErrorCode; message: string; assetId?: string };

interface TokenColors {
  bg: string;
  fg: string;
  muted: string;
  accent: string;
  rule: string;
  quote: string;
  code: string;
  title: string;
}

function tokenColor(tokens: TokenMap, name: string): string {
  const value = tokens[`--studio-${name}`];
  return typeof value === "string" ? value : "";
}

function colorsOf(tokens: TokenMap): TokenColors {
  return {
    bg: tokenColor(tokens, "bg"),
    fg: tokenColor(tokens, "fg"),
    muted: tokenColor(tokens, "muted"),
    accent: tokenColor(tokens, "accent"),
    rule: tokenColor(tokens, "rule"),
    quote: tokenColor(tokens, "quote-bg"),
    code: tokenColor(tokens, "code-bg"),
    title: tokenColor(tokens, "title"),
  };
}

// Only the declarations whose value resolved to a real token are emitted, so
// the compiler can never fall back to a literal color of its own.
function css(pairs: ReadonlyArray<readonly [string, string]>): string {
  return pairs
    .filter(([, value]) => value.length > 0)
    .map(([property, value]) => `${property}:${value};`)
    .join("");
}

interface RenderContext {
  colors: TokenColors;
  assets: ReadonlyMap<string, NewsletterAssetInput>;
  cidIds: string[];
}

type InlineResult = { ok: true; html: string } | { ok: false; assetId: string };

function imageHtml(src: string, alt: string, ctx: RenderContext): InlineResult {
  if (isAssetRef(src)) {
    const id = assetIdFromRef(src);
    if (id.length === 0 || !ctx.assets.has(id)) return { ok: false, assetId: id };
    if (!ctx.cidIds.includes(id)) ctx.cidIds.push(id);
    return {
      ok: true,
      html: `<img src="cid:${escapeHtml(id)}" alt="${escapeHtml(alt)}" style="display:block;width:100%;max-width:${NEWSLETTER_CONTENT_WIDTH}px;height:auto;border:0;margin:16px 0;" />`,
    };
  }
  if (/^https:\/\//i.test(src)) {
    return {
      ok: true,
      html: `<img src="${escapeHtml(src)}" alt="${escapeHtml(alt)}" style="display:block;width:100%;max-width:${NEWSLETTER_CONTENT_WIDTH}px;height:auto;border:0;margin:16px 0;" />`,
    };
  }
  return { ok: true, html: `[图片：${escapeHtml(alt.length > 0 ? alt : "未命名")}]` };
}

function inlineText(text: string, ctx: RenderContext): string {
  return text
    .split(/(`[^`]*`)/g)
    .map((part) => {
      if (part.length >= 2 && part.startsWith("`") && part.endsWith("`")) {
        return `<code style="${css([
          ["background-color", ctx.colors.code],
          ["color", ctx.colors.fg],
          ["padding", "2px 6px"],
          ["border-radius", "4px"],
          ["font-size", "14px"],
        ])}">${escapeHtml(part.slice(1, -1))}</code>`;
      }
      let html = escapeHtml(part);
      html = html.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
      html = html.replace(/\*([^*]+)\*/g, "<em>$1</em>");
      html = html.replace(
        /\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g,
        (_match, label: string, href: string) =>
          `<a href="${href}" rel="noopener noreferrer" style="${css([
            ["color", ctx.colors.accent],
            ["text-decoration", "underline"],
          ])}">${label}</a>`,
      );
      return html;
    })
    .join("");
}

function inline(text: string, ctx: RenderContext): InlineResult {
  const pattern = /!\[([^\]]*)\]\(\s*([^)\s]+)\s*\)/g;
  let output = "";
  let cursor = 0;
  for (const match of text.matchAll(pattern)) {
    const start = match.index ?? cursor;
    output += inlineText(text.slice(cursor, start), ctx);
    cursor = start + match[0].length;
    const image = imageHtml((match[2] ?? "").trim(), match[1] ?? "", ctx);
    if (!image.ok) return image;
    output += image.html;
  }
  output += inlineText(text.slice(cursor), ctx);
  return { ok: true, html: output };
}

function withBreaks(html: string): string {
  return html.replace(/\n/g, "<br />");
}

function blockHtml(block: MarkdownBlock, ctx: RenderContext): InlineResult {
  const c = ctx.colors;
  switch (block.type) {
    case "heading": {
      const size = block.level === 1 ? 24 : block.level === 2 ? 20 : 17;
      const body = inline(block.text, ctx);
      if (!body.ok) return body;
      return {
        ok: true,
        html: `<h${block.level} style="${css([
          ["color", c.title],
          ["font-size", `${size}px`],
          ["line-height", "1.4"],
          ["font-weight", "700"],
          ["margin", "24px 0 12px"],
        ])}">${body.html}</h${block.level}>`,
      };
    }
    case "paragraph": {
      const body = inline(block.text, ctx);
      if (!body.ok) return body;
      return {
        ok: true,
        html: `<p style="${css([
          ["color", c.fg],
          ["font-size", "16px"],
          ["line-height", "1.75"],
          ["margin", "0 0 16px"],
        ])}">${withBreaks(body.html)}</p>`,
      };
    }
    case "quote": {
      const body = inline(block.text, ctx);
      if (!body.ok) return body;
      return {
        ok: true,
        html: `<blockquote style="${css([
          ["margin", "0 0 16px"],
          ["padding", "12px 16px"],
          ["border-left", c.accent.length > 0 ? `3px solid ${c.accent}` : ""],
          ["background-color", c.quote],
          ["color", c.muted],
          ["font-size", "15px"],
          ["line-height", "1.7"],
        ])}">${withBreaks(body.html)}</blockquote>`,
      };
    }
    case "list": {
      const items: string[] = [];
      for (const item of block.items) {
        const body = inline(item, ctx);
        if (!body.ok) return body;
        items.push(`<li style="${css([["margin", "4px 0"]])}">${body.html}</li>`);
      }
      const tag = block.ordered ? "ol" : "ul";
      return {
        ok: true,
        html: `<${tag} style="${css([
          ["margin", "0 0 16px"],
          ["padding-left", "22px"],
          ["color", c.fg],
          ["font-size", "16px"],
          ["line-height", "1.7"],
        ])}">${items.join("")}</${tag}>`,
      };
    }
    case "code":
      return {
        ok: true,
        html: `<pre style="${css([
          ["margin", "0 0 16px"],
          ["padding", "14px 16px"],
          ["background-color", c.code],
          ["color", c.fg],
          ["font-size", "13px"],
          ["line-height", "1.5"],
          ["white-space", "pre-wrap"],
          ["word-break", "break-word"],
        ])}"><code>${escapeHtml(block.text)}</code></pre>`,
      };
    case "divider":
      return {
        ok: true,
        html: `<hr style="${css([
          ["border", "none"],
          ["border-top", c.rule.length > 0 ? `1px solid ${c.rule}` : ""],
          ["margin", "22px 0"],
        ])}" />`,
      };
  }
}

function renderDocument(
  title: string,
  preheader: string,
  content: string,
  c: TokenColors,
): string {
  const hidden = css([
    ["display", "none!important"],
    ["font-size", "1px"],
    ["line-height", "1px"],
    ["max-height", "0"],
    ["max-width", "0"],
    ["opacity", "0"],
    ["overflow", "hidden"],
    ["mso-hide", "all"],
    ["color", c.bg],
  ]);
  const shell = css([
    ["margin", "0"],
    ["padding", "0"],
    ["background-color", c.bg],
  ]);
  return [
    "<!DOCTYPE html>",
    '<html lang="zh-CN">',
    "<head>",
    '<meta charset="utf-8" />',
    '<meta name="viewport" content="width=device-width, initial-scale=1" />',
    '<meta name="color-scheme" content="light dark" />',
    '<meta name="supported-color-schemes" content="light dark" />',
    `<title>${escapeHtml(title)}</title>`,
    "</head>",
    `<body style="${shell}">`,
    `<span style="${hidden}">${escapeHtml(preheader)}</span>`,
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="${shell}">`,
    '<tr><td align="center" style="padding:24px 12px;">',
    `<table role="presentation" width="${NEWSLETTER_CONTENT_WIDTH}" cellpadding="0" cellspacing="0" border="0" style="${css([
      ["width", "100%"],
      ["max-width", `${NEWSLETTER_CONTENT_WIDTH}px`],
      ["background-color", c.bg],
    ])}">`,
    `<tr><td style="${css([
      ["padding", "32px 28px"],
      ["font-family", FONT_STACK],
      ["color", c.fg],
      ["font-size", "16px"],
      ["line-height", "1.75"],
    ])}">`,
    content,
    "</td></tr>",
    "</table>",
    "</td></tr>",
    "</table>",
    "</body>",
    "</html>",
  ].join("\n");
}

export function compileNewsletterHtml(input: NewsletterCompileInput): NewsletterCompileResult {
  const subject = input.subject.trim();
  if (subject.length === 0 || subject.length > NEWSLETTER_MAX_SUBJECT_LENGTH) {
    return {
      ok: false,
      code: "NEWSLETTER_INVALID_INPUT",
      message: "subject must be a non-empty headline within the length limit",
    };
  }
  const preheader = input.preheader.trim();
  if (preheader.length > NEWSLETTER_MAX_PREHEADER_LENGTH) {
    return {
      ok: false,
      code: "NEWSLETTER_INVALID_INPUT",
      message: "preheader exceeds the 140 character limit",
    };
  }

  const assets = new Map<string, NewsletterAssetInput>();
  for (const asset of input.assets ?? []) assets.set(asset.id, asset);
  const ctx: RenderContext = { colors: colorsOf(input.tokens), assets, cidIds: [] };
  const heading = input.title !== undefined && input.title.trim().length > 0 ? input.title : subject;
  const parts = [
    `<h1 style="${css([
      ["color", ctx.colors.title],
      ["font-size", "26px"],
      ["line-height", "1.35"],
      ["font-weight", "700"],
      ["margin", "0 0 20px"],
    ])}">${escapeHtml(heading)}</h1>`,
  ];
  for (const block of parseMarkdown(input.markdown)) {
    const rendered = blockHtml(block, ctx);
    if (!rendered.ok) {
      return {
        ok: false,
        code: "MEDIA_ASSET_MISSING",
        message: `newsletter image ${rendered.assetId} is not available`,
        assetId: rendered.assetId,
      };
    }
    parts.push(rendered.html);
  }

  return {
    ok: true,
    subject,
    preheader,
    theme: input.theme,
    html: renderDocument(subject, preheader, parts.join("\n"), ctx.colors),
    text: buildPlainTextAlternative(input.markdown),
    cidIds: [...ctx.cidIds],
  };
}

export function buildPlainTextAlternative(markdown: string): string {
  const lines = markdown.replace(/\r\n?/g, "\n").split("\n");
  const output: string[] = [];
  let inFence = false;
  for (const raw of lines) {
    if (/^\s*(```|~~~)/.test(raw)) {
      inFence = !inFence;
      continue;
    }
    let line = raw;
    if (!inFence) {
      if (/^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/.test(line)) {
        output.push("");
        continue;
      }
      line = line
        .replace(/^\s*#{1,6}\s+/, "")
        .replace(/^\s*>\s?/, "")
        .replace(/^\s*[-*+]\s+/, "")
        .replace(/^\s*\d+[.)]\s+/, "")
        .replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, (_match, alt: string) =>
          alt.length > 0 ? `[图片：${alt}]` : "[图片]",
        );
    }
    line = line
      .replace(/`([^`]*)`/g, "$1")
      .replace(/\*\*([^*]+)\*\*/g, "$1")
      .replace(/\*([^*]+)\*/g, "$1")
      .replace(/~~([^~]+)~~/g, "$1")
      .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, "$1 ($2)");
    output.push(line);
  }
  return output.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

export { buildNewsletterEml } from "./newsletter-eml.ts";
export type { NewsletterEmlInput } from "./newsletter-eml.ts";
