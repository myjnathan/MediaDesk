// Local, human-readable creator memory. One JSON file per data directory with
// monotonically timestamped versions: corrections expire the previous version
// (kept for history questions), forget removes every version of an id, and
// writes are serialized per file and atomically renamed into place. No IPC,
// network, UI or tool code is imported here.

import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";

export interface CreatorMemoryRow {
  id: string;
  kind: string;
  text: string;
  at: string;
  expired?: string;
}

type MemoryKind = "profile" | "note";

const STORE_VERSION = 1;
const MEMORY_DIR = "creator";
const ACCOUNTS_DIR = "accounts";
const MEMORY_FILE = "memory.json";
const ACCOUNT_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const MAX_ACTIVE_RECORDS = 50;
const MAX_TOTAL_VERSIONS = 120;
const MAX_TEXT_CHARS = 500;
const MAX_ID_CHARS = 80;
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

const MEMORY_KINDS = new Set<MemoryKind>(["profile", "note"]);

const queueByFile = new Map<string, Promise<void>>();
let idSequence = 0;
let tempSequence = 0;

function parseAccountId(value: unknown): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "string" || !ACCOUNT_ID_PATTERN.test(value)) {
    throw new Error("账号标识格式无效");
  }
  return value;
}

interface MemoryLocation {
  root: string;
  parts: string[];
  file: string;
}

function memoryLocation(dir: string, accountId?: string): MemoryLocation {
  const root = typeof dir === "string" ? dir.trim() : "";
  if (root.length === 0) throw new Error("本地记忆目录不可用");
  const resolved = path.resolve(root);
  const parts =
    accountId === undefined
      ? [MEMORY_DIR, MEMORY_FILE]
      : [MEMORY_DIR, ACCOUNTS_DIR, accountId, MEMORY_FILE];
  return { root: resolved, parts, file: path.join(resolved, ...parts) };
}

async function assertNoSymlinks(location: MemoryLocation): Promise<void> {
  let current = location.root;
  for (const part of location.parts) {
    current = path.join(current, part);
    const stats = await fs.lstat(current).catch((error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") return null;
      throw new Error("无法检查本地记忆路径");
    });
    if (stats?.isSymbolicLink()) throw new Error("本地记忆路径不可为软链接");
  }
}

async function withFileLock<T>(file: string, task: () => Promise<T>): Promise<T> {
  const previous = queueByFile.get(file) ?? Promise.resolve();
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const queued = previous.then(() => gate);
  queueByFile.set(file, queued);
  await previous.catch(() => undefined);
  try {
    return await task();
  } finally {
    release();
    if (queueByFile.get(file) === queued) queueByFile.delete(file);
  }
}

function cleanText(value: unknown): string {
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
}

function parseRow(raw: unknown): CreatorMemoryRow | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const record = raw as Record<string, unknown>;
  if (
    typeof record.id !== "string" ||
    typeof record.kind !== "string" ||
    typeof record.text !== "string" ||
    typeof record.at !== "string"
  ) {
    return null;
  }
  const id = record.id.trim();
  const kind = record.kind.trim();
  const text = record.text.trim();
  const at = record.at.trim();
  if (!id || !kind || !text || Number.isNaN(Date.parse(at))) return null;
  const row: CreatorMemoryRow = { id, kind, text, at };
  if (typeof record.expired === "string") {
    const expired = record.expired.trim();
    if (expired.length > 0 && !Number.isNaN(Date.parse(expired))) row.expired = expired;
  }
  return row;
}

// Accepts the canonical `{ version, entries }` document, plus legacy plain
// arrays and `{ memories }` files without dropping readable rows.
async function readRows(file: string): Promise<CreatorMemoryRow[]> {
  let raw: string;
  try {
    raw = await fs.readFile(file, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw new Error("无法读取本地记忆");
  }
  if (raw.trim().length === 0) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error("本地记忆文件不是有效的 JSON");
  }
  let entries: unknown;
  if (Array.isArray(parsed)) entries = parsed;
  else if (parsed && typeof parsed === "object") {
    const record = parsed as Record<string, unknown>;
    if (Array.isArray(record.entries)) entries = record.entries;
    else if (Array.isArray(record.memories)) entries = record.memories;
  }
  if (!Array.isArray(entries)) throw new Error("本地记忆文件格式无效");
  const rows: CreatorMemoryRow[] = [];
  for (const item of entries) {
    const row = parseRow(item);
    if (row) rows.push(row);
  }
  return rows;
}

function sortRows(rows: readonly CreatorMemoryRow[]): CreatorMemoryRow[] {
  return rows
    .map((row) => ({ ...row }))
    .sort(
      (a, b) =>
        b.at.localeCompare(a.at) ||
        a.id.localeCompare(b.id) ||
        (a.expired ?? "").localeCompare(b.expired ?? ""),
    );
}

async function writeRows(file: string, rows: readonly CreatorMemoryRow[], before: CreatorMemoryRow[]): Promise<void> {
  const dir = path.dirname(file);
  await fs.mkdir(dir, { recursive: true });
  const payload = `${JSON.stringify({ version: STORE_VERSION, entries: sortRows(rows) }, null, 2)}\n`;
  const temp = path.join(dir, `.${path.basename(file)}.${process.pid}.${tempSequence++}.tmp`);
  try {
    await fs.writeFile(temp, payload, { encoding: "utf8", mode: 0o600 });
    // Respect edits made by other local apps while this change was being prepared.
    if (JSON.stringify(await readRows(file)) !== JSON.stringify(before)) throw new Error("记忆已在外部改变，请刷新后重试");
    await fs.rename(temp, file);
  } catch (error) {
    await fs.rm(temp, { force: true }).catch(() => undefined);
    throw new Error("无法保存本地记忆，请刷新后重试", { cause: error });
  }
}

function nextTimestamp(rows: readonly CreatorMemoryRow[]): string {
  let latest = 0;
  for (const row of rows) {
    const at = Date.parse(row.at);
    if (at > latest) latest = at;
    const expired = row.expired ? Date.parse(row.expired) : 0;
    if (expired > latest) latest = expired;
  }
  return new Date(Math.max(Date.now(), latest + 1)).toISOString();
}

function newId(timestamp: string): string {
  idSequence += 1;
  const base = Date.parse(timestamp).toString(36);
  const salt = crypto.randomBytes(2).toString("hex");
  return `mem_${base}_${idSequence.toString(36)}_${salt}`;
}

function parseKind(value: unknown, fallback: MemoryKind | null): MemoryKind | null {
  if (value === undefined || value === null || value === "") return fallback;
  if (typeof value !== "string") return null;
  const kind = value.trim();
  return MEMORY_KINDS.has(kind as MemoryKind) ? (kind as MemoryKind) : null;
}

function parseId(value: unknown, required: boolean): string | null {
  if (value === undefined || value === null || value === "") {
    if (required) throw new Error("请提供记忆 ID");
    return null;
  }
  if (typeof value !== "string") throw new Error("记忆 ID 格式无效");
  const id = value.trim();
  if (id.length === 0) {
    if (required) throw new Error("请提供记忆 ID");
    return null;
  }
  if (id.length > MAX_ID_CHARS || !ID_PATTERN.test(id)) throw new Error("记忆 ID 格式无效");
  return id;
}

function pruneRows(rows: readonly CreatorMemoryRow[]): CreatorMemoryRow[] {
  const active = rows
    .filter((row) => !row.expired)
    .sort((a, b) => b.at.localeCompare(a.at) || a.id.localeCompare(b.id));
  const expired = rows
    .filter((row) => row.expired)
    .sort(
      (a, b) =>
        (b.expired ?? "").localeCompare(a.expired ?? "") ||
        b.at.localeCompare(a.at) ||
        a.id.localeCompare(b.id),
    );
  const keptActive = active.slice(0, MAX_ACTIVE_RECORDS);
  const keptExpired = expired.slice(0, Math.max(0, MAX_TOTAL_VERSIONS - keptActive.length));
  return [...keptActive, ...keptExpired];
}

function applyRemember(
  rows: readonly CreatorMemoryRow[],
  action: Record<string, unknown>,
): { rows: CreatorMemoryRow[]; changed: boolean } {
  const text = cleanText(action.text);
  if (text.length === 0) throw new Error("请提供要记住的内容");
  if (text.length > MAX_TEXT_CHARS) throw new Error(`记忆内容请控制在 ${MAX_TEXT_CHARS} 字以内`);
  const requestedKind = parseKind(action.kind, null);
  if (action.kind !== undefined && action.kind !== null && requestedKind === null) {
    throw new Error("记忆类型只能是 profile 或 note");
  }
  const correctionId = parseId(action.id, false);
  const at = nextTimestamp(rows);

  if (correctionId) {
    const versions = rows.filter((row) => row.id === correctionId);
    if (versions.length > 0) {
      const active = versions.filter((row) => !row.expired);
      const latest = [...versions].sort((a, b) => b.at.localeCompare(a.at))[0]!;
      const kind: MemoryKind =
        requestedKind ??
        (MEMORY_KINDS.has(latest.kind as MemoryKind) ? (latest.kind as MemoryKind) : "note");
      if (active.length === 1 && active[0]!.text === text && active[0]!.kind === kind) {
        return { rows: sortRows(rows), changed: false };
      }
      const next: CreatorMemoryRow[] = rows.map((row) =>
        row.id === correctionId && !row.expired ? { ...row, expired: at } : { ...row },
      );
      next.push({ id: correctionId, kind, text, at });
      return { rows: pruneRows(next), changed: true };
    }
  }

  const duplicate = rows.find((row) => !row.expired && row.text === text);
  if (duplicate) return { rows: sortRows(rows), changed: false };
  const kind: MemoryKind = requestedKind ?? "note";
  const id = correctionId ?? newId(at);
  return {
    rows: pruneRows([...rows, { id, kind, text, at }]),
    changed: true,
  };
}

function applyForget(
  rows: readonly CreatorMemoryRow[],
  action: Record<string, unknown>,
): { rows: CreatorMemoryRow[]; changed: boolean } {
  const id = parseId(action.id, true)!;
  const next = rows.filter((row) => row.id !== id);
  return { rows: next, changed: next.length !== rows.length };
}

const DIRECTIVE_START =
  /^(?:(?:好的|对了|还有|另外|然后|顺便|请|麻烦|帮我|帮忙|能不能|可以|能|你)[\s，,、：:]*)*(?:请|麻烦|帮我|帮忙)?[\s，,、：:]*(?:(?:把|将)\s*(?:这个|这条|这句话|以上|它|这)\s*)?(?:记住|记牢|牢记|记一下|记下来|记下|记着|别忘了|不要忘记|请记录|记录一下|保存为记忆|写入记忆)(?:一下|这(?:条|个|点|件事))?[\s:：,，、\-—]*/;
const DIRECTIVE_END = /[\s，,。.!！]*(?:请)?(?:记住|记牢|记一下|记下来|记下)(?:了|吧)?[。.!！]*$/;
const QUOTED_WHOLE = /^(?:["“「『'`])([\s\S]*)(?:["”」』'`])$/;
const TOOL_LINE =
  /^(?:\[\s*)?(?:tool|工具|搜索|命令|终端|文件|日志|接口|输出|结果|assistant|system)/i;
const TOOL_OUTPUT_HINT = /(?:工具|搜索|命令|终端|文件|日志|接口)\s*(?:输出|返回|结果|报错|内容|显示|写着)/;
const PREFERENCE_HINT =
  /(?:喜欢|不喜欢|偏好|偏爱|习惯|讨厌|反感|不要|别用|别再|避免|禁用|忌用|风格|语气|口吻|称呼|叫我|我的(?:名字|职业|赛道|读者|定位|账号)|我是|以后|每次|一律|统一|总是|一般|通常|更(?:喜欢|倾向))/;

function ownWordsOf(text: string): string {
  let own = text;
  if (/```|~~~/.test(own)) {
    own = own.replace(/```[\s\S]*?```/g, " ").replace(/~~~[\s\S]*?~~~/g, " ");
  }
  if (own.includes("`")) own = own.replace(/`[^`\n]*`/g, " ");
  const lines = own.split(/\r?\n/).filter((line) => {
    const trimmed = line.trim();
    if (trimmed.length === 0) return false;
    if (trimmed.startsWith(">")) return false;
    return !TOOL_LINE.test(trimmed);
  });
  return lines.join("\n").trim();
}

function extractCaptureContent(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const original = raw.trim();
  if (original.length === 0) return null;
  const wholeQuoted = QUOTED_WHOLE.exec(original);
  if (wholeQuoted && /(?:记住|记一下|记下来|记下|记着|别忘了)/.test(wholeQuoted[1]!)) return null;
  const own = ownWordsOf(original);
  if (own.length === 0 || TOOL_OUTPUT_HINT.test(own)) return null;
  if (/[？?]\s*$/.test(own)) return null;
  let content: string | null = null;
  const start = DIRECTIVE_START.exec(own);
  if (start) {
    content = own.slice(start[0].length).trim();
  } else {
    const end = DIRECTIVE_END.exec(own);
    if (end && end.index > 0) content = own.slice(0, end.index).trim();
  }
  if (!content) return null;
  content = content.replace(/^[：:，,、\s]+/, "").replace(/[。.!！\s]+$/, "").trim();
  const wrapped = QUOTED_WHOLE.exec(content);
  if (wrapped) content = wrapped[1]!.trim();
  if (content.length === 0) return null;
  return content;
}

function captureKind(content: string): MemoryKind {
  return PREFERENCE_HINT.test(content) ? "profile" : "note";
}

export async function creatorMemory(
  dir: string,
  action: Record<string, unknown>,
): Promise<CreatorMemoryRow[]> {
  if (!action || typeof action !== "object" || Array.isArray(action)) {
    throw new Error("记忆操作无效");
  }
  const op = action.op;
  if (op !== "read" && op !== "remember" && op !== "forget" && op !== "capture") {
    throw new Error("未知的记忆操作");
  }
  const location = memoryLocation(dir, parseAccountId(action.accountId));
  return withFileLock(location.file, async () => {
    await assertNoSymlinks(location);
    const rows = await readRows(location.file);
    if (op === "read") return sortRows(rows);
    let result: { rows: CreatorMemoryRow[]; changed: boolean };
    if (op === "remember") {
      result = applyRemember(rows, action);
    } else if (op === "forget") {
      result = applyForget(rows, action);
    } else {
      const content = extractCaptureContent(action.text);
      if (!content) return sortRows(rows);
      const bounded = content.slice(0, MAX_TEXT_CHARS);
      result = applyRemember(rows, { text: bounded, kind: captureKind(bounded) });
    }
    if (result.changed) {
      await assertNoSymlinks(location);
      await writeRows(location.file, result.rows, rows);
    }
    return sortRows(result.rows);
  });
}

export { recallCreatorMemory } from "./creator-memory-recall.ts";
