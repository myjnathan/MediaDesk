import type { MarkdownBlock } from "./markdown.ts";

const IMAGE_RE = /!\[((?:\\.|[^\]\\])*)\]\(((?:\\.|\([^()\r\n]*\)|[^()\r\n\\])*)\)/g;
const ID_RE = /^(?:[0-9a-f]{8,}|[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}|(?=[A-Za-z0-9_-]*\d)[A-Za-z0-9_-]{12,})$/i;
const DEFAULT_ALT = "未命名";

function unescapeMd(value: string): string {
  return value.replace(/\\(.)/g, "$1");
}

function cleanMediaName(value: string): string {
  if (/[\\/]|%2f|%5c|^(?:data|blob|asset|file|javascript):/i.test(value.trim())) return "";
  let name = value.split(/[?#]/)[0];
  name = name.replace(/^[a-z][a-z0-9+.-]*:\/{0,2}/i, "");
  name = name.replace(/\.[A-Za-z0-9]{1,8}$/, "");
  name = name.replace(/[\p{Cc}[\]()`*]/gu, " ").replace(/\s+/g, " ").trim();
  return name.length > 24 ? name.slice(0, 24).trim() : name;
}

function safeMediaAlt(alt: string): string {
  const fromAlt = cleanMediaName(alt);
  if (fromAlt && !ID_RE.test(fromAlt)) return fromAlt;
  return DEFAULT_ALT;
}

function mapPlainText(text: string, map: (chunk: string) => string): string {
  let out = "";
  let start = 0;
  let i = 0;
  while (i < text.length) {
    if (text[i] !== "`") { i++; continue; }
    let ticks = 1;
    while (text[i + ticks] === "`") ticks++;
    let close = i + ticks;
    while (close < text.length) {
      if (text[close] !== "`") { close++; continue; }
      let run = 1;
      while (text[close + run] === "`") run++;
      if (run === ticks) break;
      close += run;
    }
    if (close >= text.length) break;
    out += map(text.slice(start, i)) + text.slice(i, close + ticks);
    i = close + ticks;
    start = i;
  }
  return out + map(text.slice(start));
}

function rewriteImagesText(
  text: string,
  onImage: (raw: string, alt: string, src: string) => string,
): string {
  return mapPlainText(text, (chunk) =>
    chunk.replace(IMAGE_RE, (raw: string, alt: string, src: string) => onImage(raw, alt, src)),
  );
}

function mapBlockTexts(blocks: MarkdownBlock[], rewrite: (text: string) => string): MarkdownBlock[] {
  return blocks.map((block): MarkdownBlock => {
    switch (block.type) {
      case "heading":
        return { ...block, text: rewrite(block.text) };
      case "paragraph":
        return { ...block, text: rewrite(block.text) };
      case "quote":
        return { ...block, text: rewrite(block.text) };
      case "list":
        return { ...block, items: block.items.map(rewrite) };
      default:
        return block;
    }
  });
}

export function prepareWechatMedia(
  blocks: MarkdownBlock[],
): { blocks: MarkdownBlock[]; pending: string[] } {
  const pending: string[] = [];
  let index = 0;
  const rewrite = (text: string): string =>
    rewriteImagesText(text, (raw, alt, src) => {
      index += 1;
      if (/^https:\/\//i.test(unescapeMd(src).trim())) return raw;
      const safeAlt = safeMediaAlt(alt);
      pending.push(`第 ${index} 张 · ${safeAlt}`);
      return `![${safeAlt}](pending:${index})`;
    });
  return { blocks: mapBlockTexts(blocks, rewrite), pending };
}

export function describeWechatMedia(blocks: MarkdownBlock[]): MarkdownBlock[] {
  const rewrite = (text: string): string =>
    rewriteImagesText(text, (_raw, alt) => `[图片：${safeMediaAlt(alt)}]`);
  return mapBlockTexts(blocks, rewrite);
}
