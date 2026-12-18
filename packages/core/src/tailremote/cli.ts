import crypto from "node:crypto";
import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import type { TailRemoteInstallResult } from "./types.ts";

const execFileAsync = promisify(execFile);

export const TAILREMOTE_RELEASE_BASES = [
  "https://github.com/LewisOrton/tailremote/releases/latest/download",
  "https://dl.tailremote.com/releases/latest",
] as const;

export const TAILREMOTE_MAC_DMG = "TailRemote-arm64.dmg";
export const TAILREMOTE_MAC_SHA256 = "TailRemote-arm64.dmg.sha256";

export type CliRunner = (
  command: string,
  args: readonly string[],
  timeoutMs?: number,
) => Promise<{ stdout: string; stderr: string; exitCode: number }>;

export interface InstallTailRemoteOptions {
  fetchImpl?: typeof fetch;
  runner?: CliRunner;
  targetAppDir?: string;
  platform?: NodeJS.Platform;
  arch?: string;
}

export const defaultCliRunner: CliRunner = async (command, args, timeoutMs = 20_000) => {
  try {
    const { stdout, stderr } = await execFileAsync(command, [...args], {
      timeout: timeoutMs,
      encoding: "utf8",
    });
    return { stdout: stdout ?? "", stderr: stderr ?? "", exitCode: 0 };
  } catch (error) {
    const record = error as { stdout?: string; stderr?: string; code?: number | string; message?: string };
    const exitCode = typeof record.code === "number" ? record.code : 1;
    return {
      stdout: typeof record.stdout === "string" ? record.stdout : "",
      stderr: typeof record.stderr === "string" ? record.stderr : (record.message ?? ""),
      exitCode,
    };
  }
};

async function isExecutable(filePath: string): Promise<boolean> {
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
}

export async function resolveTailRemoteBinary(
  options: { platform?: NodeJS.Platform; homeDir?: string; runner?: CliRunner } = {},
): Promise<string | null> {
  const platform = options.platform ?? process.platform;
  const homeDir = options.homeDir ?? os.homedir();
  const candidates: string[] = [];

  if (platform === "darwin") {
    candidates.push(
      "/Applications/TailRemote.app/Contents/MacOS/TailRemote",
      path.join(homeDir, "Applications", "TailRemote.app", "Contents", "MacOS", "TailRemote"),
      "/opt/homebrew/bin/tailremote",
      "/usr/local/bin/tailremote",
      path.join(homeDir, ".local", "bin", "tailremote"),
    );
  } else if (platform === "win32") {
    const localAppData = process.env.LOCALAPPDATA ?? path.join(homeDir, "AppData", "Local");
    candidates.push(
      path.join(localAppData, "Programs", "TailRemote", "TailRemote.exe"),
      "C:\\Program Files\\TailRemote\\TailRemote.exe",
    );
  } else {
    candidates.push("/usr/bin/tailremote", "/usr/local/bin/tailremote", path.join(homeDir, ".local", "bin", "tailremote"));
  }

  for (const candidate of candidates) {
    if (await isExecutable(candidate)) return candidate;
  }

  const runner = options.runner ?? defaultCliRunner;
  const lookupCmd = platform === "win32" ? "where" : "which";
  const found = await runner(lookupCmd, ["tailremote"], 3_000);
  if (found.exitCode === 0) {
    const line = found.stdout.split(/\r?\n/u).find((entry) => entry.trim().length > 0);
    if (line) return line.trim();
  }
  return null;
}

export function isValidWakeTarget(target: string): boolean {
  const trimmed = target.trim();
  if (trimmed.length === 0 || trimmed.length > 128) return false;
  if (trimmed.startsWith("-")) return false;
  return /^[A-Za-z0-9._:-]+$/u.test(trimmed);
}

export function parseSha256File(content: string, expectedFileName?: string): string | null {
  const lines = content.split(/\r?\n/u);
  for (const raw of lines) {
    const line = raw.trim();
    if (line.length === 0) continue;
    const match = /^([0-9a-fA-F]{64})(?:\s+\*?(.+))?$/u.exec(line);
    if (!match) continue;
    const digest = match[1]!.toLowerCase();
    const name = match[2]?.trim();
    if (!expectedFileName || !name || path.basename(name) === expectedFileName) {
      return digest;
    }
  }
  return null;
}

export function verifySha256(bytes: Uint8Array, expectedHex: string): boolean {
  const expected = expectedHex.trim().toLowerCase();
  if (!/^[0-9a-f]{64}$/u.test(expected)) return false;
  const actual = crypto.createHash("sha256").update(bytes).digest("hex");
  return crypto.timingSafeEqual(Buffer.from(actual, "hex"), Buffer.from(expected, "hex"));
}

async function downloadWithFallback(
  fileName: string,
  fetchImpl: typeof fetch,
): Promise<Uint8Array> {
  let lastError = "下载失败";
  for (const base of TAILREMOTE_RELEASE_BASES) {
    const url = `${base}/${fileName}`;
    try {
      const response = await fetchImpl(url, {
        headers: { "User-Agent": "MediaDesk/1.0" },
        redirect: "follow",
      });
      if (!response.ok) {
        lastError = `HTTP ${response.status} (${url})`;
        continue;
      }
      return new Uint8Array(await response.arrayBuffer());
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error);
    }
  }
  throw new Error(`无法下载 ${fileName}：${lastError}`);
}

/**
 * Installs the official signed macOS Apple Silicon TailRemote.app following
 * TailRemote SKILL.md security steps:
 * 1. Download official TailRemote-arm64.dmg and .sha256 from GitHub Releases / R2 mirror.
 * 2. Verify SHA-256 digest before mounting.
 * 3. Mount DMG, verify Apple Developer ID `codesign --verify --deep --strict`.
 * 4. Copy into /Applications/TailRemote.app (fallback ~/Applications/TailRemote.app).
 */
export async function installTailRemoteMac(
  options: InstallTailRemoteOptions = {},
): Promise<TailRemoteInstallResult> {
  const platform = options.platform ?? process.platform;
  const arch = options.arch ?? process.arch;
  if (platform !== "darwin" || arch !== "arm64") {
    throw new Error("一键自动安装目前仅支持 macOS Apple Silicon，请前往 GitHub Releases 手动下载对应平台安装包。");
  }

  const fetchImpl = options.fetchImpl ?? fetch;
  const runner = options.runner ?? defaultCliRunner;
  const shaBytes = await downloadWithFallback(TAILREMOTE_MAC_SHA256, fetchImpl);
  const shaText = new TextDecoder("utf-8").decode(shaBytes);
  const expectedSha = parseSha256File(shaText, TAILREMOTE_MAC_DMG);
  if (!expectedSha) {
    throw new Error("官方 SHA-256 校验文件格式异常，已中止安装。");
  }

  const dmgBytes = await downloadWithFallback(TAILREMOTE_MAC_DMG, fetchImpl);
  if (!verifySha256(dmgBytes, expectedSha)) {
    throw new Error("TailRemote 安装包 SHA-256 校验不匹配，已中止安装。");
  }

  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "mediadesk-tailremote-"));
  const dmgPath = path.join(tempDir, TAILREMOTE_MAC_DMG);
  const mountPoint = path.join(tempDir, "mnt");
  await fs.mkdir(mountPoint, { recursive: true });
  await fs.writeFile(dmgPath, dmgBytes);

  let attached = false;
  try {
    const attach = await runner(
      "hdiutil",
      ["attach", dmgPath, "-mountpoint", mountPoint, "-nobrowse", "-readonly", "-quiet"],
      30_000,
    );
    if (attach.exitCode !== 0) {
      throw new Error(`挂载 DMG 失败：${attach.stderr.trim() || "hdiutil error"}`);
    }
    attached = true;

    const mountedApp = path.join(mountPoint, "TailRemote.app");
    const verifySig = await runner("codesign", ["--verify", "--deep", "--strict", mountedApp], 15_000);
    if (verifySig.exitCode !== 0) {
      throw new Error(`TailRemote.app 代码签名校验失败：${verifySig.stderr.trim() || "codesign error"}`);
    }

    let targetDir = options.targetAppDir ?? "/Applications";
    try {
      await fs.access(targetDir, fs.constants.W_OK);
    } catch {
      targetDir = path.join(os.homedir(), "Applications");
      await fs.mkdir(targetDir, { recursive: true });
    }
    const destApp = path.join(targetDir, "TailRemote.app");
    await fs.rm(destApp, { recursive: true, force: true });
    const copy = await runner("ditto", [mountedApp, destApp], 30_000);
    if (copy.exitCode !== 0) {
      throw new Error(`复制 TailRemote.app 失败：${copy.stderr.trim() || "ditto error"}`);
    }

    const binaryPath = path.join(destApp, "Contents", "MacOS", "TailRemote");
    return {
      installed: true,
      binaryPath,
      appPath: destApp,
      sha256: expectedSha,
      message: `已通过 SHA-256 与签名校验并安装至 ${destApp}`,
    };
  } finally {
    if (attached) {
      await runner("hdiutil", ["detach", mountPoint, "-quiet"], 10_000).catch(() => undefined);
    }
    await fs.rm(tempDir, { recursive: true, force: true }).catch(() => undefined);
  }
}
