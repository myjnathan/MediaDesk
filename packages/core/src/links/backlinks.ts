// Deterministic backlink and unlinked-mention scanners plus span conversion.
// Everything runs locally against the provided draft markdown.

import { buildBlockedMask, isBlockedRange, parseWikiLinks } from "./parse.ts";
import {
  LinksError,
  type BacklinkMention,
  type ConvertMentionInput,
  type ConvertMentionResult,
  type LinkableDraft,
  type UnlinkedMention,
} from "./types.ts";

const CONTEXT_MAX = 120;
const CONTEXT_PADDING = 48;

function compareText(a: string, b: string): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

function draftTitleOf(draft: LinkableDraft): string {
  return typeof draft.title === "string" ? draft.title.trim() : "";
}

function markdownOf(draft: LinkableDraft): string {
  return typeof draft.markdown === "string" ? draft.markdown : "";
}

/** Resolves a wiki-link target by exact draft id first, then trimmed exact title. */
function resolveLinkTarget(
  target: string,
  drafts: readonly LinkableDraft[],
): LinkableDraft | null {
  const needle = target.trim();
  if (needle.length === 0) return null;
  for (const draft of drafts) {
    if (draft.id === needle) return draft;
  }
  for (const draft of drafts) {
    if (draftTitleOf(draft) === needle) return draft;
  }
  return null;
}

function containsLinkSyntax(value: string): boolean {
  for (const char of value) {
    if (char === "[" || char === "]" || char === "|" || char === "\n" || char === "\r") {
      return true;
    }
  }
  return false;
}

function markWikiLinkSpans(blocked: boolean[], markdown: string): void {
  for (const link of parseWikiLinks(markdown)) {
    for (let index = link.start; index < link.end; index += 1) blocked[index] = true;
  }
}

function contextOf(markdown: string, start: number, end: number): string {
  const lineStart = markdown.lastIndexOf("\n", start - 1) + 1;
  const newline = markdown.indexOf("\n", end);
  const lineEnd = newline < 0 ? markdown.length : newline;
  let from = lineStart;
  let to = lineEnd;
  if (to - from > CONTEXT_MAX) {
    from = Math.max(lineStart, start - CONTEXT_PADDING);
    to = Math.min(lineEnd, end + CONTEXT_PADDING);
    if (to - from > CONTEXT_MAX) to = Math.min(to, from + CONTEXT_MAX);
  }
  let text = markdown.slice(from, to).replace(/\s+/g, " ").trim();
  if (from > lineStart) text = `…${text}`;
  if (to < lineEnd) text = `${text}…`;
  return text;
}

/** Drafts whose wiki-links resolve to the target, one entry per link occurrence. */
export function collectBacklinks(
  target: LinkableDraft,
  drafts: readonly LinkableDraft[],
): BacklinkMention[] {
  const mentions: BacklinkMention[] = [];
  for (const draft of drafts) {
    if (draft.id === target.id) continue;
    const markdown = markdownOf(draft);
    if (!markdown.includes("[[")) continue;
    for (const link of parseWikiLinks(markdown)) {
      const resolved = resolveLinkTarget(link.target, drafts);
      if (!resolved || resolved.id !== target.id) continue;
      mentions.push({
        draftId: draft.id,
        draftTitle: draftTitleOf(draft),
        start: link.start,
        end: link.end,
        target: link.target,
        label: link.label,
        context: contextOf(markdown, link.start, link.end),
      });
    }
  }
  return mentions.sort(
    (a, b) => compareText(a.draftId, b.draftId) || a.start - b.start,
  );
}

/** Plain-text occurrences of the target's title outside code/URL/wiki-link spans. */
export function collectUnlinkedMentions(
  target: LinkableDraft,
  drafts: readonly LinkableDraft[],
): UnlinkedMention[] {
  const title = draftTitleOf(target);
  if (title.length === 0) return [];
  const mentions: UnlinkedMention[] = [];
  for (const draft of drafts) {
    if (draft.id === target.id) continue;
    const markdown = markdownOf(draft);
    if (!markdown.includes(title)) continue;
    const blocked = buildBlockedMask(markdown);
    markWikiLinkSpans(blocked, markdown);
    let index = markdown.indexOf(title);
    while (index >= 0) {
      const end = index + title.length;
      if (!isBlockedRange(blocked, index, end)) {
        mentions.push({
          draftId: draft.id,
          draftTitle: draftTitleOf(draft),
          start: index,
          end,
          text: markdown.slice(index, end),
          context: contextOf(markdown, index, end),
        });
      }
      index = markdown.indexOf(title, index + 1);
    }
  }
  return mentions.sort(
    (a, b) => compareText(a.draftId, b.draftId) || a.start - b.start,
  );
}

/**
 * Replaces exactly the matched plain-text span with `[[targetId|original]]`.
 * Stale offsets, overlapping code/URL/wiki-link spans or an unlinkable target
 * throw INVALID_PAYLOAD without changing the input markdown.
 */
export function convertMention(
  markdown: string,
  input: ConvertMentionInput,
): ConvertMentionResult {
  if (typeof markdown !== "string") {
    throw new LinksError("INVALID_PAYLOAD", "markdown must be a string");
  }
  const { start, end, expectedText } = input;
  if (
    typeof start !== "number" ||
    typeof end !== "number" ||
    !Number.isInteger(start) ||
    !Number.isInteger(end)
  ) {
    throw new LinksError("INVALID_PAYLOAD", "mention offsets must be integers");
  }
  if (start < 0 || end <= start || end > markdown.length) {
    throw new LinksError("INVALID_PAYLOAD", "mention offsets are out of range");
  }
  if (
    typeof expectedText !== "string" ||
    expectedText.length === 0 ||
    markdown.slice(start, end) !== expectedText
  ) {
    throw new LinksError("INVALID_PAYLOAD", "mention offsets are stale");
  }
  const targetId = typeof input.targetId === "string" ? input.targetId.trim() : "";
  if (targetId.length === 0 || containsLinkSyntax(targetId)) {
    throw new LinksError("INVALID_PAYLOAD", "target draft id is not linkable");
  }
  if (containsLinkSyntax(expectedText)) {
    throw new LinksError("INVALID_PAYLOAD", "mention text is not linkable");
  }
  const blocked = buildBlockedMask(markdown);
  markWikiLinkSpans(blocked, markdown);
  if (isBlockedRange(blocked, start, end)) {
    throw new LinksError("INVALID_PAYLOAD", "mention overlaps a code, URL or wiki-link span");
  }
  const inserted = `[[${targetId}|${expectedText}]]`;
  return {
    markdown: markdown.slice(0, start) + inserted + markdown.slice(end),
    start,
    end: start + inserted.length,
    inserted,
  };
}
