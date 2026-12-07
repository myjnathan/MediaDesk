// Document outline. Parses ATX headings from a markdown draft and reorders
// whole heading blocks (heading plus body up to the next heading of equal or
// higher level). It skips frontmatter, fenced code blocks and inline code spans
// so a "#" inside protected text is never mistaken for a heading.
//
// Everything here is pure and deterministic: identical input always yields the
// same offsets, counts and output text, and nothing reads the clock, the
// network or the DOM. The outline only maps and rewrites local markdown; it
// never schedules, pushes or publishes a draft.
import { countWords } from "../goals/word-count.ts";

export interface OutlineHeading {
  index: number;
  level: number;
  text: string;
  start: number;
  end: number;
  line: number;
  sectionStart: number;
  sectionEnd: number;
  words: number;
  characters: number;
}

export interface OutlineStats {
  headings: number;
  words: number;
  characters: number;
}

export interface OutlineDocument {
  headings: OutlineHeading[];
  stats: OutlineStats;
}

export type OutlineMoveErrorCode = "OUTLINE_INVALID_INDEX";

export interface OutlineMoveFailure {
  ok: false;
  code: OutlineMoveErrorCode;
  message: string;
}

export type OutlineMoveResult =
  | { ok: true; markdown: string; outline: OutlineDocument }
  | OutlineMoveFailure;

interface Line {
  start: number;
  end: number;
  next: number;
}

interface Range {
  start: number;
  end: number;
}

interface RawHeading {
  level: number;
  text: string;
  start: number;
  end: number;
  line: number;
}

const HEADING = /^(#{1,6})([ \t]+|$)(.*)$/;
const FENCE_OPEN = /^ {0,3}(`{3,}|~{3,})(.*)$/;
const FENCE_CLOSE = /^[ \t]*(`{3,}|~{3,})[ \t]*$/;

function splitLines(markdown: string): Line[] {
  const lines: Line[] = [];
  let start = 0;
  while (start <= markdown.length) {
    const newline = markdown.indexOf("\n", start);
    const end = newline === -1 ? markdown.length : newline;
    lines.push({ start, end, next: newline === -1 ? markdown.length : newline + 1 });
    if (newline === -1) break;
    start = newline + 1;
  }
  return lines;
}

// Frontmatter only counts when the first line is exactly "---"; it runs through
// the next "---" or "..." line. An unterminated block is treated as plain text.
function frontmatterRange(markdown: string, lines: Line[]): Range | null {
  const first = lines[0];
  if (!first) return null;
  if (!/^---[ \t]*$/.test(markdown.slice(first.start, first.end))) return null;
  for (let i = 1; i < lines.length; i += 1) {
    const text = markdown.slice(lines[i]!.start, lines[i]!.end);
    if (/^(---|\.\.\.)[ \t]*$/.test(text)) return { start: 0, end: lines[i]!.next };
  }
  return null;
}

function cleanHeadingText(line: string): string {
  return line
    .replace(/^#{1,6}[ \t]*/, "")
    .replace(/[ \t]+#+[ \t]*$/, "")
    .trim();
}

interface ScannedBlocks {
  fences: Range[];
  headings: RawHeading[];
}

function scanBlocks(markdown: string, lines: Line[], frontmatter: Range | null): ScannedBlocks {
  const fences: Range[] = [];
  const headings: RawHeading[] = [];
  let open: { char: string; length: number; start: number } | null = null;
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]!;
    if (frontmatter && line.start >= frontmatter.start && line.start < frontmatter.end) continue;
    const text = markdown.slice(line.start, line.end);
    if (open) {
      const close = FENCE_CLOSE.exec(text);
      if (close && close[1]![0] === open.char && close[1]!.length >= open.length) {
        fences.push({ start: open.start, end: line.next });
        open = null;
      }
      continue;
    }
    const fence = FENCE_OPEN.exec(text);
    // A backtick fence's info string may not contain a backtick; otherwise the
    // line is an inline code span, not a fence.
    if (fence && !(fence[1]![0] === "`" && fence[2]!.includes("`"))) {
      open = { char: fence[1]![0]!, length: fence[1]!.length, start: line.start };
      continue;
    }
    const heading = HEADING.exec(text);
    if (!heading) continue;
    headings.push({
      level: heading[1]!.length,
      text: cleanHeadingText(text),
      start: line.start,
      end: line.end,
      line: i + 1,
    });
  }
  if (open) fences.push({ start: open.start, end: markdown.length });
  return { fences, headings };
}

function insideAny(offset: number, ranges: readonly Range[]): boolean {
  return ranges.some((range) => offset >= range.start && offset < range.end);
}

// A code span opens with a run of backticks and closes with a run of the same
// length, and may span lines. Fenced regions are skipped so their delimiters are
// never paired as inline spans.
function inlineCodeRanges(markdown: string, fences: readonly Range[]): Range[] {
  const ranges: Range[] = [];
  const n = markdown.length;
  let i = 0;
  while (i < n) {
    const fence = fences.find((range) => i >= range.start && i < range.end);
    if (fence) {
      i = fence.end;
      continue;
    }
    if (markdown[i] !== "`") {
      i += 1;
      continue;
    }
    let run = 1;
    while (i + run < n && markdown[i + run] === "`") run += 1;
    const openEnd = i + run;
    let j = openEnd;
    let closeEnd = -1;
    while (j < n) {
      if (markdown[j] === "`") {
        let length = 1;
        while (j + length < n && markdown[j + length] === "`") length += 1;
        if (length === run) {
          closeEnd = j + length;
          break;
        }
        j += length;
      } else {
        j += 1;
      }
    }
    if (closeEnd === -1) {
      i = openEnd;
      continue;
    }
    ranges.push({ start: i, end: closeEnd });
    i = closeEnd;
  }
  return ranges;
}

function countCharacters(text: string): number {
  let total = 0;
  for (const char of text) if (!/\s/u.test(char)) total += 1;
  return total;
}

export function parseOutline(markdown: string): OutlineDocument {
  const lines = splitLines(markdown);
  const frontmatter = frontmatterRange(markdown, lines);
  const scanned = scanBlocks(markdown, lines, frontmatter);
  const inline = inlineCodeRanges(markdown, scanned.fences);
  const raw = scanned.headings.filter((heading) => !insideAny(heading.start, inline));

  const headings: OutlineHeading[] = raw.map((heading, index) => {
    let sectionEnd = markdown.length;
    for (let j = index + 1; j < raw.length; j += 1) {
      if (raw[j]!.level <= heading.level) {
        sectionEnd = raw[j]!.start;
        break;
      }
    }
    const sectionText = markdown.slice(heading.start, sectionEnd);
    return {
      index,
      level: heading.level,
      text: heading.text,
      start: heading.start,
      end: heading.end,
      line: heading.line,
      sectionStart: heading.start,
      sectionEnd,
      words: countWords(sectionText),
      characters: countCharacters(sectionText),
    };
  });

  return {
    headings,
    stats: {
      headings: headings.length,
      words: headings.reduce((sum, heading) => sum + heading.words, 0),
      characters: headings.reduce((sum, heading) => sum + heading.characters, 0),
    },
  };
}

// Reorder heading blocks with array-move semantics: moving a heading down lands
// its block after the target block; moving it up lands it before the target.
// A block is never moved relative to one of its own descendants. Unrelated text
// is sliced back byte for byte, and a failure never touches the input.
export function moveSection(
  markdown: string,
  fromIndex: number,
  toIndex: number,
): OutlineMoveResult {
  const outline = parseOutline(markdown);
  const { headings } = outline;
  const invalid = (message: string): OutlineMoveFailure => ({
    ok: false,
    code: "OUTLINE_INVALID_INDEX",
    message,
  });
  if (!Number.isInteger(fromIndex) || !Number.isInteger(toIndex)) {
    return invalid("heading index must be an integer");
  }
  if (fromIndex < 0 || toIndex < 0 || fromIndex >= headings.length || toIndex >= headings.length) {
    return invalid(`heading index out of range (0..${headings.length - 1})`);
  }
  if (fromIndex === toIndex) return { ok: true, markdown, outline };

  const from = headings[fromIndex]!;
  const to = headings[toIndex]!;
  if (to.start >= from.sectionStart && to.start < from.sectionEnd) {
    return invalid("cannot move a section relative to one of its own subheadings");
  }

  let block = markdown.slice(from.sectionStart, from.sectionEnd);
  const rest = markdown.slice(0, from.sectionStart) + markdown.slice(from.sectionEnd);
  const original = toIndex > fromIndex ? to.sectionEnd : to.start;
  const insert = original > from.sectionStart ? original - block.length : original;
  const prefix = rest.slice(0, insert);
  const suffix = rest.slice(insert);
  // A heading must begin on its own line. When the block lands against text that
  // does not end with a newline (for example the last section of a draft with no
  // trailing newline), add a single separator so it still parses as a heading.
  if (prefix.length > 0 && !prefix.endsWith("\n")) block = `\n${block}`;
  if (suffix.length > 0 && !block.endsWith("\n")) block = `${block}\n`;
  const next = prefix + block + suffix;
  return { ok: true, markdown: next, outline: parseOutline(next) };
}
