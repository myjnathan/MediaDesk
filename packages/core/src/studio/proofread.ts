// Fully local 校对 engine (错别字/易混词). Deterministic: no LLM, network,
// wall clock or mutation. Scanning reuses buildProtectedMask so fenced and
// inline code, URLs, asset:// images, wiki-links and HTML never produce
// findings. Applying a finding rewrites exactly its source span and throws
// instead of corrupting text when the offsets are stale or overlapping.

import { PROOFREAD_RULES } from "./proofread-rules.ts";
import { buildProtectedMask } from "./typography-mask.ts";

export interface ProofreadIgnoreEntry {
  ruleId: string;
  term: string;
}

export interface ProofreadFinding {
  id: string;
  ruleId: string;
  start: number;
  end: number;
  /** The wrong text currently in the draft. */
  before: string;
  /** The corrected replacement. */
  suggestion: string;
  message: string;
}

export interface ProofreadReport {
  findings: ProofreadFinding[];
  total: number;
  byRule: Record<string, number>;
}

export interface ProofreadHunk {
  start: number;
  end: number;
  before: string;
  suggestion: string;
}

export type ProofreadErrorCode = "PROOFREAD_STALE" | "PROOFREAD_INVALID";

export class ProofreadError extends Error {
  readonly code: ProofreadErrorCode;

  constructor(code: ProofreadErrorCode, message: string) {
    super(`ProofreadError: ${code}: ${message}`);
    this.name = "ProofreadError";
    this.code = code;
  }
}

const MAX_FINDINGS = 500;

interface RawMatch {
  ruleId: string;
  start: number;
  end: number;
  suggestion: string;
  note: string;
}

function spanFree(mask: boolean[], start: number, end: number): boolean {
  for (let index = start; index < end; index += 1) {
    if (mask[index]) return false;
  }
  return true;
}

function claim(claimed: boolean[], start: number, end: number): void {
  for (let index = start; index < end; index += 1) claimed[index] = true;
}

function isIgnored(ignore: readonly ProofreadIgnoreEntry[], ruleId: string, term: string): boolean {
  return ignore.some((entry) => entry.ruleId === ruleId && entry.term === term);
}

/** Scan draft markdown for curated confusions, skipping protected spans. */
export function scanProofread(
  markdown: string,
  ignore: readonly ProofreadIgnoreEntry[] = [],
): ProofreadReport {
  const mask = buildProtectedMask(markdown);
  const claimed = Array.from({ length: markdown.length }, () => false);
  const matches: RawMatch[] = [];

  for (const rule of PROOFREAD_RULES) {
    const pattern = new RegExp(rule.pattern.source, rule.pattern.flags);
    for (const match of markdown.matchAll(pattern)) {
      const start = match.index ?? 0;
      const end = start + match[0].length;
      if (end <= start) continue;
      if (!spanFree(mask, start, end)) continue;
      if (claimed.slice(start, end).some(Boolean)) continue;
      if (isIgnored(ignore, rule.id, match[0])) continue;
      claim(claimed, start, end);
      matches.push({ ruleId: rule.id, start, end, suggestion: rule.suggestion, note: rule.note });
    }
  }

  matches.sort((left, right) => {
    if (left.start !== right.start) return left.start - right.start;
    if (left.end !== right.end) return left.end - right.end;
    return left.ruleId < right.ruleId ? -1 : left.ruleId > right.ruleId ? 1 : 0;
  });

  const byRule: Record<string, number> = {};
  const findings: ProofreadFinding[] = matches.slice(0, MAX_FINDINGS).map((match, index) => {
    byRule[match.ruleId] = (byRule[match.ruleId] ?? 0) + 1;
    return {
      id: `proof-${index + 1}`,
      ruleId: match.ruleId,
      start: match.start,
      end: match.end,
      before: markdown.slice(match.start, match.end),
      suggestion: match.suggestion,
      message: match.note,
    };
  });

  return { findings, total: findings.length, byRule };
}

/**
 * Rewrite exactly the given spans, leaving every other byte unchanged. Throws
 * ProofreadError when a hunk is malformed, overlaps another hunk, or no longer
 * matches the current text (stale offsets after an edit).
 */
export function applyProofreadHunks(
  markdown: string,
  hunks: readonly ProofreadHunk[],
): string {
  const ordered = [...hunks].sort((left, right) =>
    left.start !== right.start ? left.start - right.start : left.end - right.end,
  );
  let output = "";
  let cursor = 0;
  for (const hunk of ordered) {
    if (
      !Number.isInteger(hunk.start) ||
      !Number.isInteger(hunk.end) ||
      hunk.start < 0 ||
      hunk.end < hunk.start ||
      hunk.end > markdown.length
    ) {
      throw new ProofreadError("PROOFREAD_INVALID", "hunk lies outside the document");
    }
    if (hunk.start < cursor) {
      throw new ProofreadError("PROOFREAD_STALE", "hunk overlaps a previous hunk");
    }
    if (typeof hunk.before !== "string" || typeof hunk.suggestion !== "string") {
      throw new ProofreadError("PROOFREAD_INVALID", "hunk is missing its before/suggestion");
    }
    if (markdown.slice(hunk.start, hunk.end) !== hunk.before) {
      throw new ProofreadError("PROOFREAD_STALE", "hunk no longer matches the current draft");
    }
    output += markdown.slice(cursor, hunk.start) + hunk.suggestion;
    cursor = hunk.end;
  }
  return output + markdown.slice(cursor);
}
