export type MarkdownBlock =
  | { type: "heading"; level: 1 | 2 | 3 | 4 | 5 | 6; text: string }
  | { type: "paragraph"; text: string }
  | { type: "list"; ordered: boolean; items: string[] }
  | { type: "quote"; text: string }
  | { type: "code"; lang?: string; text: string }
  | { type: "divider" };

const HEADING_RE = /^(#{1,6})\s+(.*)$/;
const UNORDERED_RE = /^\s*[-*+]\s+(.*)$/;
const ORDERED_RE = /^\s*\d+[.)]\s+(.*)$/;
const QUOTE_RE = /^\s*>\s?(.*)$/;
const DIVIDER_RE = /^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/;
const FENCE_RE = /^\s*(```|~~~)\s*([^\s`]*)\s*$/;

function isBlank(line: string): boolean {
  return line.trim().length === 0;
}

export function parseMarkdown(markdown: string): MarkdownBlock[] {
  const lines = markdown.replace(/\r\n?/g, "\n").split("\n");
  const blocks: MarkdownBlock[] = [];
  let index = 0;

  while (index < lines.length) {
    const line = lines[index]!;
    if (isBlank(line)) {
      index += 1;
      continue;
    }

    const fence = FENCE_RE.exec(line);
    if (fence) {
      const marker = fence[1]!;
      const lang = fence[2] ?? "";
      const body: string[] = [];
      index += 1;
      while (index < lines.length) {
        const current = lines[index]!;
        if (current.trim().startsWith(marker)) {
          index += 1;
          break;
        }
        body.push(current);
        index += 1;
      }
      const block: MarkdownBlock = { type: "code", text: body.join("\n") };
      if (lang.length > 0) block.lang = lang;
      blocks.push(block);
      continue;
    }

    if (DIVIDER_RE.test(line)) {
      blocks.push({ type: "divider" });
      index += 1;
      continue;
    }

    const heading = HEADING_RE.exec(line);
    if (heading) {
      const level = heading[1]!.length as 1 | 2 | 3 | 4 | 5 | 6;
      blocks.push({ type: "heading", level, text: heading[2]! });
      index += 1;
      continue;
    }

    const quote = QUOTE_RE.exec(line);
    if (quote) {
      const text: string[] = [];
      while (index < lines.length) {
        const match = QUOTE_RE.exec(lines[index]!);
        if (!match) break;
        text.push(match[1]!);
        index += 1;
      }
      blocks.push({ type: "quote", text: text.join("\n") });
      continue;
    }

    if (UNORDERED_RE.test(line) || ORDERED_RE.test(line)) {
      const pattern = ORDERED_RE.test(line) ? ORDERED_RE : UNORDERED_RE;
      const items: string[] = [];
      while (index < lines.length) {
        const match = pattern.exec(lines[index]!);
        if (!match) break;
        items.push(match[1]!);
        index += 1;
      }
      blocks.push({ type: "list", ordered: pattern === ORDERED_RE, items });
      continue;
    }

    const paragraph: string[] = [];
    while (index < lines.length) {
      const current = lines[index]!;
      if (
        isBlank(current) ||
        FENCE_RE.test(current) ||
        DIVIDER_RE.test(current) ||
        HEADING_RE.test(current) ||
        QUOTE_RE.test(current) ||
        UNORDERED_RE.test(current) ||
        ORDERED_RE.test(current)
      ) {
        break;
      }
      paragraph.push(current);
      index += 1;
    }
    blocks.push({ type: "paragraph", text: paragraph.join("\n") });
  }

  return blocks;
}

export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function renderNonCode(raw: string): string {
  let html = escapeHtml(raw);
  html = html.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  html = html.replace(/\*([^*]+)\*/g, "<em>$1</em>");
  html = html.replace(
    /\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g,
    '<a href="$2" rel="noopener noreferrer">$1</a>',
  );
  return html;
}

export function renderInlineHtml(text: string): string {
  const parts = text.split(/(`[^`]*`)/g);
  return parts
    .map((part) => {
      if (part.length >= 2 && part.startsWith("`") && part.endsWith("`")) {
        return `<code>${escapeHtml(part.slice(1, -1))}</code>`;
      }
      return renderNonCode(part);
    })
    .join("");
}

export function plainText(blocks: MarkdownBlock[]): string {
  const lines: string[] = [];
  for (const block of blocks) {
    if (block.type === "divider") continue;
    if (block.type === "list") {
      lines.push(...block.items);
    } else {
      lines.push(block.text);
    }
  }
  return lines.filter((line) => line.length > 0).join("\n");
}

export function countChars(text: string): number {
  return [...text].length;
}
