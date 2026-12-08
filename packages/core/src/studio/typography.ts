// Local Chinese typography normalizer (排版规范). Deterministic: no LLM,
// network, wall clock or randomness. Rules run against the original markdown
// and never edit fenced/inline code, frontmatter, URLs, asset:// images,
// wiki-links, HTML tags or $math$. Every edit is a hunk keyed by its original
// byte offsets so the editor can preview and apply an arbitrary subset.

import { buildProtectedMask } from "./typography-mask.ts";

export type TypographyRuleId =
  | "cjk-latin-spacing"
  | "fullwidth-punctuation"
  | "ellipsis"
  | "quotes"
  | "whitespace"
  | "punctuation-collapse";

export interface TypographyRule {
  id: TypographyRuleId;
  label: string;
  description: string;
}

export const TYPOGRAPHY_RULES: readonly TypographyRule[] = [
  {
    id: "cjk-latin-spacing",
    label: "中英文间距",
    description: "在汉字与拉丁字母/数字之间加入一个空格（盘古之白）。",
  },
  {
    id: "fullwidth-punctuation",
    label: "全角标点",
    description: "把紧邻汉字的半角 , : ; ? ! 转为全角，保护小数、版本号、时间与邮箱。",
  },
  {
    id: "ellipsis",
    label: "省略号",
    description: "把 ... 规范为 ……。",
  },
  {
    id: "quotes",
    label: "引号",
    description: "把直引号 \" 规范为中文弯引号 “ ”。",
  },
  {
    id: "whitespace",
    label: "空白清理",
    description: "清理多余空格、行尾空格、连续空行与标点两侧的空格。",
  },
  {
    id: "punctuation-collapse",
    label: "重复标点",
    description: "把 ！！，， 等连续重复的标点合并为一个。",
  },
];

const RULE_ORDER: readonly TypographyRuleId[] = TYPOGRAPHY_RULES.map((rule) => rule.id);

export const DEFAULT_TYPOGRAPHY_RULES: Record<TypographyRuleId, boolean> = {
  "cjk-latin-spacing": true,
  "fullwidth-punctuation": true,
  ellipsis: true,
  quotes: true,
  whitespace: true,
  "punctuation-collapse": true,
};

export type TypographyCounts = Record<TypographyRuleId, number>;

export type TypographyHunkKind = "insert" | "replace" | "delete";

export interface TypographyHunk {
  id: string;
  rule: TypographyRuleId;
  kind: TypographyHunkKind;
  /** Start offset in the original markdown (inclusive). */
  start: number;
  /** End offset in the original markdown (exclusive); inserts have start === end. */
  end: number;
  before: string;
  after: string;
}

export interface TypographyReport {
  before: string;
  after: string;
  hunks: TypographyHunk[];
  counts: TypographyCounts;
}

export function isTypographyRuleId(value: unknown): value is TypographyRuleId {
  return typeof value === "string" && (RULE_ORDER as readonly string[]).includes(value);
}

export { buildProtectedMask } from "./typography-mask.ts";

const HAN = /[㐀-䶿一-鿿豈-﫿]/;
const WORD = /[A-Za-z0-9]/;
const GLUE = new Set(["+", "#", "@", "&", "%", "_"]);
const HALF_TO_FULL: Record<string, string> = {
  ",": "，",
  ":": "：",
  ";": "；",
  "?": "？",
  "!": "！",
};
const COLLAPSIBLE = new Set(["。", "，", "、", "；", "：", "？", "！", ",", ";", ":", "?", "!"]);
const FULLWIDTH_PUNCT = new Set(["。", "，", "、", "；", "：", "？", "！"]);
const CJK_CLOSERS = new Set(["。", "，", "、", "；", "：", "？", "！", "）", "》", "」", "』", "】", "”", "’", "…", ",", ";", ":", "?", "!"]);
const CJK_OPENERS = new Set(["（", "《", "「", "『", "【", "“", "‘"]);

interface Span {
  start: number;
  end: number;
}

function isCjk(char: string | undefined): boolean {
  return char !== undefined && HAN.test(char);
}

function isWord(char: string | undefined): boolean {
  return char !== undefined && WORD.test(char);
}

interface DraftHunk {
  rule: TypographyRuleId;
  start: number;
  end: number;
  after: string;
}

function spanFree(mask: boolean[], span: Span): boolean {
  for (let index = span.start; index < span.end; index += 1) {
    if (mask[index]) return false;
  }
  return true;
}

function claimRange(claimed: boolean[], span: Span): void {
  const from = Math.max(0, span.start);
  const to = Math.min(claimed.length, span.end);
  for (let index = from; index < to; index += 1) claimed[index] = true;
}

function punctuationCollapse(
  markdown: string,
  blocked: boolean[],
  claimed: boolean[],
  edits: DraftHunk[],
): void {
  for (let index = 0; index < markdown.length; index += 1) {
    const char = markdown[index]!;
    if (!COLLAPSIBLE.has(char) || blocked[index]) continue;
    let end = index + 1;
    while (end < markdown.length && markdown[end] === char) end += 1;
    const span = { start: index, end };
    if (end - index >= 2 && spanFree(blocked, span)) {
      const left = markdown[index - 1];
      const right = markdown[end];
      const qualifies = FULLWIDTH_PUNCT.has(char) || isCjk(left) || isCjk(right);
      if (qualifies) {
        claimRange(claimed, { start: index + 1, end });
        edits.push({
          rule: "punctuation-collapse",
          start: index + 1,
          end,
          after: "",
        });
      }
    }
    index = end - 1;
  }
}

function ellipsis(
  markdown: string,
  blocked: boolean[],
  claimed: boolean[],
  edits: DraftHunk[],
): void {
  for (const match of markdown.matchAll(/\.{3,}/g)) {
    const start = match.index ?? 0;
    const span = { start, end: start + match[0].length };
    if (!spanFree(blocked, span) || claimed.slice(start, span.end).some(Boolean)) continue;
    claimRange(claimed, span);
    edits.push({ rule: "ellipsis", start, end: span.end, after: "……" });
  }
  for (const match of markdown.matchAll(/…+/g)) {
    const start = match.index ?? 0;
    const span = { start, end: start + match[0].length };
    if (match[0].length === 2) continue;
    if (!spanFree(blocked, span) || claimed.slice(start, span.end).some(Boolean)) continue;
    claimRange(claimed, span);
    edits.push({ rule: "ellipsis", start, end: span.end, after: "……" });
  }
}

function quotes(
  markdown: string,
  blocked: boolean[],
  claimed: boolean[],
  edits: DraftHunk[],
): void {
  let opening = true;
  for (let index = 0; index < markdown.length; index += 1) {
    if (markdown[index] !== '"' || blocked[index] || claimed[index]) continue;
    claimRange(claimed, { start: index, end: index + 1 });
    edits.push({
      rule: "quotes",
      start: index,
      end: index + 1,
      after: opening ? "“" : "”",
    });
    opening = !opening;
  }
}

function fullwidthPunctuation(
  markdown: string,
  blocked: boolean[],
  claimed: boolean[],
  edits: DraftHunk[],
): void {
  for (let index = 0; index < markdown.length; index += 1) {
    const char = markdown[index]!;
    const replacement = HALF_TO_FULL[char];
    if (!replacement || blocked[index] || claimed[index]) continue;
    const left = markdown[index - 1];
    const right = markdown[index + 1];
    if (!isCjk(left) && !isCjk(right)) continue;
    claimRange(claimed, { start: index, end: index + 1 });
    edits.push({ rule: "fullwidth-punctuation", start: index, end: index + 1, after: replacement });
  }
}

function cjkLatinSpacing(
  markdown: string,
  blocked: boolean[],
  edits: DraftHunk[],
): void {
  for (let index = 1; index < markdown.length; index += 1) {
    if (blocked[index - 1] || blocked[index]) continue;
    const left = markdown[index - 1]!;
    const right = markdown[index]!;
    if (/\s/.test(left) || /\s/.test(right)) continue;
    let trigger = (isCjk(left) && isWord(right)) || (isWord(left) && isCjk(right));
    if (!trigger && isCjk(right) && GLUE.has(left)) {
      let scan = index - 2;
      while (scan >= 0 && GLUE.has(markdown[scan]!)) scan -= 1;
      trigger = scan >= 0 && isWord(markdown[scan]);
    }
    if (!trigger && isCjk(left) && GLUE.has(right)) {
      let scan = index + 1;
      while (scan < markdown.length && GLUE.has(markdown[scan]!)) scan += 1;
      trigger = scan < markdown.length && isWord(markdown[scan]);
    }
    if (trigger) edits.push({ rule: "cjk-latin-spacing", start: index, end: index, after: " " });
  }
}

function whitespaceCleanup(
  markdown: string,
  blocked: boolean[],
  claimed: boolean[],
  edits: DraftHunk[],
): void {
  for (let index = 0; index < markdown.length; index += 1) {
    if (markdown[index] !== " ") continue;
    let end = index + 1;
    while (end < markdown.length && markdown[end] === " ") end += 1;
    const span = { start: index, end };
    const prev = markdown[index - 1];
    const next = markdown[end];
    const leading = index === 0 || prev === "\n";
    const trailing = end >= markdown.length || next === "\n";
    let after: string | null = null;
    if (spanFree(blocked, span) && !claimed.slice(index, end).some(Boolean)) {
      if (trailing) after = "";
      else if (!leading && ((next !== undefined && CJK_CLOSERS.has(next)) || (prev !== undefined && CJK_OPENERS.has(prev)))) {
        after = "";
      } else if (!leading && end - index >= 2) {
        after = " ";
      }
    }
    if (after !== null && after !== markdown.slice(index, end) && (!trailing || end > index)) {
      claimRange(claimed, span);
      edits.push({ rule: "whitespace", start: index, end, after });
    }
    index = end - 1;
  }
  for (const match of markdown.matchAll(/\n{3,}/g)) {
    const start = match.index ?? 0;
    const span = { start, end: start + match[0].length };
    if (!spanFree(blocked, span)) continue;
    edits.push({ rule: "whitespace", start, end: span.end, after: "\n\n" });
  }
}

function sortOrder(left: DraftHunk, right: DraftHunk): number {
  if (left.start !== right.start) return left.start - right.start;
  if (left.end !== right.end) return left.end - right.end;
  return RULE_ORDER.indexOf(left.rule) - RULE_ORDER.indexOf(right.rule);
}

export function normalizeTypography(
  markdown: string,
  enabled: Partial<Record<TypographyRuleId, boolean>> = {},
): TypographyReport {
  const active = (id: TypographyRuleId): boolean => enabled[id] !== false;
  const blocked = buildProtectedMask(markdown);
  const claimed = Array.from({ length: markdown.length }, () => false);
  const edits: DraftHunk[] = [];
  if (active("punctuation-collapse")) punctuationCollapse(markdown, blocked, claimed, edits);
  if (active("ellipsis")) ellipsis(markdown, blocked, claimed, edits);
  if (active("quotes")) quotes(markdown, blocked, claimed, edits);
  if (active("fullwidth-punctuation")) fullwidthPunctuation(markdown, blocked, claimed, edits);
  if (active("cjk-latin-spacing")) cjkLatinSpacing(markdown, blocked, edits);
  if (active("whitespace")) whitespaceCleanup(markdown, blocked, claimed, edits);

  edits.sort(sortOrder);
  const counts = Object.fromEntries(RULE_ORDER.map((id) => [id, 0])) as TypographyCounts;
  const hunks: TypographyHunk[] = edits.map((edit, index) => {
    const before = markdown.slice(edit.start, edit.end);
    counts[edit.rule] += 1;
    return {
      id: `typo-${index + 1}`,
      rule: edit.rule,
      kind: before.length === 0 ? "insert" : edit.after.length === 0 ? "delete" : "replace",
      start: edit.start,
      end: edit.end,
      before,
      after: edit.after,
    };
  });
  const after = applyTypographyHunks(
    markdown,
    hunks,
    hunks.map((hunk) => hunk.id),
  );
  return { before: markdown, after, hunks, counts };
}

export function applyTypographyHunks(
  markdown: string,
  hunks: readonly TypographyHunk[],
  acceptedIds: readonly string[],
): string {
  const accepted = new Set(acceptedIds);
  const chosen = hunks.filter((hunk) => accepted.has(hunk.id)).sort(sortOrder);
  let output = "";
  let cursor = 0;
  for (const hunk of chosen) {
    if (hunk.start < cursor || hunk.end < hunk.start || hunk.end > markdown.length) {
      throw new Error(`typography hunk ${hunk.id} overlaps or lies outside the document`);
    }
    if (markdown.slice(hunk.start, hunk.end) !== hunk.before) {
      throw new Error(`typography hunk ${hunk.id} does not match the current draft`);
    }
    output += markdown.slice(cursor, hunk.start) + hunk.after;
    cursor = hunk.end;
  }
  return output + markdown.slice(cursor);
}
