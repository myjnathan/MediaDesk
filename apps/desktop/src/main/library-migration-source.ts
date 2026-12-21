// Source inspection helpers for the legacy library copy migration. Read-only:
// every path is lstat/opened with O_NOFOLLOW, symlinks and special files are
// rejected, and manifests carry sha256 digests for later verification.

import crypto from "node:crypto";
import { constants } from "node:fs";
import fs from "node:fs/promises";
import type { FileHandle } from "node:fs/promises";
import path from "node:path";
import type { LibraryMigratedWork, LibraryMigrationFile } from "../shared/library-migration.ts";

export const LIBRARY_DIR = "作品";
export const WORK_ID_PATTERN = /^\d{13}-[a-z0-9]{6}$/i;
const MAX_FILES_PER_WORK = 512;
export const MAX_FILE_BYTES = 128 * 1024 * 1024;
const MAX_SCHEMA_VERSION = 2;
const MAX_REPORT_BYTES = 2 * 1024 * 1024;
const SHA256_HEX = /^[a-f0-9]{64}$/;
const REPORT_BATCH_PATTERN = /^mig-[a-z0-9]+-[a-f0-9]+$/;
const ACCOUNT_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;


export class MigrationInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MigrationInputError";
  }
}

export class WorkInvalid extends Error {}

export class FileProblem extends Error {
  kind: "missing" | "symlink" | "hardlink" | "too_large" | "changed" | "unreadable";

  constructor(kind: "missing" | "symlink" | "hardlink" | "too_large" | "changed" | "unreadable") {
    super(kind);
    this.kind = kind;
  }
}

export function codeOf(error: unknown): string | undefined {
  if (!error || typeof error !== "object" || !("code" in error)) return undefined;
  const code = (error as { code?: unknown }).code;
  return typeof code === "string" ? code : undefined;
}

export function sha256(bytes: Buffer): string {
  return crypto.createHash("sha256").update(bytes).digest("hex");
}

export function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function hasControlCharacters(value: string): boolean {
  for (const char of value) {
    const code = char.codePointAt(0) ?? 0;
    if (code < 32 || code === 127) return true;
  }
  return false;
}

export async function readRegularFile(full: string, maxBytes: number): Promise<Buffer> {
  let stats;
  try {
    stats = await fs.lstat(full);
  } catch (error) {
    throw new FileProblem((error as NodeJS.ErrnoException).code === "ENOENT" ? "missing" : "unreadable");
  }
  if (stats.isSymbolicLink()) throw new FileProblem("symlink");
  if (!stats.isFile()) throw new FileProblem("unreadable");
  if (stats.nlink !== 1) throw new FileProblem("hardlink");
  if (stats.size > maxBytes) throw new FileProblem("too_large");
  let handle: FileHandle;
  try {
    handle = await fs.open(full, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
  } catch (error) {
    throw new FileProblem(codeOf(error) === "ELOOP" ? "symlink" : "unreadable");
  }
  try {
    const actual = await handle.stat();
    if (!actual.isFile()) throw new FileProblem("unreadable");
    if (actual.nlink !== 1) throw new FileProblem("hardlink");
    if (actual.size !== stats.size ||
      (process.platform !== "win32" && (actual.dev !== stats.dev || actual.ino !== stats.ino))) {
      throw new FileProblem("changed");
    }
    if (actual.size > maxBytes) throw new FileProblem("too_large");
    const bytes = await handle.readFile();
    if (bytes.length > maxBytes) throw new FileProblem("too_large");
    return bytes;
  } finally {
    await handle.close();
  }
}

export function describeProblem(error: unknown): string {
  if (error instanceof WorkInvalid) return error.message;
  if (error instanceof FileProblem) {
    if (error.kind === "symlink") return "附件路径不可为软链接";
    if (error.kind === "hardlink") return "附件路径不可为硬链接";
    if (error.kind === "too_large") return "附件超过 128 MB 上限";
    if (error.kind === "missing") return "作品文件缺失";
    if (error.kind === "changed") return "作品文件在读取时发生变化";
    return "作品文件不可读取";
  }
  const code = codeOf(error);
  return code ? `无法读取作品（${code}）` : "无法读取作品";
}

export async function collectWorkFiles(workDir: string): Promise<LibraryMigrationFile[]> {
  const files: LibraryMigrationFile[] = [];
  async function walk(current: string, prefix: string): Promise<void> {
    const entries = await fs.readdir(current, { withFileTypes: true });
    entries.sort((a, b) => compareText(a.name, b.name));
    for (const entry of entries) {
      const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
      const full = path.join(current, entry.name);
      if (entry.isSymbolicLink()) throw new WorkInvalid(`作品内含软链接：${rel}`);
      if (entry.isDirectory()) {
        await walk(full, rel);
        continue;
      }
      if (!entry.isFile()) throw new WorkInvalid(`无法识别的文件类型：${rel}`);
      if (files.length >= MAX_FILES_PER_WORK) throw new WorkInvalid("附件数量超过 512 个上限");
      let bytes: Buffer;
      try {
        bytes = await readRegularFile(full, MAX_FILE_BYTES);
      } catch (error) {
        if (error instanceof FileProblem) throw new WorkInvalid(`${describeProblem(error)}：${rel}`);
        throw error;
      }
      files.push({ path: rel, bytes: bytes.length, sha256: sha256(bytes) });
    }
  }
  await walk(workDir, "");
  files.sort((a, b) => compareText(a.path, b.path));
  return files;
}

function safeRelativePath(name: string): boolean {
  if (!name || name.length > 512 || name.includes("\\") || name.includes("\0")) return false;
  return name.split("/").every((part) => part.length > 0 && part !== "." && part !== "..");
}

function isRecordValue(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

export async function inspectWork(libraryRoot: string, id: string): Promise<LibraryMigratedWork> {
  const dir = path.join(libraryRoot, id);
  let infoBytes: Buffer;
  try {
    infoBytes = await readRegularFile(path.join(dir, "作品.json"), 256 * 1024);
  } catch (error) {
    if (error instanceof FileProblem && error.kind === "missing") throw new WorkInvalid("作品.json 缺失");
    if (error instanceof FileProblem && error.kind === "symlink") throw new WorkInvalid("作品.json 不可为软链接");
    if (error instanceof FileProblem && error.kind === "hardlink") throw new WorkInvalid("作品.json 不可为硬链接");
    throw new WorkInvalid("作品.json 不可读取");
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(infoBytes.toString("utf8"));
  } catch {
    throw new WorkInvalid("作品.json 不是有效的 JSON");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new WorkInvalid("作品.json 格式无效");
  const record = parsed as Record<string, unknown>;
  if (
    typeof record.title !== "string" ||
    !record.title.trim() ||
    Array.from(record.title).length > 200 ||
    hasControlCharacters(record.title)
  ) {
    throw new WorkInvalid("作品.json 缺少有效标题");
  }
  if (!Array.isArray(record.files) || record.files.some((name) => typeof name !== "string")) {
    throw new WorkInvalid("作品.json 附件清单无效");
  }
  for (const name of record.files as string[]) {
    if (!name || name === "." || name === ".." || /[\\/]/.test(name) || path.basename(name) !== name) {
      throw new WorkInvalid("作品.json 含非法附件名");
    }
  }
  if (record.edition !== undefined && (typeof record.edition !== "string" || !record.edition.trim())) {
    throw new WorkInvalid("作品.json 的版本字段无效");
  }
  if (record.schemaVersion !== undefined) {
    if (typeof record.schemaVersion !== "number" || !Number.isInteger(record.schemaVersion) || record.schemaVersion < 1) {
      throw new WorkInvalid("作品.json 的版本编号无效");
    }
    if (record.schemaVersion > MAX_SCHEMA_VERSION) {
      throw new WorkInvalid("作品.json 版本高于当前支持，已按只读拒绝迁移");
    }
  }
  if (record.accountId !== undefined && record.accountId !== null &&
    (typeof record.accountId !== "string" || !ACCOUNT_ID_PATTERN.test(record.accountId))) {
    throw new WorkInvalid("作品.json 的账号字段无效");
  }
  let digests: Record<string, string> | undefined;
  if (record.digests !== undefined) {
    if (!isRecordValue(record.digests)) throw new WorkInvalid("作品.json 的文件摘要无效");
    digests = {};
    for (const [name, value] of Object.entries(record.digests)) {
      if (!safeRelativePath(name) || typeof value !== "string" || !SHA256_HEX.test(value)) {
        throw new WorkInvalid("作品.json 的文件摘要无效");
      }
      digests[name] = value;
    }
  }
  if (record.schemaVersion === 2 && !digests) throw new WorkInvalid("作品.json 缺少文件摘要");
  let files: LibraryMigrationFile[];
  try {
    files = await collectWorkFiles(dir);
  } catch (error) {
    throw new WorkInvalid(describeProblem(error));
  }
  const byPath = new Map(files.map((file) => [file.path, file]));
  if (!byPath.has("正文.md")) throw new WorkInvalid("作品缺少 正文.md");
  for (const name of record.files as string[]) {
    if (!byPath.has(name)) throw new WorkInvalid(`作品附件缺失：${name}`);
  }
  if (digests) {
    for (const name of new Set<string>(["正文.md", ...(record.files as string[])])) {
      if (!digests[name]) throw new WorkInvalid(`作品.json 缺少文件摘要：${name}`);
    }
    for (const [name, expected] of Object.entries(digests)) {
      const actual = byPath.get(name);
      if (!actual) throw new WorkInvalid(`作品文件摘要缺失：${name}`);
      if (actual.sha256 !== expected) throw new WorkInvalid(`作品文件摘要校验失败：${name}`);
    }
  }
  const edition = typeof record.edition === "string" ? record.edition.trim() : id;
  return { id, title: record.title.trim(), version: edition, files };
}

async function verifyMigrationReport(reportPath: string, libraryRoot: string): Promise<void> {
  let reportBytes: Buffer;
  try {
    reportBytes = await readRegularFile(reportPath, MAX_REPORT_BYTES);
  } catch (error) {
    if (error instanceof FileProblem && error.kind === "missing") return;
    const detail = error instanceof FileProblem
      ? error.kind === "symlink" ? "不可为软链接"
        : error.kind === "hardlink" ? "不可为硬链接"
        : error.kind === "too_large" ? "超过大小上限"
        : error.kind === "changed" ? "在读取时发生变化"
        : "不可读取"
      : "不可读取";
    throw new MigrationInputError(`迁移报告.json ${detail}，已按只读拒绝迁移，旧库未被修改。`);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(reportBytes.toString("utf8"));
  } catch {
    throw new MigrationInputError("迁移报告.json 已损坏，已按只读拒绝迁移，旧库未被修改。");
  }
  if (!isRecordValue(parsed) || typeof parsed.batchId !== "string" || !REPORT_BATCH_PATTERN.test(parsed.batchId) ||
    !["completed", "completed_with_failures", "failed"].includes(String(parsed.status)) || !Array.isArray(parsed.works)) {
    throw new MigrationInputError("迁移报告.json 格式无效，已按只读拒绝迁移，旧库未被修改。");
  }
  const listed: LibraryMigratedWork[] = [];
  const seen = new Set<string>();
  for (const item of parsed.works) {
    if (!isRecordValue(item) || typeof item.id !== "string" || !WORK_ID_PATTERN.test(item.id) || seen.has(item.id) ||
      typeof item.title !== "string" || !item.title.trim() ||
      typeof item.version !== "string" || !item.version.trim() || !Array.isArray(item.files)) {
      throw new MigrationInputError("迁移报告.json 作品清单无效，已按只读拒绝迁移，旧库未被修改。");
    }
    const entryFiles: LibraryMigrationFile[] = [];
    for (const file of item.files) {
      if (!isRecordValue(file) || typeof file.path !== "string" || !safeRelativePath(file.path) ||
        typeof file.bytes !== "number" || !Number.isInteger(file.bytes) || file.bytes < 0 ||
        typeof file.sha256 !== "string" || !SHA256_HEX.test(file.sha256)) {
        throw new MigrationInputError("迁移报告.json 文件摘要无效，已按只读拒绝迁移，旧库未被修改。");
      }
      entryFiles.push({ path: file.path, bytes: file.bytes, sha256: file.sha256 });
    }
    seen.add(item.id);
    listed.push({ id: item.id, title: item.title.trim(), version: item.version.trim(), files: entryFiles });
  }
  if (parsed.status === "failed" && listed.length > 0) {
    throw new MigrationInputError("迁移报告.json 状态不一致，已按只读拒绝迁移，旧库未被修改。");
  }
  let entries;
  try {
    entries = await fs.readdir(libraryRoot, { withFileTypes: true });
  } catch {
    throw new MigrationInputError("无法校验迁移报告与隔离副本的一致性。");
  }
  const actualIds = entries
    .filter((entry) => !entry.name.startsWith(".") && (entry.isDirectory() || entry.isSymbolicLink()) &&
      WORK_ID_PATTERN.test(entry.name))
    .map((entry) => entry.name);
  if (actualIds.length !== listed.length || actualIds.some((id) => !seen.has(id))) {
    throw new MigrationInputError("迁移报告.json 与作品目录不一致，已按只读拒绝迁移，旧库未被修改。");
  }
  for (const work of listed) {
    const dir = path.join(libraryRoot, work.id);
    const stat = await fs.lstat(dir).catch(() => null);
    if (!stat || stat.isSymbolicLink() || !stat.isDirectory()) {
      throw new MigrationInputError("迁移报告.json 对应的作品目录不可用，已按只读拒绝迁移，旧库未被修改。");
    }
    let actual: LibraryMigrationFile[];
    try {
      actual = await collectWorkFiles(dir);
    } catch {
      throw new MigrationInputError("隔离副本中的作品文件不可读取，已按只读拒绝迁移，旧库未被修改。");
    }
    const byPath = new Map(actual.map((file) => [file.path, file]));
    if (actual.length !== work.files.length) {
      throw new MigrationInputError("迁移报告.json 与隔离副本文件不一致，已按只读拒绝迁移，旧库未被修改。");
    }
    for (const file of work.files) {
      const copied = byPath.get(file.path);
      if (!copied || copied.bytes !== file.bytes || copied.sha256 !== file.sha256) {
        throw new MigrationInputError("迁移报告.json 文件摘要与隔离副本不一致，已按只读拒绝迁移，旧库未被修改。");
      }
    }
  }
}

export async function resolveSource(raw: unknown): Promise<{ source: string; libraryRoot: string }> {
  if (typeof raw !== "string" || raw.trim().length === 0 || raw.length > 4096 || raw.includes("\0")) {
    throw new MigrationInputError("请提供有效的旧库数据目录。");
  }
  const requested = path.resolve(raw.trim());
  let real: string;
  try {
    real = await fs.realpath(requested);
    if (!(await fs.stat(real)).isDirectory()) throw new Error("not a directory");
  } catch {
    throw new MigrationInputError("旧库目录不存在或不是文件夹，请检查路径。");
  }
  const nested = path.join(real, LIBRARY_DIR);
  let nestedStat;
  try {
    nestedStat = await fs.lstat(nested);
  } catch (error) {
    if (codeOf(error) !== "ENOENT") throw new MigrationInputError("无法检查旧库「作品」文件夹。");
  }
  let libraryRoot: string;
  let reportPath: string;
  if (nestedStat) {
    if (nestedStat.isSymbolicLink()) throw new MigrationInputError("旧库「作品」文件夹不可为软链接。");
    if (!nestedStat.isDirectory()) throw new MigrationInputError("旧库「作品」路径不是文件夹。");
    libraryRoot = nested;
    reportPath = path.join(real, "迁移报告.json");
  } else if (path.basename(real) === LIBRARY_DIR) {
    libraryRoot = real;
    reportPath = path.join(path.dirname(real), "迁移报告.json");
  } else {
    throw new MigrationInputError("旧库目录缺少「作品」文件夹或格式不符。");
  }
  await verifyMigrationReport(reportPath, libraryRoot);
  return { source: real, libraryRoot };
}

