// Deterministic HTML → Markdown rendering for article import. The converter
// flattens WeChat's nested <section> wrappers and strips styles/classes before
// emitting clean markdown. It is pure and offline; remote image sources are
// described for display but never fetched.

import type { HtmlToken } from "./html-tokenizer.ts";
import type { ElementNode, HtmlNode } from "./html-tree.ts";
import { buildTree, collapse, normalizeInline, textContent } from "./html-tree.ts";
import {
  collectCounts,
  collectImages,
  collectTitle,
  collectWarnings,
} from "./html-metadata.ts";
import type {
  ArticleImageCandidate,
  ArticleImportCounts,
  ArticleImportWarning,
} from "./types.ts";

const BLOCK_TAGS = new Set([
  "html",
  "body",
  "head",
  "title",
  "p",
  "div",
  "section",
  "article",
  "main",
  "header",
  "footer",
  "nav",
  "aside",
  "figure",
  "figcaption",
  "ul",
  "ol",
  "li",
  "blockquote",
  "pre",
  "hr",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "table",
  "thead",
  "tbody",
  "tfoot",
  "tr",
  "td",
  "th",
  "dl",
  "dt",
  "dd",
  "form",
  "fieldset",
]);

const TRANSPARENT_BLOCK_TAGS = new Set([
  "html",
  "body",
  "div",
  "section",
  "article",
  "main",
  "header",
  "footer",
  "nav",
  "aside",
  "figure",
  "figcaption",
  "table",
  "thead",
  "tbody",
  "tfoot",
  "tr",
  "td",
  "th",
  "dl",
  "dt",
  "dd",
  "form",
  "fieldset",
]);

interface RenderCtx {
  quoteDepth: number;
  listDepth: number;
}

function renderInlineElement(node: ElementNode, ctx: RenderCtx): string {
  const tag = node.tag;
  if (tag === "img") {
    const src = (node.attrs.src ?? "").trim();
    if (src.length === 0) return "";
    const alt = (node.attrs.alt ?? "").replace(/\]/g, "\\]");
    return `![${alt}](${src})`;
  }
  if (tag === "br") return "\n";
  if (tag === "a") {
    const text = normalizeInline(renderInline(node.children, ctx));
    const href = (node.attrs.href ?? "").trim();
    if (href.length === 0) return text;
    return `[${text}](${href})`;
  }
  if (tag === "strong" || tag === "b") return `**${renderInline(node.children, ctx)}**`;
  if (tag === "em" || tag === "i") return `*${renderInline(node.children, ctx)}*`;
  if (tag === "del" || tag === "s") return `~~${renderInline(node.children, ctx)}~~`;
  if (tag === "code") return `\`${normalizeInline(renderInline(node.children, ctx))}\``;
  const blocks = renderBlocks(node.children, ctx);
  if (blocks.length > 0) return blocks.join(" ");
  return renderInline(node.children, ctx);
}

function renderInline(nodes: HtmlNode[], ctx: RenderCtx): string {
  let out = "";
  for (const node of nodes) {
    if (node.kind === "text") out += collapse(node.value);
    else out += renderInlineElement(node, ctx);
  }
  return out;
}

function renderPre(node: ElementNode): string {
  const codeChild = node.children.find(
    (child): child is ElementNode => child.kind === "element" && child.tag === "code",
  );
  const source = codeChild ?? node;
  let raw = textContent(source).replace(/\r\n?/g, "\n");
  raw = raw.replace(/^\n+/, "").replace(/\n+$/, "");
  if (raw.trim().length === 0) return "";
  const classText = `${node.attrs.class ?? ""} ${codeChild?.attrs.class ?? ""}`;
  const match = /(?:language-|lang-)([a-zA-Z0-9_+#.-]+)/.exec(classText);
  const lang = match ? match[1]!.toLowerCase() : "";
  return `\`\`\`${lang}\n${raw}\n\`\`\``;
}

function renderList(node: ElementNode, ctx: RenderCtx): string {
  const ordered = node.tag === "ol";
  const startAttr = Number.parseInt(node.attrs.start ?? "1", 10);
  let index = Number.isFinite(startAttr) && startAttr > 0 ? startAttr : 1;
  const indent = "  ".repeat(ctx.listDepth);
  const lines: string[] = [];
  for (const child of node.children) {
    if (child.kind !== "element" || child.tag !== "li") {
      const extra = renderBlocks([child], ctx);
      for (const block of extra) lines.push(`${indent}${normalizeInline(block)}`);
      continue;
    }
    const own: HtmlNode[] = [];
    const subs: ElementNode[] = [];
    for (const grand of child.children) {
      if (grand.kind === "element" && (grand.tag === "ul" || grand.tag === "ol")) subs.push(grand);
      else own.push(grand);
    }
    const itemBlocks = renderBlocks(own, ctx);
    const block = itemBlocks.length > 0 ? itemBlocks : [""];
    const marker = ordered ? `${index}.` : "-";
    const [first = "", ...rest] = block[0]!.split("\n");
    lines.push(`${indent}${marker} ${normalizeInline(first)}`.trimEnd());
    for (const restLine of rest) {
      const line = normalizeInline(restLine);
      if (line.length > 0) lines.push(`${indent}  ${line}`);
    }
    for (const extraBlock of block.slice(1)) {
      const line = normalizeInline(extraBlock);
      if (line.length > 0) lines.push(`${indent}  ${line}`);
    }
    for (const sub of subs) lines.push(renderList(sub, { ...ctx, listDepth: ctx.listDepth + 1 }));
    index += 1;
  }
  return lines.join("\n");
}

function renderBlock(node: ElementNode, ctx: RenderCtx): string[] {
  const tag = node.tag;
  if (tag === "head" || tag === "title" || tag === "meta" || tag === "link" || tag === "base") return [];
  if (tag === "hr") return ["---"];
  if (TRANSPARENT_BLOCK_TAGS.has(tag)) return renderBlocks(node.children, ctx);
  if (tag === "p") {
    const text = normalizeInline(renderInline(node.children, ctx));
    return text.length > 0 ? [text] : [];
  }
  if (/^h[1-6]$/.test(tag)) {
    const level = Number.parseInt(tag.slice(1), 10);
    const text = normalizeInline(renderInline(node.children, ctx));
    return text.length > 0 ? [`${"#".repeat(level)} ${text}`] : [];
  }
  if (tag === "ul" || tag === "ol") {
    const list = renderList(node, ctx);
    return list.length > 0 ? [list] : [];
  }
  if (tag === "blockquote") {
    const inner = renderBlocks(node.children, { ...ctx, quoteDepth: ctx.quoteDepth + 1 });
    if (inner.length === 0) return [];
    const joined = inner.join("\n\n");
    return [joined.split("\n").map((line) => (line.length > 0 ? `> ${line}` : ">")).join("\n")];
  }
  if (tag === "pre") {
    const code = renderPre(node);
    return code.length > 0 ? [code] : [];
  }
  if (tag === "li") return renderBlocks(node.children, ctx);
  return renderBlocks(node.children, ctx);
}

function renderBlocks(nodes: HtmlNode[], ctx: RenderCtx): string[] {
  const blocks: string[] = [];
  let inline = "";
  const flush = (): void => {
    const text = normalizeInline(inline);
    inline = "";
    if (text.length > 0) blocks.push(text);
  };
  for (const node of nodes) {
    if (node.kind === "text") {
      inline += collapse(node.value);
      continue;
    }
    if (BLOCK_TAGS.has(node.tag)) {
      flush();
      blocks.push(...renderBlock(node, ctx));
    } else {
      inline += renderInlineElement(node, ctx);
    }
  }
  flush();
  return blocks;
}

export interface MarkdownResult {
  title: string;
  markdown: string;
  counts: ArticleImportCounts;
  warnings: ArticleImportWarning[];
  images: ArticleImageCandidate[];
}

export function tokensToMarkdown(tokens: HtmlToken[]): MarkdownResult {
  const root = buildTree(tokens);
  const blocks = renderBlocks(root.children, { quoteDepth: 0, listDepth: 0 });
  return {
    title: collectTitle(root),
    markdown: blocks.join("\n\n").trim(),
    counts: collectCounts(root),
    warnings: collectWarnings(root),
    images: collectImages(root),
  };
}
