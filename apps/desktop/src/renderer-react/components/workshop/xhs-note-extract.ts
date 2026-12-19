// Pure text extraction helpers for platform-native Xiaohongshu and WeChat
// reading previews. Uses strictly real draft/variant content; never fabricates
// author names, avatars, timestamps, or engagement metrics.

export interface XhsNotePreviewData {
  title: string;
  paragraphs: string[];
  tags: string[];
  charCount: number;
}

const HASHTAG_RE = /#([^\s#.,!?;:，。！？；：、()（）【】[\]]{1,24})/g;
const IMAGE_MD_RE = /!\[[^\]]*\]\([^)]*\)/g;
const LINK_MD_RE = /\[([^\]]+)\]\([^)]+\)/g;

function cleanInlineMarkdown(line: string): string {
  return line
    .replace(IMAGE_MD_RE, "")
    .replace(LINK_MD_RE, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/__([^_]+)__/g, "$1")
    .replace(/(^|\s)\*([^*]+)\*(?=\s|$)/g, "$1$2")
    .replace(/^\s*>\s?/, "")
    .replace(/^\s*[-*+]\s+/, "• ")
    .trim();
}

function isPureTagLine(line: string): boolean {
  const stripped = line.replace(HASHTAG_RE, "").replace(/[\s,，、|/]+/g, "");
  return stripped.length === 0 && HASHTAG_RE.test(line);
}

export function extractXhsNotePreview(input: {
  title: string;
  markdown: string;
  variantTitle?: string;
  variantBody?: string;
}): XhsNotePreviewData {
  const rawBody = (input.variantBody ?? input.markdown ?? "").replace(/\r\n/g, "\n");
  const lines = rawBody.split("\n");

  let derivedTitle = (input.variantTitle ?? input.title ?? "").trim();
  const tags: string[] = [];
  const seenTags = new Set<string>();
  const paragraphs: string[] = [];
  let inCodeFence = false;
  let skippedLeadingH1 = false;

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (trimmed.startsWith("```")) {
      inCodeFence = !inCodeFence;
      continue;
    }
    if (inCodeFence) {
      if (trimmed.length > 0) paragraphs.push(trimmed);
      continue;
    }
    if (!trimmed || /^[-*_]{3,}$/.test(trimmed)) continue;

    const headingMatch = /^(#{1,6})\s+(.+)$/.exec(trimmed);
    if (headingMatch) {
      const headingText = cleanInlineMarkdown(headingMatch[2]!);
      if (headingMatch[1] === "#" && !skippedLeadingH1) {
        skippedLeadingH1 = true;
        if (!derivedTitle) {
          derivedTitle = headingText;
          continue;
        }
        if (headingText === derivedTitle) continue;
      }
      if (headingText) paragraphs.push(headingText);
      continue;
    }

    HASHTAG_RE.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = HASHTAG_RE.exec(trimmed)) !== null) {
      const tag = match[1]!.trim();
      if (tag && !seenTags.has(tag)) {
        seenTags.add(tag);
        tags.push(tag);
      }
    }
    HASHTAG_RE.lastIndex = 0;
    if (isPureTagLine(trimmed)) continue;

    const cleaned = cleanInlineMarkdown(trimmed).replace(HASHTAG_RE, "").replace(/\s{2,}/g, " ").trim();
    if (cleaned.length > 0) paragraphs.push(cleaned);
  }

  const charCount =
    derivedTitle.length +
    paragraphs.reduce((sum, p) => sum + p.length, 0) +
    tags.reduce((sum, t) => sum + t.length + 1, 0);

  return { title: derivedTitle, paragraphs, tags, charCount };
}

export function estimateReadingStats(markdown: string, title: string): {
  charCount: number;
  minutes: number;
} {
  const plain = `${title}\n${markdown}`
    .replace(IMAGE_MD_RE, "")
    .replace(LINK_MD_RE, "$1")
    .replace(/```[\s\S]*?```/g, (block) => block.replace(/```[^\n]*\n?/g, ""))
    .replace(/[#>*_`~-]+/g, " ")
    .replace(/\s+/g, "");
  const charCount = plain.length;
  const minutes = Math.max(1, Math.round(charCount / 380));
  return { charCount, minutes };
}

export function wechatHtmlStartsWithTitle(html: string, title: string): boolean {
  const cleanTitle = title.trim();
  if (!cleanTitle || !html.trim()) return false;
  const match = /<h1\b[^>]*>([\s\S]*?)<\/h1>/i.exec(html);
  if (!match) return false;
  const headingText = match[1]!.replace(/<[^>]+>/g, "").trim();
  return headingText === cleanTitle;
}
