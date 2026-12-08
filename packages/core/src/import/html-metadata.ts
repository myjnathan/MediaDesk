// Title, counts, warnings and image candidates for article import. Remote image
// sources are only described; this module never fetches anything.

import crypto from "node:crypto";
import type { ElementNode } from "./html-tree.ts";
import { collapse, textContent, walk } from "./html-tree.ts";
import type {
  ArticleImageCandidate,
  ArticleImportCounts,
  ArticleImportWarning,
} from "./types.ts";

const KNOWN_TAGS = new Set([
  "html",
  "body",
  "head",
  "title",
  "meta",
  "link",
  "base",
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
  "span",
  "br",
  "a",
  "img",
  "strong",
  "b",
  "em",
  "i",
  "u",
  "s",
  "del",
  "mark",
  "small",
  "sub",
  "sup",
  "font",
  "code",
  "time",
  "label",
  "video",
  "audio",
  "source",
  "picture",
  "svg",
  "path",
]);

function hashBytes(bytes: Uint8Array): string {
  return crypto.createHash("sha256").update(bytes).digest("hex");
}

function describeImageSource(src: string, alt: string): ArticleImageCandidate {
  const value = typeof src === "string" ? src.trim() : "";
  const label = typeof alt === "string" ? alt : "";
  if (/^data:/i.test(value)) {
    const comma = value.indexOf(",");
    const header = comma >= 0 ? value.slice(5, comma) : "";
    const payload = comma >= 0 ? value.slice(comma + 1) : "";
    const parts = header.split(";");
    const mime = (parts[0] ?? "").trim() || "application/octet-stream";
    const isBase64 = parts.some((part) => part.trim().toLowerCase() === "base64");
    let bytes: Uint8Array | null = null;
    if (isBase64 && payload.length > 0) {
      try {
        bytes = new Uint8Array(Buffer.from(payload, "base64"));
      } catch {
        bytes = null;
      }
    }
    const contentHash = bytes && bytes.length > 0 ? hashBytes(bytes) : "";
    return {
      src: value,
      kind: "data",
      alt: label,
      mime,
      byteSize: bytes ? bytes.length : 0,
      contentHash,
      importable: contentHash.length > 0,
    };
  }
  if (/^https?:/i.test(value)) {
    return { src: value, kind: "remote", alt: label, mime: "", byteSize: 0, contentHash: "", importable: false };
  }
  return { src: value, kind: "other", alt: label, mime: "", byteSize: 0, contentHash: "", importable: false };
}

export function collectTitle(root: ElementNode): string {
  let og = "";
  walk(root.children, (node) => {
    if (og.length > 0 || node.tag !== "meta") return;
    const key = (node.attrs.property ?? node.attrs.name ?? "").toLowerCase();
    if (key === "og:title") og = (node.attrs.content ?? "").trim();
  });
  if (og.length > 0) return og;
  let h1 = "";
  walk(root.children, (node) => {
    if (h1.length > 0 || node.tag !== "h1") return;
    h1 = collapse(textContent(node)).trim();
  });
  if (h1.length > 0) return h1;
  let title = "";
  walk(root.children, (node) => {
    if (title.length > 0 || node.tag !== "title") return;
    title = collapse(textContent(node)).trim();
  });
  return title;
}

export function collectCounts(root: ElementNode): ArticleImportCounts {
  const counts: ArticleImportCounts = {
    headings: 0,
    paragraphs: 0,
    images: 0,
    lists: 0,
    quotes: 0,
    codeBlocks: 0,
    links: 0,
  };
  walk(root.children, (node) => {
    const tag = node.tag;
    if (/^h[1-6]$/.test(tag)) counts.headings += 1;
    else if (tag === "p" && collapse(textContent(node)).trim().length > 0) counts.paragraphs += 1;
    else if (tag === "img") counts.images += 1;
    else if (tag === "ul" || tag === "ol") counts.lists += 1;
    else if (tag === "blockquote") counts.quotes += 1;
    else if (tag === "pre") counts.codeBlocks += 1;
    else if (tag === "a" && (node.attrs.href ?? "").trim().length > 0) counts.links += 1;
  });
  return counts;
}

export function collectImages(root: ElementNode): ArticleImageCandidate[] {
  const images: ArticleImageCandidate[] = [];
  walk(root.children, (node) => {
    if (node.tag !== "img") return;
    const candidate = describeImageSource(node.attrs.src ?? "", node.attrs.alt ?? "");
    if (candidate.src.length > 0) images.push(candidate);
  });
  return images;
}

export function collectWarnings(root: ElementNode): ArticleImportWarning[] {
  const warnings: ArticleImportWarning[] = [];
  walk(root.children, (node) => {
    if (KNOWN_TAGS.has(node.tag) || node.tag === "#root") return;
    const text = collapse(textContent(node)).trim().slice(0, 120);
    warnings.push({
      code: "UNKNOWN_TAG",
      tag: node.tag,
      text,
      message: text.length > 0 ? `未识别的标签 <${node.tag}>：按纯文本保留「${text}」` : `未识别的标签 <${node.tag}>：按纯文本保留`,
    });
  });
  return warnings;
}
