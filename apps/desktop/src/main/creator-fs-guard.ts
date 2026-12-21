// Low-level filesystem guards shared by account-scoped JSON stores and the
// read-only creator library: never follow symlinks, require single-link
// regular files, and verify the opened inode matches a prior lstat snapshot.

import { constants, type Stats } from "node:fs";
import fs from "node:fs/promises";

const NOFOLLOW = constants.O_NOFOLLOW ?? 0;

export interface FileIdentity {
  dev: number;
  ino: number;
}

function codeOf(error: unknown): string | undefined {
  return error && typeof error === "object" && "code" in error
    ? String((error as { code?: unknown }).code)
    : undefined;
}

export async function readTextStore(file: string): Promise<string | null> {
  let handle: Awaited<ReturnType<typeof fs.open>>;
  try {
    handle = await fs.open(file, constants.O_RDONLY | NOFOLLOW);
  } catch (error) {
    if (codeOf(error) === "ENOENT") return null;
    if (codeOf(error) === "ELOOP") throw new Error("本地存储文件不可为软链接", { cause: error });
    throw new Error("本地存储文件不可读取", { cause: error });
  }
  try {
    const stat = await handle.stat();
    if (!stat.isFile()) throw new Error("本地存储文件类型无效");
    if (stat.nlink !== 1) throw new Error("本地存储文件不可为硬链接");
    return await handle.readFile({ encoding: "utf8" });
  } finally {
    await handle.close();
  }
}

export async function openLibraryFile(
  file: string,
  expected?: FileIdentity,
  maxBytes?: number,
): Promise<{ handle: Awaited<ReturnType<typeof fs.open>>; stat: Stats }> {
  let handle: Awaited<ReturnType<typeof fs.open>>;
  try {
    handle = await fs.open(file, constants.O_RDONLY | NOFOLLOW);
  } catch (error) {
    const code = codeOf(error);
    if (code === "ELOOP") throw new Error("资料路径不可为软链接", { cause: error });
    if (code === "ENOENT") throw new Error("资料不存在", { cause: error });
    throw new Error("无法读取资料文件", { cause: error });
  }
  try {
    const stat = await handle.stat();
    if (!stat.isFile()) throw new Error("资料不是可读取的文件");
    if (stat.nlink !== 1) throw new Error("硬链接文件不可读取");
    if (maxBytes !== undefined && stat.size > maxBytes) throw new Error("资料文件超过大小上限");
    if (expected && (stat.ino !== expected.ino ||
      (process.platform !== "win32" && stat.dev !== expected.dev))) {
      throw new Error("资料文件在读取时发生变化");
    }
    return { handle, stat };
  } catch (error) {
    await handle.close();
    throw error;
  }
}

export async function readLibraryFile(
  file: string,
  expected?: FileIdentity,
  maxBytes?: number,
): Promise<Buffer> {
  const { handle, stat } = await openLibraryFile(file, expected, maxBytes);
  try {
    const bytes = await handle.readFile();
    if (maxBytes !== undefined && bytes.length > maxBytes) throw new Error("资料文件超过大小上限");
    if (bytes.length !== stat.size) throw new Error("资料文件在读取时发生变化");
    return bytes;
  } finally {
    await handle.close();
  }
}
