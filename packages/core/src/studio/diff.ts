export type ParagraphHunkKind = "replace" | "insert" | "delete";

export interface ParagraphHunk {
  id: string;
  kind: ParagraphHunkKind;
  oldStart: number;
  newStart: number;
  oldLines: string[];
  newLines: string[];
}

const PARAGRAPH_SEPARATOR = "\n\n";

export function splitParagraphs(markdown: string): string[] {
  return markdown
    .replace(/\r\n/g, "\n")
    .split(/\n{2,}/)
    .map((block) => block.trim())
    .filter((block) => block.length > 0);
}

type DiffOpType = "equal" | "delete" | "insert";

interface DiffOp {
  type: DiffOpType;
  oldIndex: number;
  newIndex: number;
}

function buildLcsTable(oldLines: string[], newLines: string[]): Int32Array {
  const width = newLines.length + 1;
  const table = new Int32Array((oldLines.length + 1) * width);
  for (let i = oldLines.length - 1; i >= 0; i -= 1) {
    for (let j = newLines.length - 1; j >= 0; j -= 1) {
      table[i * width + j] =
        oldLines[i] === newLines[j]
          ? (table[(i + 1) * width + j + 1] ?? 0) + 1
          : Math.max(table[(i + 1) * width + j] ?? 0, table[i * width + j + 1] ?? 0);
    }
  }
  return table;
}

function diffOps(oldLines: string[], newLines: string[]): DiffOp[] {
  const width = newLines.length + 1;
  const table = buildLcsTable(oldLines, newLines);
  const ops: DiffOp[] = [];
  let i = 0;
  let j = 0;
  while (i < oldLines.length && j < newLines.length) {
    if (oldLines[i] === newLines[j]) {
      ops.push({ type: "equal", oldIndex: i, newIndex: j });
      i += 1;
      j += 1;
    } else if ((table[(i + 1) * width + j] ?? 0) >= (table[i * width + j + 1] ?? 0)) {
      ops.push({ type: "delete", oldIndex: i, newIndex: j });
      i += 1;
    } else {
      ops.push({ type: "insert", oldIndex: i, newIndex: j });
      j += 1;
    }
  }
  while (i < oldLines.length) {
    ops.push({ type: "delete", oldIndex: i, newIndex: j });
    i += 1;
  }
  while (j < newLines.length) {
    ops.push({ type: "insert", oldIndex: i, newIndex: j });
    j += 1;
  }
  return ops;
}

function hunkKind(deleted: number, inserted: number): ParagraphHunkKind {
  if (deleted > 0 && inserted > 0) return "replace";
  return deleted > 0 ? "delete" : "insert";
}

export function diffParagraphs(original: string, revised: string): ParagraphHunk[] {
  const oldLines = splitParagraphs(original);
  const newLines = splitParagraphs(revised);
  const ops = diffOps(oldLines, newLines);
  const hunks: ParagraphHunk[] = [];
  let index = 0;
  while (index < ops.length) {
    const op = ops[index]!;
    if (op.type === "equal") {
      index += 1;
      continue;
    }
    const oldStart = op.oldIndex;
    const newStart = op.newIndex;
    const deleted: string[] = [];
    const inserted: string[] = [];
    while (index < ops.length && ops[index]!.type !== "equal") {
      const step = ops[index]!;
      if (step.type === "delete") deleted.push(oldLines[step.oldIndex]!);
      else if (step.type === "insert") inserted.push(newLines[step.newIndex]!);
      index += 1;
    }
    hunks.push({
      id: `hunk-${hunks.length + 1}`,
      kind: hunkKind(deleted.length, inserted.length),
      oldStart,
      newStart,
      oldLines: deleted,
      newLines: inserted,
    });
  }
  return hunks;
}

export function applyParagraphHunks(
  original: string,
  hunks: readonly ParagraphHunk[],
  acceptedIds: readonly string[],
): string {
  const accepted = new Set(acceptedIds);
  const lines = splitParagraphs(original);
  const ordered = [...hunks].sort((a, b) => a.oldStart - b.oldStart);
  const result: string[] = [];
  let cursor = 0;
  for (const hunk of ordered) {
    if (hunk.oldStart < cursor || hunk.oldStart > lines.length) {
      throw new Error(`hunk ${hunk.id} overlaps or lies outside the document`);
    }
    const existing = lines.slice(hunk.oldStart, hunk.oldStart + hunk.oldLines.length);
    if (
      existing.length !== hunk.oldLines.length ||
      existing.some((line, index) => line !== hunk.oldLines[index])
    ) {
      throw new Error(`hunk ${hunk.id} does not match the current draft`);
    }
    for (let line = cursor; line < hunk.oldStart; line += 1) result.push(lines[line]!);
    if (accepted.has(hunk.id)) result.push(...hunk.newLines);
    else result.push(...hunk.oldLines);
    cursor = hunk.oldStart + hunk.oldLines.length;
  }
  for (let line = cursor; line < lines.length; line += 1) result.push(lines[line]!);
  return result.join(PARAGRAPH_SEPARATOR);
}
