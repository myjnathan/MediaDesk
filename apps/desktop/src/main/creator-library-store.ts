// Shared storage and filesystem primitives for the account-scoped creator
// library and Wiki. Authorized folders are always read-only: symlinks,
// hardlinks, hidden entries and traversal are refused, digests are SHA-256,
// and JSON stores are written atomically under a per-file lock.

import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import {
  openLibraryFile,
  readLibraryFile,
  readTextStore,
  type FileIdentity,
} from "./creator-fs-guard.ts";

export type MediaKind = "image" | "video" | "document" | "text" | "other";

export interface StoredFolder {
  id: string;
  name: string;
  path: string;
  realRoot?: string;
  addedAt: string;
  readOnly: true;
  organize: boolean;
  revokedAt?: string;
}

export interface StoredNote {
  folderId: string;
  relPath: string;
  note: string;
  digest: string;
  updatedAt: string;
}

export interface StoredFile {
  digest: string;
  size: number;
  updatedAt: string;
}

export interface StoredAlert {
  id: string;
  folderId: string;
  relPath: string;
  previousDigest: string;
  digest: string;
  at: string;
}

export interface LibraryDoc {
  version: 1;
  folders: StoredFolder[];
  notes: Record<string, StoredNote>;
  files: Record<string, StoredFile>;
  alerts: Record<string, StoredAlert>;
}

export interface ResolvedEntry {
  relPath: string;
  full: string;
  stat: import("node:fs").Stats;
}

export interface SearchHit {
  kind: "file";
  folderId: string;
  folderName: string;
  relPath: string;
  name: string;
  mediaKind: MediaKind;
  excerpt: string;
  note?: string;
  digest?: string;
  score: number;
  full?: string;
}

export interface StoreLocation {
  root: string;
  parts: string[];
  file: string;
}

const VERSION = 1;
const ACCOUNT_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const EXCERPT_MAX = 800;
const PREVIEW_MAX = 1_500_000;
const IMAGE_EXT = new Set([".png", ".jpg", ".jpeg", ".webp", ".gif", ".bmp", ".heic", ".tiff", ".svg"]);
const VIDEO_EXT = new Set([".mp4", ".mov", ".m4v", ".mkv", ".webm", ".avi"]);
export const TEXT_EXT = new Set([".md", ".markdown", ".txt", ".json", ".csv", ".log", ".srt", ".vtt", ".yaml", ".yml", ".xml", ".html", ".htm", ".js", ".ts", ".tsx", ".py", ".css"]);
const DOC_EXT = new Set([...TEXT_EXT, ".pdf", ".doc", ".docx", ".xls", ".xlsx", ".ppt", ".pptx", ".rtf"]);
const PREVIEW_MIME: Record<string, string> = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".gif": "image/gif" };

const queues = new Map<string, Promise<void>>();
let tempSeq = 0;

export function now(): string {
  return new Date().toISOString();
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

export function parseAccountId(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== "string" || !ACCOUNT_PATTERN.test(value)) throw new Error("账号标识格式无效");
  return value;
}

export function accountLocation(dir: string, fileName: string, accountId: string | null): StoreLocation {
  const root = typeof dir === "string" ? dir.trim() : "";
  if (root.length === 0) throw new Error("本地资料目录不可用");
  const resolved = path.resolve(root);
  const parts = accountId === null ? ["creator", fileName] : ["creator", "accounts", accountId, fileName];
  return { root: resolved, parts, file: path.join(resolved, ...parts) };
}

export async function assertNoSymlinks(location: Pick<StoreLocation, "root" | "parts">): Promise<void> {
  let current = location.root;
  for (const part of location.parts) {
    current = path.join(current, part);
    const stats = await fs.lstat(current).catch((error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT" || error.code === "ENOTDIR") return null;
      throw new Error("无法检查本地资料路径");
    });
    if (stats?.isSymbolicLink()) throw new Error("本地资料路径不可为软链接");
  }
}

export async function withLock<T>(file: string, task: () => Promise<T>): Promise<T> {
  const previous = queues.get(file) ?? Promise.resolve();
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const queued = previous.then(() => gate);
  queues.set(file, queued);
  await previous.catch(() => undefined);
  try {
    return await task();
  } finally {
    release();
    if (queues.get(file) === queued) queues.delete(file);
  }
}

function emptyLibraryDoc(): LibraryDoc {
  return { version: VERSION, folders: [], notes: {}, files: {}, alerts: {} };
}

export async function readLibraryDoc(file: string): Promise<LibraryDoc> {
  const raw = await readTextStore(file);
  if (raw === null) return emptyLibraryDoc();
  if (raw.trim().length === 0) return emptyLibraryDoc();
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error("本地资料库文件不是有效的 JSON");
  }
  if (!isRecord(parsed) || parsed.version !== VERSION || !Array.isArray(parsed.folders)) {
    throw new Error("本地资料库文件格式无效");
  }
  const doc = emptyLibraryDoc();
  for (const item of parsed.folders) {
    if (!isRecord(item) || typeof item.id !== "string" || typeof item.path !== "string" || typeof item.name !== "string") continue;
    const folder: StoredFolder = {
      id: item.id,
      name: item.name,
      path: item.path,
      addedAt: typeof item.addedAt === "string" ? item.addedAt : now(),
      readOnly: true,
      organize: Boolean(item.organize),
    };
    if (typeof item.revokedAt === "string") folder.revokedAt = item.revokedAt;
    if (typeof item.realRoot === "string" && item.realRoot) folder.realRoot = item.realRoot;
    doc.folders.push(folder);
  }
  for (const [key, value] of Object.entries(isRecord(parsed.notes) ? parsed.notes : {})) {
    if (!isRecord(value) || typeof value.note !== "string" || typeof value.digest !== "string") continue;
    const slash = key.indexOf("/");
    if (slash < 1) continue;
    doc.notes[key] = {
      folderId: typeof value.folderId === "string" ? value.folderId : key.slice(0, slash),
      relPath: typeof value.relPath === "string" ? value.relPath : key.slice(slash + 1),
      note: value.note,
      digest: value.digest,
      updatedAt: typeof value.updatedAt === "string" ? value.updatedAt : now(),
    };
  }
  for (const [key, value] of Object.entries(isRecord(parsed.files) ? parsed.files : {})) {
    if (!isRecord(value) || typeof value.digest !== "string") continue;
    doc.files[key] = {
      digest: value.digest,
      size: typeof value.size === "number" ? value.size : 0,
      updatedAt: typeof value.updatedAt === "string" ? value.updatedAt : now(),
    };
  }
  for (const [key, value] of Object.entries(isRecord(parsed.alerts) ? parsed.alerts : {})) {
    if (!isRecord(value) || typeof value.folderId !== "string" || typeof value.relPath !== "string") continue;
    if (typeof value.previousDigest !== "string" || typeof value.digest !== "string") continue;
    doc.alerts[key] = {
      id: key,
      folderId: value.folderId,
      relPath: value.relPath,
      previousDigest: value.previousDigest,
      digest: value.digest,
      at: typeof value.at === "string" ? value.at : now(),
    };
  }
  return doc;
}

export async function writeJsonStore(location: StoreLocation, payload: unknown): Promise<void> {
  const dir = path.dirname(location.file);
  await fs.mkdir(dir, { recursive: true, mode: 0o700 });
  await assertNoSymlinks(location);
  const temp = path.join(dir, `.store.${process.pid}.${tempSeq++}.tmp`);
  try {
    await fs.writeFile(temp, `${JSON.stringify(payload, null, 2)}\n`, { encoding: "utf8", mode: 0o600 });
    await fs.rename(temp, location.file);
  } catch (error) {
    await fs.rm(temp, { force: true }).catch(() => undefined);
    throw new Error("无法保存本地资料库", { cause: error });
  }
}

export function hasControl(value: string): boolean {
  for (const char of value) {
    const code = char.codePointAt(0) ?? 0;
    if (code < 32 || code === 127) return true;
  }
  return false;
}

export function mediaKindOf(fileName: string): MediaKind {
  const ext = path.extname(fileName).toLowerCase();
  if (IMAGE_EXT.has(ext)) return "image";
  if (VIDEO_EXT.has(ext)) return "video";
  if (TEXT_EXT.has(ext)) return "text";
  if (DOC_EXT.has(ext)) return "document";
  return "other";
}

function normalizeRelPath(value: unknown): string {
  if (typeof value !== "string") throw new Error("资料路径无效");
  if (hasControl(value)) throw new Error("资料路径包含控制字符");
  const raw = value.trim();
  if (raw.length === 0) return "";
  if (path.isAbsolute(raw) || /^[A-Za-z]:[\\/]/.test(raw)) throw new Error("资料路径不可为绝对路径");
  const parts = raw.split(/[\\/]+/).filter((part) => part.length > 0);
  for (const part of parts) {
    if (part === "." || part === "..") throw new Error("资料路径不可包含相对跳转");
    if (part.startsWith(".")) throw new Error("不可读取隐藏文件或目录");
  }
  return parts.join("/");
}

const SYSTEM_ALIASES = process.platform === "darwin" ? ["/tmp", "/var", "/etc"] : [];

async function canonicalExpectedPath(resolved: string): Promise<string> {
  if (process.platform !== "darwin") return resolved;
  for (const alias of SYSTEM_ALIASES) {
    if (resolved === alias || resolved.startsWith(alias + "/")) {
      const realAlias = await fs.realpath(alias).catch(() => alias);
      return realAlias + resolved.slice(alias.length);
    }
  }
  return resolved;
}

async function assertNoSymlinkAncestors(resolved: string): Promise<void> {
  const root = path.parse(resolved).root;
  const segments = resolved.slice(root.length).split(path.sep).filter((part) => part.length > 0);
  let current = root;
  for (let index = 0; index < segments.length; index += 1) {
    current = path.join(current, segments[index]!);
    if (SYSTEM_ALIASES.includes(current)) continue;
    const stats = await fs.lstat(current).catch((error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT" || error.code === "ENOTDIR") throw new Error("文件夹不存在");
      throw new Error("无法读取文件夹");
    });
    if (stats.isSymbolicLink()) throw new Error("资料路径不可为软链接");
    if (index < segments.length - 1 && !stats.isDirectory()) throw new Error("资料路径无效");
  }
}

export async function validateFolderPath(value: unknown): Promise<{ path: string; realRoot: string }> {
  if (typeof value !== "string") throw new Error("请选择绝对路径的文件夹");
  if (hasControl(value)) throw new Error("资料路径包含控制字符");
  const raw = value.trim();
  if (raw.length === 0 || !path.isAbsolute(raw)) throw new Error("请选择绝对路径的文件夹");
  if (raw.split(/[\\/]+/).includes("..")) throw new Error("资料路径不可包含相对跳转");
  const resolved = path.resolve(raw);
  await assertNoSymlinkAncestors(resolved);
  const stat = await fs.lstat(resolved).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") throw new Error("文件夹不存在");
    throw new Error("无法读取文件夹");
  });
  if (stat.isSymbolicLink()) throw new Error("不可授权软链接文件夹");
  if (!stat.isDirectory()) throw new Error("请选择文件夹");
  const realRoot = await fs.realpath(resolved).catch(() => {
    throw new Error("无法读取文件夹");
  });
  if (process.platform !== "win32" && realRoot !== await canonicalExpectedPath(resolved)) throw new Error("资料路径不可为软链接");
  return { path: resolved, realRoot };
}

export async function pinnedRootReal(folder: StoredFolder): Promise<string | null> {
  const rootStat = await fs.lstat(folder.path).catch(() => null);
  if (!rootStat || rootStat.isSymbolicLink() || !rootStat.isDirectory()) return null;
  const ancestorsOk = await assertNoSymlinkAncestors(folder.path).then(() => true, () => false);
  if (!ancestorsOk) return null;
  const rootReal = await fs.realpath(folder.path).catch(() => null);
  if (!rootReal) return null;
  if (folder.realRoot !== undefined) return rootReal === folder.realRoot ? rootReal : null;
  // Legacy folders predate pinned realRoot; on Windows realpath expands 8.3
  // short names, and lstat/ancestor checks above already ruled out links.
  if (process.platform === "win32") return rootReal;
  return rootReal === await canonicalExpectedPath(folder.path) ? rootReal : null;
}

export async function resolveEntry(folder: StoredFolder, rawRelPath: unknown): Promise<ResolvedEntry> {
  const relPath = normalizeRelPath(rawRelPath);
  const rootStat = await fs.lstat(folder.path).catch(() => null);
  if (!rootStat || rootStat.isSymbolicLink() || !rootStat.isDirectory()) throw new Error("授权的文件夹不可用");
  const rootReal = await pinnedRootReal(folder);
  if (!rootReal) throw new Error("授权文件夹路径已变化");
  let full = folder.path;
  let stat = rootStat;
  if (relPath.length > 0) {
    const parts = relPath.split("/");
    for (let index = 0; index < parts.length; index += 1) {
      full = path.join(full, parts[index]!);
      const next = await fs.lstat(full).catch((error: NodeJS.ErrnoException) => {
        if (error.code === "ENOENT") throw new Error("资料不存在");
        throw new Error("无法读取资料");
      });
      if (next.isSymbolicLink()) throw new Error("资料路径不可为软链接");
      if (index < parts.length - 1 && !next.isDirectory()) throw new Error("资料不存在");
      stat = next;
    }
  }
  const real = await fs.realpath(full).catch(() => {
    throw new Error("资料不存在");
  });
  if (real !== rootReal && !real.startsWith(rootReal + path.sep)) throw new Error("资料路径超出授权目录");
  return { relPath, full, stat };
}

export function assertRegularFile(entry: ResolvedEntry): void {
  if (entry.stat.isSymbolicLink()) throw new Error("资料路径不可为软链接");
  if (!entry.stat.isFile()) throw new Error("资料不是可读取的文件");
  if (entry.stat.nlink !== 1) throw new Error("硬链接文件不可读取");
}

export async function sha256(file: string, expected?: FileIdentity): Promise<string> {
  const hash = crypto.createHash("sha256");
  const { handle, stat } = await openLibraryFile(file, expected);
  let total = 0;
  try {
    const chunk = Buffer.allocUnsafe(64 * 1024);
    while (true) {
      const { bytesRead } = await handle.read(chunk, 0, chunk.length, total);
      if (bytesRead === 0) break;
      hash.update(chunk.subarray(0, bytesRead));
      total += bytesRead;
    }
  } catch (error) {
    throw new Error("无法读取资料文件", { cause: error });
  } finally {
    await handle.close();
  }
  if (total !== stat.size) throw new Error("资料文件在读取时发生变化");
  return hash.digest("hex");
}

export async function excerptOf(file: string, fileName: string, size: number, expected?: FileIdentity): Promise<string> {
  const ext = path.extname(fileName).toLowerCase();
  if (!TEXT_EXT.has(ext) || size > 2_000_000) return "";
  const buffer = await readLibraryFile(file, expected, 2_000_000);
  try {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(buffer);
    return text.replace(/\r\n?/g, "\n").replace(/[ \t　]+/g, " ").trim().slice(0, EXCERPT_MAX);
  } catch {
    // Binary or non-UTF-8 content is described by metadata and manual notes only.
    return "";
  }
}

export async function previewOf(file: string, fileName: string, size: number, expected?: FileIdentity): Promise<string | undefined> {
  const mime = PREVIEW_MIME[path.extname(fileName).toLowerCase()];
  if (!mime || size > PREVIEW_MAX) return undefined;
  const buffer = await readLibraryFile(file, expected, PREVIEW_MAX);
  return `data:${mime};base64,${buffer.toString("base64")}`;
}
