import fs from "node:fs";
import path from "node:path";
import { flagBool } from "./argv.ts";
import { cliErr, cliOk, type CliHost, type CliResult, type ParsedCliArgs } from "./types.ts";

export const MEDIA_PREVIEW_DIRNAME = "agent-previews";
export const DEFAULT_PRUNE_KEEP = 20;
export const DEFAULT_PRUNE_DAYS = 7;

const DAY_MS = 86_400_000;

export interface MediaCacheStats {
  previewDir: string;
  previewCount: number;
  previewBytes: number;
  preservedTextAssets: true;
}

export interface MediaPruneResult {
  previewDir: string;
  dryRun: boolean;
  keep: number;
  days: number;
  prunedCount: number;
  freedBytes: number;
  remainingCount: number;
  remainingBytes: number;
  prunedFiles: string[];
  preservedTextAssets: true;
}

interface PreviewFile {
  name: string;
  fullPath: string;
  bytes: number;
  mtimeMs: number;
}

function isNotFound(error: unknown): boolean {
  return error instanceof Error && (error as { code?: unknown }).code === "ENOENT";
}

async function listPreviewFiles(previewDir: string): Promise<PreviewFile[]> {
  let names: string[];
  try {
    names = await fs.promises.readdir(previewDir);
  } catch (error) {
    if (isNotFound(error)) return [];
    throw error;
  }
  const files: PreviewFile[] = [];
  for (const name of names) {
    const fullPath = path.join(previewDir, name);
    let stat: fs.Stats;
    try {
      stat = await fs.promises.lstat(fullPath);
    } catch (error) {
      if (isNotFound(error)) continue;
      throw error;
    }
    if (stat.isFile()) files.push({ name, fullPath, bytes: stat.size, mtimeMs: stat.mtimeMs });
  }
  return files;
}

function readNonNegative(flags: Record<string, string | boolean>, name: string): number | "invalid" | undefined {
  const raw = flags[name];
  if (raw === undefined) return undefined;
  const value = typeof raw === "string" ? Number(raw) : Number.NaN;
  if (!Number.isFinite(value) || value < 0) return "invalid";
  return value;
}

const totalBytes = (files: readonly PreviewFile[]): number => files.reduce((sum, file) => sum + file.bytes, 0);

export async function runMediaCommand(
  sub: string,
  args: ParsedCliArgs,
  host: CliHost,
): Promise<CliResult> {
  const command = `media ${sub}`;
  if (!host.dataDir) return cliErr(command, "MEDIA_DIR_UNAVAILABLE", "未配置本地数据目录。");
  const previewDir = path.resolve(host.dataDir, MEDIA_PREVIEW_DIRNAME);

  if (sub === "stats") {
    const files = await listPreviewFiles(previewDir);
    const stats: MediaCacheStats = {
      previewDir,
      previewCount: files.length,
      previewBytes: totalBytes(files),
      preservedTextAssets: true,
    };
    return cliOk(command, stats, {
      message: `预览缓存：${stats.previewCount} 个文件，${stats.previewBytes} 字节（文本资产未受影响）。`,
    });
  }

  if (sub !== "prune") {
    return cliErr(command, "UNKNOWN_SUBCOMMAND", `未知 media 子命令：${sub || "(空)"}`);
  }

  const keepFlag = readNonNegative(args.flags, "keep");
  if (keepFlag === "invalid" || (typeof keepFlag === "number" && !Number.isInteger(keepFlag))) {
    return cliErr(command, "INVALID_ARGS", "--keep 需要非负整数。");
  }
  const daysFlag = readNonNegative(args.flags, "days");
  if (daysFlag === "invalid") return cliErr(command, "INVALID_ARGS", "--days 需要非负数字。");
  const keep = keepFlag ?? DEFAULT_PRUNE_KEEP;
  const days = daysFlag ?? DEFAULT_PRUNE_DAYS;
  const dryRun = flagBool(args.flags, "dry-run", "dryRun") ?? false;
  const nowMs = (host.now ? host.now() : new Date()).getTime();

  const files = await listPreviewFiles(previewDir);
  const sorted = [...files].sort((a, b) => b.mtimeMs - a.mtimeMs);
  const eligible = sorted.filter(
    (file, index) => index >= keep || nowMs - file.mtimeMs > days * DAY_MS,
  );

  const prunedFiles: string[] = [];
  let freedBytes = 0;
  for (const file of eligible) {
    if (!dryRun) {
      try {
        await fs.promises.unlink(file.fullPath);
      } catch (error) {
        if (isNotFound(error)) continue;
        throw error;
      }
    }
    prunedFiles.push(file.name);
    freedBytes += file.bytes;
  }

  const remaining = files.filter((file) => !eligible.includes(file));
  const result: MediaPruneResult = {
    previewDir, dryRun, keep, days,
    prunedCount: prunedFiles.length,
    freedBytes,
    remainingCount: remaining.length,
    remainingBytes: totalBytes(remaining),
    prunedFiles,
    preservedTextAssets: true,
  };
  return cliOk(command, result, {
    mutated: !dryRun && result.prunedCount > 0,
    message: dryRun
      ? `预演完成：可清理 ${result.prunedCount} 个预览文件（未改动草稿与全文索引）。`
      : `清理完成：删除 ${result.prunedCount} 个预览文件，释放 ${result.freedBytes} 字节。`,
  });
}
