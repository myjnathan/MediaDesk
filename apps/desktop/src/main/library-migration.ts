// Read-only legacy library migration: copies a legacy data directory's 作品
// snapshots into an isolated copy under <dataDir>/迁移副本/<batchId>, never
// touching the source or the formal library. Copies are verified against the
// source manifest and a JSON report lists works, versions, attachment digests
// and failures. Partial copies are removed on any hard failure.

import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import type {
  LibraryMigratedWork,
  LibraryMigrationFailure,
  LibraryMigrationFile,
  LibraryMigrationResult,
} from "../shared/library-migration.ts";
import {
  FileProblem,
  LIBRARY_DIR,
  MAX_FILE_BYTES,
  MigrationInputError,
  WORK_ID_PATTERN,
  WorkInvalid,
  codeOf,
  collectWorkFiles,
  compareText,
  describeProblem,
  inspectWork,
  readRegularFile,
  resolveSource,
  sha256,
} from "./library-migration-source.ts";

export { MigrationInputError } from "./library-migration-source.ts";

const COPY_DIR = "迁移副本";
const REPORT_FILE = "迁移报告.json";
const FAILURE_DIR = "失败记录";

interface MigrationOptions {
  failAfterFiles?: number;
  onCopied?: () => void | Promise<void>;
}

class SourceChangedError extends Error {}

function isSameOrInside(child: string, parent: string): boolean {
  return child === parent || child.startsWith(parent + path.sep);
}


async function assertCopyRootSafe(copyRoot: string): Promise<void> {
  try {
    const stats = await fs.lstat(copyRoot);
    if (stats.isSymbolicLink() || !stats.isDirectory()) {
      throw new MigrationInputError("迁移副本目录不可用或为软链接。");
    }
  } catch (error) {
    if (codeOf(error) === "ENOENT") return;
    if (error instanceof MigrationInputError) throw error;
    throw new MigrationInputError("无法检查迁移副本目录。");
  }
}

function sameFiles(a: readonly LibraryMigrationFile[], b: readonly LibraryMigrationFile[]): boolean {
  if (a.length !== b.length) return false;
  return a.every((file, index) => {
    const other = b[index]!;
    return file.path === other.path && file.bytes === other.bytes && file.sha256 === other.sha256;
  });
}

function failureReason(error: unknown): { reason: string; sourceChanged: boolean } {
  if (error instanceof SourceChangedError || error instanceof WorkInvalid || error instanceof FileProblem) {
    return { reason: "旧库源文件在迁移期间发生变化或不可读，已停止并清理副本。", sourceChanged: true };
  }
  const code = codeOf(error);
  if (code === "ENOSPC") return { reason: "磁盘空间不足（ENOSPC），未完成的副本已清理，旧库未被修改。", sourceChanged: false };
  if (code === "EACCES" || code === "EPERM") return { reason: `没有写入权限（${code}），未完成的副本已清理，旧库未被修改。`, sourceChanged: false };
  if (code === "EROFS") return { reason: "目标位置只读（EROFS），未完成的副本已清理，旧库未被修改。", sourceChanged: false };
  if (code) return { reason: `写入失败（${code}），未完成的副本已清理，旧库未被修改。`, sourceChanged: false };
  return { reason: "迁移写入失败，未完成的副本已清理，旧库未被修改。", sourceChanged: false };
}

export async function migrateLegacyLibrary(
  dataDir: string,
  sourceInput: unknown,
  options: MigrationOptions = {},
): Promise<LibraryMigrationResult> {
  if (typeof dataDir !== "string" || dataDir.trim().length === 0) {
    throw new MigrationInputError("本地数据目录不可用。");
  }
  const { source, libraryRoot } = await resolveSource(sourceInput);
  const dataRoot = path.resolve(dataDir.trim());
  await fs.mkdir(dataRoot, { recursive: true, mode: 0o700 });
  const realDataRoot = await fs.realpath(dataRoot);
  if (isSameOrInside(realDataRoot, source) || isSameOrInside(source, realDataRoot)) {
    throw new MigrationInputError("旧库源目录与当前数据目录不能重叠，请选择独立的旧库副本。");
  }
  const copyRoot = path.join(dataRoot, COPY_DIR);
  await assertCopyRootSafe(copyRoot);

  const failures: LibraryMigrationFailure[] = [];
  let entries;
  try {
    entries = await fs.readdir(libraryRoot, { withFileTypes: true });
  } catch {
    throw new MigrationInputError("无法读取旧库「作品」目录。");
  }
  entries.sort((a, b) => compareText(a.name, b.name));
  const candidates: string[] = [];
  for (const entry of entries) {
    if (entry.name.startsWith(".")) continue;
    if (entry.isSymbolicLink()) {
      failures.push({ item: entry.name, reason: "作品目录不可为软链接" });
    } else if (entry.isDirectory()) {
      if (WORK_ID_PATTERN.test(entry.name)) candidates.push(entry.name);
      else failures.push({ item: entry.name, reason: "作品目录名不符合版本编号" });
    } else if (entry.isFile()) {
      failures.push({ item: entry.name, reason: "作品目录中存在无法识别的文件" });
    } else {
      failures.push({ item: entry.name, reason: "无法识别的旧库条目" });
    }
  }
  const validWorks: LibraryMigratedWork[] = [];
  for (const id of candidates) {
    try {
      validWorks.push(await inspectWork(libraryRoot, id));
    } catch (error) {
      failures.push({ item: id, reason: describeProblem(error) });
    }
  }

  const batchId = `mig-${Date.now().toString(36)}-${crypto.randomBytes(3).toString("hex")}`;
  const destination = path.join(copyRoot, batchId);
  const staging = path.join(copyRoot, `.${batchId}.staging`);
  let writtenFiles = 0;
  let sourceTouched = false;

  try {
    await fs.mkdir(copyRoot, { recursive: true, mode: 0o700 });
    await assertCopyRootSafe(copyRoot);
    await fs.mkdir(staging, { mode: 0o700 });
    await fs.mkdir(path.join(staging, LIBRARY_DIR), { recursive: true, mode: 0o700 });
    for (const work of validWorks) {
      const workDir = path.join(libraryRoot, work.id);
      const targetWork = path.join(staging, LIBRARY_DIR, work.id);
      await fs.mkdir(targetWork, { recursive: true, mode: 0o700 });
      for (const file of work.files) {
        let bytes: Buffer;
        try {
          bytes = await readRegularFile(path.join(workDir, ...file.path.split("/")), MAX_FILE_BYTES);
        } catch (error) {
          if (error instanceof FileProblem) throw new SourceChangedError();
          throw error;
        }
        if (bytes.length !== file.bytes || sha256(bytes) !== file.sha256) throw new SourceChangedError();
        const target = path.join(targetWork, ...file.path.split("/"));
        await fs.mkdir(path.dirname(target), { recursive: true, mode: 0o700 });
        await fs.writeFile(target, bytes, { flag: "wx", mode: 0o600 });
        const copyBack = await fs.readFile(target);
        if (copyBack.length !== file.bytes || sha256(copyBack) !== file.sha256) {
          throw Object.assign(new Error("copy verification failed"), { code: "EIO" });
        }
        writtenFiles += 1;
        if (options.failAfterFiles !== undefined && writtenFiles >= options.failAfterFiles) {
          throw Object.assign(new Error("simulated disk full"), { code: "ENOSPC" });
        }
      }
    }
    if (options.onCopied) await options.onCopied();
    for (const work of validWorks) {
      let current: LibraryMigrationFile[];
      try {
        current = await collectWorkFiles(path.join(libraryRoot, work.id));
      } catch {
        throw new SourceChangedError();
      }
      if (!sameFiles(current, work.files)) throw new SourceChangedError();
    }
    const distinctTitles = new Set(validWorks.map((work) => work.title)).size;
    const summary = {
      works: distinctTitles,
      versions: validWorks.length,
      attachments: validWorks.reduce((count, work) => count + work.files.length, 0),
      failures: failures.length,
    };
    const status = failures.length > 0 ? "completed_with_failures" : "completed";
    const result: LibraryMigrationResult = {
      batchId,
      status,
      source,
      destination,
      reportPath: path.join(destination, REPORT_FILE),
      summary,
      works: validWorks,
      failures,
      sourceUntouched: true,
      recoverable: false,
      message:
        status === "completed"
          ? `已迁移 ${summary.versions} 个作品版本到隔离副本，旧库未被修改。`
          : `已迁移 ${summary.versions} 个作品版本，另有 ${summary.failures} 个失败项，详见迁移报告；旧库未被修改。`,
    };
    const reportBytes = Buffer.from(`${JSON.stringify(result, null, 2)}\n`, "utf8");
    await fs.writeFile(path.join(staging, REPORT_FILE), reportBytes, {
      flag: "wx",
      mode: 0o600,
    });
    const reportBack = await fs.readFile(path.join(staging, REPORT_FILE));
    if (!reportBack.equals(reportBytes)) throw Object.assign(new Error("report verification failed"), { code: "EIO" });
    await fs.rename(staging, destination);
    return result;
  } catch (error) {
    await fs.rm(staging, { recursive: true, force: true }).catch(() => undefined);
    const info = failureReason(error);
    if (info.sourceChanged) sourceTouched = true;
    failures.push({ item: "迁移", reason: info.reason });
    const recordPath = path.join(copyRoot, FAILURE_DIR, `${batchId}.json`);
    const result: LibraryMigrationResult = {
      batchId,
      status: "failed",
      source,
      destination: null,
      reportPath: recordPath,
      summary: { works: 0, versions: 0, attachments: 0, failures: failures.length },
      works: [],
      failures,
      sourceUntouched: !sourceTouched,
      recoverable: true,
      message: `迁移失败：${info.reason} 旧库保持不变，可修复后重试。`,
    };
    try {
      const failureDir = path.join(copyRoot, FAILURE_DIR);
      await fs.mkdir(failureDir, { recursive: true, mode: 0o700 });
      const dirStats = await fs.lstat(failureDir);
      if (dirStats.isSymbolicLink() || !dirStats.isDirectory()) throw new Error("failure dir unusable");
      await fs.writeFile(recordPath, `${JSON.stringify(result, null, 2)}\n`, {
        flag: "wx",
        mode: 0o600,
      });
    } catch {
      result.reportPath = null;
      result.message += " 无法写入失败记录，请检查存储权限。";
    }
    return result;
  }
}
