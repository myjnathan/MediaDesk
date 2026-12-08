// Protected-span masker for the typography normalizer: everything the rules
// must leave byte-identical (fences, frontmatter, inline code, URLs, images,
// wiki-links, HTML and $math$) is marked true before any rule runs.

interface Span {
  start: number;
  end: number;
}

function mark(mask: boolean[], span: Span): void {
  const from = Math.max(0, span.start);
  const to = Math.min(mask.length, span.end);
  for (let index = from; index < to; index += 1) mask[index] = true;
}

function fenceSpans(markdown: string): Span[] {
  const spans: Span[] = [];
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

function frontmatterSpan(markdown: string): Span | null {
  if (!markdown.startsWith("---")) return null;
  const end = markdown.indexOf("\n---", 3);
  if (end < 0) return null;
  const close = markdown.indexOf("\n", end + 1);
  return { start: 0, end: close < 0 ? markdown.length : close + 1 };
}

const PROTECTED_PATTERNS: readonly RegExp[] = [
  /`[^`\n]+`/g, // inline code
  /!\[[^\]]*\]\([^)]*\)/g, // image alt + target (asset:// etc.)
  /(?:https?|asset|file):\/\/[^\s)\]<>"'，。；、]+/g, // URLs and local schemes
  /\[\[[^\]\n]*\]\]/g, // wiki-links
  /<\/?[A-Za-z][^>\n]*>/g, // HTML tags
  /\$\$[\s\S]*?\$\$/g, // block math
  /\$[^$\n]+\$/g, // inline math
];

export function buildProtectedMask(markdown: string): boolean[] {
  const mask = Array.from({ length: markdown.length }, () => false);
  const frontmatter = frontmatterSpan(markdown);
  if (frontmatter) mark(mask, frontmatter);
  for (const span of fenceSpans(markdown)) mark(mask, span);
  for (const pattern of PROTECTED_PATTERNS) {
    for (const match of markdown.matchAll(pattern)) {
      const start = match.index ?? 0;
      mark(mask, { start, end: start + match[0].length });
    }
  }
  return mask;
}
