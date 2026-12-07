import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

export class StorageError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(`StorageError: ${code}: ${message}`);
    this.name = "StorageError";
    this.code = code;
  }
}

export interface StorageDriver {
  readJson<T = unknown>(key: string): Promise<T | null>;
  writeJson(key: string, value: unknown): Promise<void>;
  readText(key: string): Promise<string | null>;
  writeText(key: string, content: string): Promise<void>;
  exists(key: string): Promise<boolean>;
}

export interface ResolveDataDirOptions {
  env?: NodeJS.ProcessEnv;
  platform?: NodeJS.Platform | string;
  homedir?: string;
}

export function resolveDataDir(options: ResolveDataDirOptions = {}): string {
  const env = options.env ?? process.env;
  const platform = options.platform ?? process.platform;
  const homedir = options.homedir ?? os.homedir();

  const override = env.MEDIADESK_DATA_DIR;
  if (typeof override === "string" && override.trim().length > 0) {
    return override;
  }

  const pathImpl = platform === "win32" ? path.win32 : path.posix;
  if (platform === "win32") {
    const appData =
      typeof env.APPDATA === "string" && env.APPDATA.trim().length > 0
        ? env.APPDATA
        : pathImpl.join(homedir, "AppData", "Roaming");
    return pathImpl.join(appData, "MediaDesk");
  }
  if (platform === "darwin") {
    return pathImpl.join(homedir, "Library", "Application Support", "MediaDesk");
  }
  const xdg =
    typeof env.XDG_DATA_HOME === "string" && env.XDG_DATA_HOME.trim().length > 0
      ? env.XDG_DATA_HOME
      : pathImpl.join(homedir, ".local", "share");
  return pathImpl.join(xdg, "mediadesk");
}

function normalizeKey(key: string): string {
  if (typeof key !== "string") {
    throw new StorageError("invalid_key", "storage key must be a string");
  }
  const trimmed = key.trim();
  if (trimmed.length === 0) {
    throw new StorageError("invalid_key", "storage key must not be empty");
  }
  if (trimmed.includes("\0")) {
    throw new StorageError("invalid_key", "storage key must not contain NUL");
  }
  if (trimmed.startsWith("/") || trimmed.startsWith("\\")) {
    throw new StorageError("invalid_key", "storage key must be relative");
  }
  if (/^[A-Za-z]:[\\/]/.test(trimmed)) {
    throw new StorageError("invalid_key", "storage key must not contain a drive letter");
  }
  const normalized = trimmed.replace(/\\/g, "/");
  const segments = normalized.split("/");
  if (segments.some((segment) => segment === "" || segment === "." || segment === "..")) {
    throw new StorageError("invalid_key", "storage key must not traverse directories");
  }
  return normalized;
}

export const normalizeStorageKey = normalizeKey;

export interface FileStorageDriverOptions {
  rootDir: string;
}

export class FileStorageDriver implements StorageDriver {
  readonly #rootDir: string;
  #tempCounter = 0;

  constructor(options: FileStorageDriverOptions) {
    if (!options || typeof options.rootDir !== "string" || options.rootDir.length === 0) {
      throw new StorageError("invalid_options", "rootDir is required");
    }
    this.#rootDir = path.resolve(options.rootDir);
  }

  get rootDir(): string {
    return this.#rootDir;
  }

  async readJson<T = unknown>(key: string): Promise<T | null> {
    const raw = await this.readText(key);
    if (raw === null) return null;
    try {
      return JSON.parse(raw) as T;
    } catch {
      throw new StorageError("corrupt_json", `invalid JSON at ${normalizeKey(key)}`);
    }
  }

  async writeJson(key: string, value: unknown): Promise<void> {
    await this.writeText(key, `${JSON.stringify(value, null, 2)}\n`);
  }

  async readText(key: string): Promise<string | null> {
    const target = this.#resolve(key);
    try {
      return await fs.readFile(target, "utf8");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw new StorageError("read_failed", `unable to read ${normalizeKey(key)}`);
    }
  }

  async writeText(key: string, content: string): Promise<void> {
    if (typeof content !== "string") {
      throw new StorageError("invalid_content", "content must be a string");
    }
    const target = this.#resolve(key);
    const directory = path.dirname(target);
    await fs.mkdir(directory, { recursive: true });

    const tempPath = path.join(
      directory,
      `.${path.basename(target)}.${process.pid}.${this.#tempCounter++}.tmp`,
    );
    try {
      await fs.writeFile(tempPath, content, "utf8");
      await fs.rename(tempPath, target);
    } catch {
      await fs.rm(tempPath, { force: true }).catch(() => undefined);
      throw new StorageError("write_failed", `unable to write ${normalizeKey(key)}`);
    }
  }

  async exists(key: string): Promise<boolean> {
    const target = this.#resolve(key);
    try {
      await fs.access(target);
      return true;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return false;
      throw new StorageError("read_failed", `unable to inspect ${normalizeKey(key)}`);
    }
  }

  #resolve(key: string): string {
    const normalized = normalizeKey(key);
    const target = path.resolve(this.#rootDir, normalized);
    if (target !== this.#rootDir && !target.startsWith(`${this.#rootDir}${path.sep}`)) {
      throw new StorageError("invalid_key", "storage key escapes the data root");
    }
    return target;
  }
}

export class MemoryStorageDriver implements StorageDriver {
  readonly #entries = new Map<string, string>();

  async readJson<T = unknown>(key: string): Promise<T | null> {
    const raw = await this.readText(key);
    if (raw === null) return null;
    try {
      return JSON.parse(raw) as T;
    } catch {
      throw new StorageError("corrupt_json", `invalid JSON at ${normalizeKey(key)}`);
    }
  }

  async writeJson(key: string, value: unknown): Promise<void> {
    await this.writeText(key, `${JSON.stringify(value, null, 2)}\n`);
  }

  async readText(key: string): Promise<string | null> {
    return this.#entries.get(normalizeKey(key)) ?? null;
  }

  async writeText(key: string, content: string): Promise<void> {
    if (typeof content !== "string") {
      throw new StorageError("invalid_content", "content must be a string");
    }
    this.#entries.set(normalizeKey(key), content);
  }

  async exists(key: string): Promise<boolean> {
    return this.#entries.has(normalizeKey(key));
  }
}
