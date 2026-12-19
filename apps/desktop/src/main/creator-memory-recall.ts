// Relevance-only recall for creator memory. Keeps recall quiet by default:
// active rows return only on meaningful term overlap, expired corrections
// return only for explicit history questions, and the joined reply stays
// within 600 characters. Pure and independent of storage or IPC.

import type { CreatorMemoryRow } from "./creator-memory.ts";

const LATIN_WORD = /[a-z0-9]+/g;
const CJK_RUN = /[぀-ヿ㐀-䶿一-鿿豈-﫿가-힯]+/g;
const STOP_SINGLE = new Set([
  "我", "你", "他", "她", "它", "的", "了", "吗", "呢", "吧", "啊", "是", "在", "和",
  "与", "请", "帮", "写", "一", "个", "这", "那", "有", "没", "不", "就", "都", "也",
]);
const HISTORY_QUESTION =
  /(?:以前|之前|原来|原本|原先|过去|历史|曾经|改过|改成了|旧版|最早|早先|先前|上一版|之前的|原来的|曾经是|原来是)/;

function queryTokens(text: string): Set<string> {
  const tokens = new Set<string>();
  const normalized = text.normalize("NFC").toLowerCase();
  for (const match of normalized.matchAll(LATIN_WORD)) {
    const word = match[0]!;
    if (word.length >= 2) tokens.add(word);
  }
  for (const match of normalized.matchAll(CJK_RUN)) {
    const run = match[0]!;
    if (run.length === 1) {
      if (!STOP_SINGLE.has(run)) tokens.add(run);
      continue;
    }
    for (let i = 0; i + 1 < run.length; i += 1) tokens.add(run.slice(i, i + 2));
  }
  return tokens;
}

function sharedCount(tokens: ReadonlySet<string>, text: string): number {
  const rowTokens = queryTokens(text);
  let count = 0;
  for (const token of tokens) if (rowTokens.has(token)) count += 1;
  return count;
}

function clamp600(text: string): string {
  if (text.length <= 600) return text;
  let cut = text.slice(0, 599);
  if (/[\uD800-\uDBFF]$/.test(cut)) cut = cut.slice(0, -1);
  return `${cut}…`;
}

export function recallCreatorMemory(
  rows: readonly CreatorMemoryRow[],
  query: string,
): string {
  if (!Array.isArray(rows) || rows.length === 0 || typeof query !== "string") return "";
  const normalized = query.normalize("NFC").trim();
  if (normalized.length < 2) return "";
  const tokens = queryTokens(normalized);
  if (tokens.size === 0) return "";
  const historyQuestion = HISTORY_QUESTION.test(normalized);
  const matched = rows
    .map((row, index) => {
      if (!row || typeof row.text !== "string" || typeof row.at !== "string") return null;
      if (row.expired && !historyQuestion) return null;
      const rowText = row.text.normalize("NFC").toLowerCase();
      const direct = normalized.length >= 2
        ? rowText.includes(normalized.toLowerCase()) ? 1 : 0
        : STOP_SINGLE.has(normalized) ? 0 : rowText.includes(normalized) ? 1 : 0;
      const overlap = sharedCount(tokens, row.text) + direct;
      if (overlap <= 0) return null;
      const score = overlap * (row.expired ? (historyQuestion ? 2 : 0) : 3) + (row.expired ? 0 : 0.5);
      return { row, index, score };
    })
    .filter((item): item is { row: CreatorMemoryRow; index: number; score: number } => item !== null)
    .sort((a, b) => b.score - a.score || b.row.at.localeCompare(a.row.at) || a.index - b.index);
  if (matched.length === 0) return "";
  const lines: string[] = [];
  let used = 0;
  for (const { row } of matched) {
    let line = row.expired ? `（历史记录，已更正）${row.text}` : row.text;
    if (line.length > 600) line = clamp600(line);
    const addition = (lines.length > 0 ? 1 : 0) + line.length;
    if (used + addition > 600) {
      if (lines.length === 0) return clamp600(line);
      const remaining = 600 - used - 1;
      if (remaining >= 8) lines.push(clamp600(`${line.slice(0, remaining - 1)}…`).slice(0, remaining));
      break;
    }
    lines.push(line);
    used += addition;
  }
  return clamp600(lines.join("\n"));
}
