// Wiki-link parser with exact markdown source offsets. Fenced code, inline
// code, bare URLs and markdown link targets are excluded so [[...]] inside
// them is never treated as a link. Unterminated or malformed brackets are
// skipped without throwing.

import type { WikiLink } from "./types.ts";

interface SourceSpan {
  start: number;
  end: number;
}

const BLOCK_PATTERNS: readonly RegExp[] = [
  /`[^`\n]+`/g, // inline code
  /https?:\/\/[^\s)\]<>"'，。；、]+/g, // bare URLs
  /\]\([^)\n]*\)/g, // markdown link / image destinations
];

function markSpan(blocked: boolean[], start: number, end: number): void {
  const from = Math.max(0, start);
  const to = Math.min(blocked.length, end);
  for (let index = from; index < to; index += 1) blocked[index] = true;
}

function fenceSpans(markdown: string): SourceSpan[] {
  const spans: SourceSpan[] = [];
  let offset = 0;
  let open: { start: number; char: string } | null = null;
  for (const line of markdown.split("\n")) {
    const lineStart = offset;
    const lineEnd = lineStart + line.length;
    const trimmed = line.trimStart();
    if (open === null) {
      const opener = /^(`{3,}|~{3,})/.exec(trimmed);
      if (opener) open = { start: lineStart, char: opener[1]![0]! };
    } else {
      const closer = /^(`{3,}|~{3,})\s*$/.exec(trimmed);
      if (closer && closer[1]![0] === open.char) {
        spans.push({ start: open.start, end: lineEnd });
        open = null;
      }
    }
    offset = lineEnd + 1;
  }
  if (open) spans.push({ start: open.start, end: markdown.length });
  return spans;
}

/** Marks every source index that code, URLs or markdown link targets occupy. */
export function buildBlockedMask(markdown: string): boolean[] {
  const blocked = Array.from({ length: markdown.length }, () => false);
  for (const span of fenceSpans(markdown)) markSpan(blocked, span.start, span.end);
  for (const pattern of BLOCK_PATTERNS) {
    for (const match of markdown.matchAll(pattern)) {
      const start = match.index ?? 0;
      markSpan(blocked, start, start + match[0].length);
    }
  }
  return blocked;
}

export function isBlockedRange(blocked: boolean[], start: number, end: number): boolean {
  for (let index = start; index < end; index += 1) {
    if (blocked[index]) return true;
  }
  return false;
}

export function parseWikiLinks(markdown: string): WikiLink[] {
  if (typeof markdown !== "string" || markdown.length === 0) return [];
  const blocked = buildBlockedMask(markdown);
  const links: WikiLink[] = [];
  let cursor = 0;
  while (cursor < markdown.length - 1) {
    const start = markdown.indexOf("[[", cursor);
    if (start < 0) break;
    cursor = start + 2;
    const close = markdown.indexOf("]]", start + 2);
    if (close < 0) break;
    if (isBlockedRange(blocked, start, close + 2)) continue;
    const content = markdown.slice(start + 2, close);
    if (content.includes("[[") || content.includes("\n") || content.includes("\r")) continue;
    const pipe = content.indexOf("|");
    const target = (pipe >= 0 ? content.slice(0, pipe) : content).trim();
    if (target.length === 0) continue;
    const label = pipe >= 0 ? content.slice(pipe + 1).trim() : "";
    links.push({
      start,
      end: close + 2,
      target,
      label: label.length > 0 ? label : null,
      raw: markdown.slice(start, close + 2),
    });
    cursor = close + 2;
  }
  return links;
}
