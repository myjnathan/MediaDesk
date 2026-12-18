// Zero-dependency, XSS-safe Markdown block & inline parser tailored for
// MediaDesk's Pi Assistant chat sidebar. Supports ATX headings, paragraphs,
// bullet/ordered lists, blockquotes, horizontal rules, GFM tables, fenced
// code blocks, bold, italic, strikethrough, inline code, and safe http(s) links.

export type InlineToken =
  | { type: "text"; text: string }
  | { type: "bold"; children: InlineToken[] }
  | { type: "italic"; children: InlineToken[] }
  | { type: "strike"; children: InlineToken[] }
  | { type: "code"; text: string }
  | { type: "link"; label: string; href: string };

export type MarkdownBlock =
  | { type: "heading"; level: 1 | 2 | 3 | 4; children: InlineToken[] }
  | { type: "paragraph"; children: InlineToken[] }
  | { type: "list"; ordered: boolean; items: InlineToken[][] }
  | { type: "blockquote"; lines: InlineToken[][] }
  | { type: "code"; language: string; code: string }
  | { type: "table"; headers: InlineToken[][]; rows: InlineToken[][][] }
  | { type: "hr" };

const SAFE_HREF_RE = /^https?:\/\/[^\s<>"]+$/i;

const INLINE_RE =
  /(`[^`\n]+`|\*\*[^*\n]+?\*\*|__[^_\n]+?__|~~[^~\n]+?~~|\*[^*\n]+?\*|\[([^\]\n]+)\]\(([^)\s]+)\))/g;

export function parseInlineMarkdown(text: string): InlineToken[] {
  const tokens: InlineToken[] = [];
  let cursor = 0;

  for (const match of text.matchAll(INLINE_RE)) {
    const start = match.index ?? 0;
    if (start > cursor) {
      tokens.push({ type: "text", text: text.slice(cursor, start) });
    }
    const raw = match[0];
    if (raw.startsWith("`") && raw.endsWith("`")) {
      tokens.push({ type: "code", text: raw.slice(1, -1) });
    } else if (
      (raw.startsWith("**") && raw.endsWith("**")) ||
      (raw.startsWith("__") && raw.endsWith("__"))
    ) {
      tokens.push({ type: "bold", children: parseInlineMarkdown(raw.slice(2, -2)) });
    } else if (raw.startsWith("~~") && raw.endsWith("~~")) {
      tokens.push({ type: "strike", children: parseInlineMarkdown(raw.slice(2, -2)) });
    } else if (raw.startsWith("*") && raw.endsWith("*")) {
      tokens.push({ type: "italic", children: parseInlineMarkdown(raw.slice(1, -1)) });
    } else if (raw.startsWith("[")) {
      const label = match[2] ?? raw;
      const href = match[3] ?? "";
      if (SAFE_HREF_RE.test(href)) {
        tokens.push({ type: "link", label, href });
      } else {
        tokens.push({ type: "text", text: label });
      }
    } else {
      tokens.push({ type: "text", text: raw });
    }
    cursor = start + raw.length;
  }

  if (cursor < text.length) {
    tokens.push({ type: "text", text: text.slice(cursor) });
  }
  return tokens.length > 0 ? tokens : [{ type: "text", text }];
}

function splitTableRow(line: string): string[] {
  const trimmed = line.trim().replace(/^\|/, "").replace(/\|$/, "");
  return trimmed.split("|").map((cell) => cell.trim());
}

function isTableSeparator(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed.includes("|")) return false;
  const cells = splitTableRow(trimmed);
  return cells.length > 0 && cells.every((cell) => /^:?-{3,}:?$/.test(cell));
}

function isBlockStart(line: string, nextLine: string | undefined): boolean {
  const trimmed = line.trim();
  if (trimmed.length === 0) return true;
  if (trimmed.startsWith("```")) return true;
  if (/^#{1,6}\s+/.test(trimmed)) return true;
  if (/^(?:-{3,}|\*{3,}|_{3,})$/.test(trimmed)) return true;
  if (/^>\s?/.test(trimmed)) return true;
  if (/^[-*+]\s+/.test(trimmed)) return true;
  if (/^\d+\.\s+/.test(trimmed)) return true;
  if (trimmed.includes("|") && nextLine !== undefined && isTableSeparator(nextLine)) return true;
  return false;
}

export function parseChatMarkdown(source: string): MarkdownBlock[] {
  const lines = source.replace(/\r\n?/g, "\n").split("\n");
  const blocks: MarkdownBlock[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i]!;
    const trimmed = line.trim();

    if (trimmed.length === 0) {
      i += 1;
      continue;
    }

    // Fenced code block
    const fenceMatch = /^```([A-Za-z0-9_-]*)/.exec(trimmed);
    if (fenceMatch) {
      const language = fenceMatch[1] ?? "";
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !lines[i]!.trim().startsWith("```")) {
        codeLines.push(lines[i]!);
        i += 1;
      }
      if (i < lines.length) i += 1;
      blocks.push({ type: "code", language, code: codeLines.join("\n") });
      continue;
    }

    // Horizontal rule
    if (/^(?:-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      blocks.push({ type: "hr" });
      i += 1;
      continue;
    }

    // ATX heading
    const headingMatch = /^(#{1,6})\s+(.+)$/.exec(trimmed);
    if (headingMatch) {
      const rawLevel = headingMatch[1]!.length;
      const level = (rawLevel <= 4 ? rawLevel : 4) as 1 | 2 | 3 | 4;
      blocks.push({
        type: "heading",
        level,
        children: parseInlineMarkdown(headingMatch[2]!.trim()),
      });
      i += 1;
      continue;
    }

    // GFM table
    if (trimmed.includes("|") && i + 1 < lines.length && isTableSeparator(lines[i + 1]!)) {
      const headers = splitTableRow(trimmed).map((cell) => parseInlineMarkdown(cell));
      i += 2;
      const rows: InlineToken[][][] = [];
      while (i < lines.length) {
        const rowLine = lines[i]!.trim();
        if (rowLine.length === 0 || !rowLine.includes("|")) break;
        const cells = splitTableRow(rowLine).map((cell) => parseInlineMarkdown(cell));
        while (cells.length < headers.length) cells.push([{ type: "text", text: "" }]);
        rows.push(cells.slice(0, headers.length));
        i += 1;
      }
      blocks.push({ type: "table", headers, rows });
      continue;
    }

    // Blockquote
    if (/^>\s?/.test(trimmed)) {
      const quoteLines: InlineToken[][] = [];
      while (i < lines.length && /^>\s?/.test(lines[i]!.trim())) {
        const body = lines[i]!.trim().replace(/^>\s?/, "");
        if (body.length > 0) quoteLines.push(parseInlineMarkdown(body));
        i += 1;
      }
      if (quoteLines.length > 0) blocks.push({ type: "blockquote", lines: quoteLines });
      continue;
    }

    // Unordered or ordered list
    const isUl = /^[-*+]\s+/.test(trimmed);
    const isOl = /^\d+\.\s+/.test(trimmed);
    if (isUl || isOl) {
      const items: InlineToken[][] = [];
      const itemPattern = isUl ? /^[-*+]\s+(.+)$/ : /^\d+\.\s+(.+)$/;
      while (i < lines.length) {
        const match = itemPattern.exec(lines[i]!.trim());
        if (!match) break;
        items.push(parseInlineMarkdown(match[1]!.trim()));
        i += 1;
      }
      blocks.push({ type: "list", ordered: isOl, items });
      continue;
    }

    // Paragraph (join consecutive plain lines until next block or empty line)
    const paraLines: string[] = [trimmed];
    i += 1;
    while (i < lines.length && !isBlockStart(lines[i]!, lines[i + 1])) {
      paraLines.push(lines[i]!.trim());
      i += 1;
    }
    blocks.push({ type: "paragraph", children: parseInlineMarkdown(paraLines.join("\n")) });
  }

  return blocks;
}

const GENERIC_TITLE_PATTERNS = [/^选题对比表/, /^工作台状态/, /^执行结果/];

function cleanTitleText(raw: string): string {
  return raw.replace(/[*_`~#>]/g, "").trim();
}

function isGenericTitle(title: string): boolean {
  return GENERIC_TITLE_PATTERNS.some((pattern) => pattern.test(title));
}

export function extractSuggestedTitle(markdown: string): string {
  const lines = markdown.replace(/\r\n?/g, "\n").split("\n").map((line) => line.trim());

  // 1) ATX headings (#..####), skipping generic meta section titles.
  for (const trimmed of lines) {
    const heading = /^#{1,4}\s+(.+)$/.exec(trimmed);
    if (!heading) continue;
    const title = cleanTitleText(heading[1]!);
    if (title.length >= 2 && !isGenericTitle(title)) return title.slice(0, 48);
  }

  // 2) Chinese book-title quotes 《...》 (4..42 chars).
  for (const trimmed of lines) {
    const match = /《([^《》\n]{4,42})》/.exec(trimmed);
    if (match) return match[1]!.trim();
  }

  // 3) Bold lead-in **...** (4..42 chars).
  for (const trimmed of lines) {
    const match = /^\*\*([^*\n]{4,42})\*\*/.exec(trimmed);
    if (match) {
      const title = cleanTitleText(match[1]!);
      if (title.length >= 4 && !isGenericTitle(title)) return title;
    }
  }

  // 4) Clean fallback: skip meta/structural lines, cut at sentence punctuation.
  for (const trimmed of lines) {
    if (trimmed.length < 4) continue;
    if (trimmed.startsWith("工作区为空")) continue;
    if (/^[|>]|^```|^[-*+]\s|^\d+\.\s/.test(trimmed)) continue;
    const cleaned = cleanTitleText(trimmed);
    if (cleaned.length < 4 || isGenericTitle(cleaned)) continue;
    const sentence = cleaned.split(/[。！？!?；;]/)[0]!.trim();
    return (sentence.length >= 4 ? sentence : cleaned).slice(0, 36);
  }

  return "Pi 助手生成草稿";
}
