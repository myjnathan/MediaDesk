// On-device editorial style check (iA Writer style). Fully deterministic: no
// LLM, no network, no mutation. Findings carry exact markdown source offsets so
// the editor can select the matched prose span. Fenced code, inline code, URLs
// and image syntax are excluded from analysis.

import { evaluateOpeningHook, HOOK_WINDOW_CHARS } from "./hook-check.ts";
import type { HookVerdict, OpeningHookReport } from "./hook-check.ts";

export { evaluateOpeningHook, HOOK_WINDOW_CHARS };
export type { HookVerdict, OpeningHookReport };

export type StyleCheckCode =
  | "CLICHE"
  | "FILLER"
  | "REDUNDANT_COLLOCATION"
  | "LONG_SENTENCE"
  | "REPEATED_OPENER";

export type StyleCheckSeverity = "warn" | "info";

export interface StyleFinding {
  code: StyleCheckCode;
  severity: StyleCheckSeverity;
  message: string;
  term: string;
  start: number;
  end: number;
}

export interface StyleStats {
  characters: number;
  sentences: number;
  averageSentenceLength: number;
  longSentences: number;
  longSentenceRatio: number;
}

export interface StyleCheckReport {
  findings: StyleFinding[];
  stats: StyleStats;
  hookSummary?: OpeningHookReport;
}

/** A sentence with more than this many non-whitespace characters is flagged. */
export const LONG_SENTENCE_THRESHOLD = 60;

const OPENER_LENGTH = 4;
const REPEATED_OPENER_THRESHOLD = 3;
const MAX_STYLE_FINDINGS = 200;

interface StyleRule {
  code: StyleCheckCode;
  severity: StyleCheckSeverity;
  pattern: RegExp;
  message: (term: string) => string;
}

const STYLE_RULES: readonly StyleRule[] = [
  {
    code: "CLICHE",
    severity: "warn",
    pattern: /众所周知|随着[^，。！？!?；;\n]{0,24}?的发展/g,
    message: (term) => `陈词滥调：${term}`,
  },
  {
    code: "FILLER",
    severity: "info",
    pattern: /其实|基本上|在一定程度上/g,
    message: (term) => `填充词：${term}`,
  },
  {
    code: "REDUNDANT_COLLOCATION",
    severity: "warn",
    pattern: /再次重申|提前预告/g,
    message: (term) => `语义重复：${term}`,
  },
];

interface SourceSpan {
  start: number;
  end: number;
}

interface ProseSentence {
  start: number;
  end: number;
}

const BLOCK_PATTERNS: readonly RegExp[] = [
  /`[^`\n]+`/g, // inline code
  /!\[[^\]]*\]\([^)]*\)/g, // image alt text + target
  /https?:\/\/[^\s)\]<>"'，。；、]+/g, // bare URLs
];

const SENTENCE_BOUNDARY = /[。！？!?；;…]+|\n+|\.(?=\s|$)/g;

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

function buildBlockedMask(markdown: string): boolean[] {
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

function buildProse(markdown: string, blocked: boolean[]): { prose: string; map: number[] } {
  const chars: string[] = [];
  const map: number[] = [];
  for (let index = 0; index < markdown.length; index += 1) {
    if (blocked[index]) continue;
    chars.push(markdown[index]!);
    map.push(index);
  }
  return { prose: chars.join(""), map };
}

function splitSentences(prose: string): ProseSentence[] {
  const sentences: ProseSentence[] = [];
  const push = (rawStart: number, rawEnd: number): void => {
    let start = rawStart;
    let end = rawEnd;
    while (start < end && /\s/.test(prose[start]!)) start += 1;
    while (end > start && /\s/.test(prose[end - 1]!)) end -= 1;
    if (end > start) sentences.push({ start, end });
  };
  SENTENCE_BOUNDARY.lastIndex = 0;
  let cursor = 0;
  let match: RegExpExecArray | null;
  while ((match = SENTENCE_BOUNDARY.exec(prose)) !== null) {
    push(cursor, match.index);
    cursor = match.index + match[0].length;
  }
  push(cursor, prose.length);
  return sentences;
}

function isUnblocked(blocked: boolean[], start: number, end: number): boolean {
  for (let index = start; index < end; index += 1) {
    if (blocked[index]) return false;
  }
  return true;
}

function nonWhitespaceLength(text: string): number {
  let count = 0;
  for (const char of text) {
    if (!/\s/.test(char)) count += 1;
  }
  return count;
}

function mapSentence(sentence: ProseSentence, map: number[]): SourceSpan {
  return { start: map[sentence.start]!, end: map[sentence.end - 1]! + 1 };
}

function compareCode(a: StyleCheckCode, b: StyleCheckCode): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

function collectTermFindings(markdown: string, blocked: boolean[]): StyleFinding[] {
  const findings: StyleFinding[] = [];
  for (const rule of STYLE_RULES) {
    const pattern = new RegExp(rule.pattern.source, rule.pattern.flags);
    for (const match of markdown.matchAll(pattern)) {
      const start = match.index ?? 0;
      const end = start + match[0].length;
      if (!isUnblocked(blocked, start, end)) continue;
      findings.push({
        code: rule.code,
        severity: rule.severity,
        message: rule.message(match[0]),
        term: match[0],
        start,
        end,
      });
    }
  }
  return findings;
}

export function runStyleCheck(markdown: string): StyleCheckReport {
  const blocked = buildBlockedMask(markdown);
  const { prose, map } = buildProse(markdown, blocked);
  const findings = collectTermFindings(markdown, blocked);
  const sentences = splitSentences(prose);

  let longSentences = 0;
  for (const sentence of sentences) {
    const text = prose.slice(sentence.start, sentence.end);
    const length = nonWhitespaceLength(text);
    if (length <= LONG_SENTENCE_THRESHOLD) continue;
    longSentences += 1;
    const span = mapSentence(sentence, map);
    findings.push({
      code: "LONG_SENTENCE",
      severity: "info",
      message: `句子过长（${length} 字，建议 ${LONG_SENTENCE_THRESHOLD} 字以内）`,
      term: text,
      start: span.start,
      end: span.end,
    });
  }

  const openerGroups = new Map<string, ProseSentence[]>();
  for (const sentence of sentences) {
    const opener = Array.from(prose.slice(sentence.start, sentence.end))
      .slice(0, OPENER_LENGTH)
      .join("");
    if ([...opener].length < 2) continue;
    const bucket = openerGroups.get(opener);
    if (bucket) bucket.push(sentence);
    else openerGroups.set(opener, [sentence]);
  }
  for (const [opener, bucket] of openerGroups) {
    if (bucket.length < REPEATED_OPENER_THRESHOLD) continue;
    const span = mapSentence(bucket[0]!, map);
    findings.push({
      code: "REPEATED_OPENER",
      severity: "info",
      message: `句式重复：${bucket.length} 个句子以「${opener}」开头`,
      term: opener,
      start: span.start,
      end: span.end,
    });
  }

  findings.sort((a, b) => a.start - b.start || a.end - b.end || compareCode(a.code, b.code));

  const characters = nonWhitespaceLength(prose);
  const sentenceCount = sentences.length;
  const report: StyleCheckReport = {
    findings: findings.slice(0, MAX_STYLE_FINDINGS),
    stats: {
      characters,
      sentences: sentenceCount,
      averageSentenceLength: sentenceCount === 0 ? 0 : characters / sentenceCount,
      longSentences,
      longSentenceRatio: sentenceCount === 0 ? 0 : longSentences / sentenceCount,
    },
  };
  if (characters > 0) report.hookSummary = evaluateOpeningHook(markdown);
  return report;
}
