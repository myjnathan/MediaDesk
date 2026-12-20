import {execFile} from "node:child_process";
import {constants} from "node:fs";
import {promisify} from "node:util";
import path from "node:path";
import fs from "node:fs/promises";

const run = promisify(execFile);
const APP_ROOT = "/Applications/";
const VIDEO_NAME = "视频.mp4";
const MIN_VIDEO_BYTES = 1024;

export function pickJianyingApp(stdout: string): string | null {
  for (const raw of stdout.split(/\r?\n/)) {
    const candidate = raw.trim();
    if (!candidate.startsWith(APP_ROOT) || !candidate.endsWith(".app")) continue;
    const name = candidate.slice(APP_ROOT.length);
    if (!name || name === ".app" || /[\\/]/.test(name)) continue;
    return candidate;
  }
  return null;
}

export async function jianyingInstalled() {
  if (process.platform !== "darwin") return false;
  try {
    const {stdout} = await run("/usr/bin/mdfind", ['kMDItemCFBundleIdentifier == "com.lemon.lvpro"'], {timeout: 4000});
    return pickJianyingApp(stdout) !== null;
  } catch {
    return false;
  }
}

async function lstatOrNull(target: string) {
  try {
    return await fs.lstat(target);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

export async function assertHandoffVideo(dir: string): Promise<string> {
  if (!dir) throw Error("交接目录无效");
  const dirStat = await lstatOrNull(dir);
  if (!dirStat) throw Error("缺少交接目录");
  if (dirStat.isSymbolicLink()) throw Error("交接目录不可为软链接");
  if (!dirStat.isDirectory()) throw Error("交接目录不可用");
  const movie = path.join(dir, VIDEO_NAME);
  const stat = await lstatOrNull(movie);
  if (!stat) throw Error("缺少视频");
  if (stat.isSymbolicLink()) throw Error("视频文件不可为软链接");
  if (!stat.isFile()) throw Error("视频路径不是文件");
  if (stat.size < MIN_VIDEO_BYTES) throw Error("视频文件为空或过小");
  let handle;
  try {
    handle = await fs.open(movie, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "ENOENT") throw Error("缺少视频");
    if (code === "ELOOP") throw Error("视频文件不可为软链接");
    throw error;
  }
  try {
    const actual = await handle.stat();
    if (!actual.isFile() || actual.dev !== stat.dev || actual.ino !== stat.ino || actual.size !== stat.size) {
      throw Error("视频文件在检查时发生变化");
    }
    const header = Buffer.alloc(12);
    const {bytesRead} = await handle.read(header, 0, header.length, 0);
    if (bytesRead < header.length || header.subarray(4, 8).toString("latin1") !== "ftyp") {
      throw Error("视频文件损坏或格式无效");
    }
  } finally {
    await handle.close();
  }
  return movie;
}

export async function sendToEditor(dir: string) {
  if (!await jianyingInstalled()) return false;
  const movie = await assertHandoffVideo(dir);
  await run("/usr/bin/open", ["-b", "com.lemon.lvpro", movie], {timeout: 15000});
  return true;
}
