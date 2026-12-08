// Pure, dependency-free Focus Mode segmentation (iA Writer style). The caller
// passes the raw markdown and a caret offset; this module returns a contiguous
// partition of the text so a mirror layer can dim everything but the sentence
// or paragraph under the caret. No DOM, no network, no LLM.

export type FocusMode = "off" | "sentence" | "paragraph";

export interface FocusSegment {
  start: number;
  end: number;
  active: boolean;
}

export interface FocusSplit {
  mode: FocusMode;
  segments: FocusSegment[];
  active: FocusSegment | null;
}

interface LineSpan {
  start: number;
  contentEnd: number;
  text: string;
}

interface BlockSpan {
  start: number;
  end: number;
  fenced: boolean;
}

const SENTENCE_TERMINATORS = new Set(["。", "！", "？", "!", "?"]);
const FENCE_OPEN = /^[ \t]{0,3}(`{3,}|~{3,})/;

function scanLines(text: string): LineSpan[] {
  const lines: LineSpan[] = [];
  let start = 0;
  for (let index = 0; index <= text.length; index += 1) {
    if (index === text.length || text[index] === "\n") {
      lines.push({ start, contentEnd: index, text: text.slice(start, index) });
      start = index + 1;
    }
  }
  return lines;
}

function fenceOpen(text: string): { marker: string; length: number } | null {
  const match = FENCE_OPEN.exec(text);
  if (!match) return null;
  const fence = match[1] as string;
  return { marker: fence[0] as string, length: fence.length };
}

function fenceClose(text: string, marker: string, length: number): boolean {
  const trimmed = text.trim();
  if (trimmed.length < length) return false;
  for (const char of trimmed) if (char !== marker) return false;
  return true;
}

// Blocks are runs of consecutive non-blank lines. A fenced code block is one
// block from its opening fence to its closing fence, so blank lines inside a
// fence can never split it.
function computeBlocks(text: string): BlockSpan[] {
  const lines = scanLines(text);
  const blocks: BlockSpan[] = [];
  let index = 0;
  while (index < lines.length) {
    const line = lines[index] as LineSpan;
    if (line.text.trim() === "") {
      index += 1;
      continue;
    }
    const fence = fenceOpen(line.text);
    if (fence) {
      let close = -1;
      for (let scan = index + 1; scan < lines.length; scan += 1) {
        if (fenceClose((lines[scan] as LineSpan).text, fence.marker, fence.length)) {
          close = scan;
          break;
        }
      }
      const last = close === -1 ? (lines[lines.length - 1] as LineSpan) : (lines[close] as LineSpan);
      blocks.push({ start: line.start, end: last.contentEnd, fenced: true });
      index = close === -1 ? lines.length : close + 1;
      continue;
    }
    let scan = index;
    while (scan < lines.length) {
      const candidate = lines[scan] as LineSpan;
      if (candidate.text.trim() === "") break;
      if (scan > index && fenceOpen(candidate.text)) break;
      scan += 1;
    }
    const last = lines[scan - 1] as LineSpan;
    blocks.push({ start: line.start, end: last.contentEnd, fenced: false });
    index = scan;
  }
  return blocks;
}

// A caret inside the whitespace between blocks follows the next block; a caret
// after the final block stays with the last block.
function selectBlock(blocks: BlockSpan[], caret: number): BlockSpan | null {
  let fallback: BlockSpan | null = null;
  for (const block of blocks) {
    if (caret < block.start) return block;
    if (caret <= block.end) return block;
    fallback = block;
  }
  return fallback;
}

function sentenceRange(text: string, block: BlockSpan, caret: number): { start: number; end: number } {
  if (block.fenced) return { start: block.start, end: block.end };
  // A caret sitting exactly on a terminator belongs to the following sentence.
  let pos = caret;
  if (pos < block.end && SENTENCE_TERMINATORS.has(text[pos] as string)) pos += 1;
  let start = block.start;
  for (let index = Math.min(pos, block.end) - 1; index >= block.start; index -= 1) {
    if (SENTENCE_TERMINATORS.has(text[index] as string)) {
      start = index + 1;
      break;
    }
  }
  let end = block.end;
  for (let index = Math.max(pos, start); index < block.end; index += 1) {
    if (SENTENCE_TERMINATORS.has(text[index] as string)) {
      end = index + 1;
      break;
    }
  }
  if (start >= end) {
    // Caret rests after the block's final terminator: keep that last sentence.
    end = block.end;
    start = block.start;
    for (let index = Math.min(pos, block.end) - 2; index >= block.start; index -= 1) {
      if (SENTENCE_TERMINATORS.has(text[index] as string)) {
        start = index + 1;
        break;
      }
    }
  }
  while (start < end && /\s/u.test(text[start] as string)) start += 1;
  return { start, end };
}

export function splitFocusSegments(markdown: string, caret: number, mode: FocusMode): FocusSplit {
  const text = typeof markdown === "string" ? markdown : "";
  if (text.length === 0) return { mode, segments: [], active: null };
  if (mode !== "sentence" && mode !== "paragraph") {
    const segment: FocusSegment = { start: 0, end: text.length, active: true };
    return { mode, segments: [segment], active: segment };
  }
  const safeCaret = Number.isFinite(caret)
    ? Math.min(Math.max(Math.floor(caret), 0), text.length)
    : 0;
  const block = selectBlock(computeBlocks(text), safeCaret);
  if (!block) return { mode, segments: [], active: null };
  const range = mode === "paragraph" ? { start: block.start, end: block.end } : sentenceRange(text, block, safeCaret);
  if (range.end <= range.start) return { mode, segments: [], active: null };
  const segments: FocusSegment[] = [];
  if (range.start > 0) segments.push({ start: 0, end: range.start, active: false });
  const active: FocusSegment = { start: range.start, end: range.end, active: true };
  segments.push(active);
  if (range.end < text.length) segments.push({ start: range.end, end: text.length, active: false });
  return { mode, segments, active };
}
