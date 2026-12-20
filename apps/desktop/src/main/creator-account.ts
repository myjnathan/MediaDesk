// Creator account registry for memory isolation. The default account (id null)
// keeps the legacy creator/memory.json namespace; named accounts map to
// creator/accounts/<id>/memory.json through creatorMemory. Writes are serialized
// and atomic, symlinked paths are refused, and a damaged registry fails closed
// instead of silently falling back to another account.

import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import {
  CREATOR_ACCOUNT_ID_PATTERN,
  CREATOR_ACCOUNT_NAME_MAX,
  CREATOR_DEFAULT_ACCOUNT_NAME,
  type CreatorAccountState,
  type CreatorAccountSummary,
} from "../shared/creator-account.ts";

const REGISTRY_DIR = "creator";
const REGISTRY_FILE = "accounts.json";
const STORE_VERSION = 1;
const MAX_ACCOUNTS = 20;

interface StoredAccount {
  id: string;
  name: string;
  createdAt: string;
}

interface StoredRegistry {
  version: 1;
  currentId: string | null;
  accounts: StoredAccount[];
}

const lockByFile = new Map<string, Promise<void>>();

function corruptError(): Error {
  return new Error("创作账号配置损坏，请在设置中重新选择账号。");
}

function resolveRoot(dataDir: string): string {
  const raw = typeof dataDir === "string" ? dataDir.trim() : "";
  if (raw.length === 0) throw new Error("本地数据目录不可用");
  return path.resolve(raw);
}

function registryPath(root: string): string {
  return path.join(root, REGISTRY_DIR, REGISTRY_FILE);
}

function defaultRegistry(): StoredRegistry {
  return { version: STORE_VERSION, currentId: null, accounts: [] };
}

async function assertNoSymlinks(root: string): Promise<void> {
  let current = root;
  for (const part of [REGISTRY_DIR, REGISTRY_FILE]) {
    current = path.join(current, part);
    const stats = await fs.lstat(current).catch((error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT" || error.code === "ENOTDIR") return null;
      throw new Error("无法检查创作账号路径");
    });
    if (stats?.isSymbolicLink()) throw new Error("创作账号路径不可为软链接");
  }
}

async function withFileLock<T>(file: string, task: () => Promise<T>): Promise<T> {
  const previous = lockByFile.get(file) ?? Promise.resolve();
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const queued = previous.then(() => gate);
  lockByFile.set(file, queued);
  await previous.catch(() => undefined);
  try {
    return await task();
  } finally {
    release();
    if (lockByFile.get(file) === queued) lockByFile.delete(file);
  }
}

function hasControlCharacters(value: string): boolean {
  for (const char of value) {
    const code = char.codePointAt(0) ?? 0;
    if (code < 32 || code === 127) return true;
  }
  return false;
}

function parseAccountName(value: unknown): string {
  if (typeof value !== "string") throw new Error("账号名称需为 1 至 24 个字符。");
  if (hasControlCharacters(value)) {
    throw new Error("账号名称需为 1 至 24 个字符，且不能包含控制字符。");
  }
  const name = value.replace(/\s+/g, " ").trim();
  if (name.length === 0 || Array.from(name).length > CREATOR_ACCOUNT_NAME_MAX) {
    throw new Error("账号名称需为 1 至 24 个字符，且不能包含控制字符。");
  }
  return name;
}

function validateRegistry(raw: unknown): StoredRegistry {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw corruptError();
  const record = raw as Record<string, unknown>;
  if (record.version !== STORE_VERSION || !Array.isArray(record.accounts)) throw corruptError();
  if (record.accounts.length > MAX_ACCOUNTS) throw corruptError();
  const accounts: StoredAccount[] = [];
  const ids = new Set<string>();
  const names = new Set<string>([CREATOR_DEFAULT_ACCOUNT_NAME.toLowerCase()]);
  for (const item of record.accounts) {
    if (!item || typeof item !== "object" || Array.isArray(item)) throw corruptError();
    const row = item as Record<string, unknown>;
    if (typeof row.id !== "string" || !CREATOR_ACCOUNT_ID_PATTERN.test(row.id)) throw corruptError();
    let name: string;
    try {
      name = parseAccountName(row.name);
    } catch {
      throw corruptError();
    }
    if (name !== row.name || ids.has(row.id) || names.has(name.toLowerCase())) throw corruptError();
    if (typeof row.createdAt !== "string" || Number.isNaN(Date.parse(row.createdAt))) throw corruptError();
    ids.add(row.id);
    names.add(name.toLowerCase());
    accounts.push({ id: row.id, name, createdAt: row.createdAt });
  }
  const currentId = record.currentId;
  if (currentId !== null && (typeof currentId !== "string" || !ids.has(currentId))) throw corruptError();
  return { version: STORE_VERSION, currentId, accounts };
}

async function loadRegistry(root: string): Promise<StoredRegistry> {
  const file = registryPath(root);
  let raw: string;
  try {
    raw = await fs.readFile(file, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return defaultRegistry();
    throw new Error("无法读取创作账号配置");
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw corruptError();
  }
  return validateRegistry(parsed);
}

async function writeRegistry(root: string, registry: StoredRegistry): Promise<void> {
  const file = registryPath(root);
  const dir = path.dirname(file);
  await fs.mkdir(dir, { recursive: true, mode: 0o700 });
  await assertNoSymlinks(root);
  const payload = `${JSON.stringify(registry, null, 2)}\n`;
  const temp = path.join(dir, `.accounts.${process.pid}.${crypto.randomBytes(4).toString("hex")}.tmp`);
  try {
    await fs.writeFile(temp, payload, { encoding: "utf8", mode: 0o600, flag: "wx" });
    await fs.rename(temp, file);
  } catch (error) {
    await fs.rm(temp, { force: true }).catch(() => undefined);
    throw new Error("无法保存创作账号配置", { cause: error });
  }
}

function publicState(registry: StoredRegistry): CreatorAccountState {
  const accounts: CreatorAccountSummary[] = [
    { id: null, name: CREATOR_DEFAULT_ACCOUNT_NAME, builtin: true },
    ...registry.accounts.map((row) => ({ id: row.id, name: row.name, builtin: false })),
  ];
  const current = accounts.find((row) => row.id === registry.currentId) ?? accounts[0]!;
  return { currentId: current.id, currentName: current.name, accounts };
}

async function mutateRegistry(
  dataDir: string,
  change: (registry: StoredRegistry) => StoredRegistry | null,
): Promise<CreatorAccountState> {
  const root = resolveRoot(dataDir);
  const file = registryPath(root);
  return withFileLock(file, async () => {
    await assertNoSymlinks(root);
    const registry = await loadRegistry(root);
    const next = change(structuredClone(registry));
    if (next) await writeRegistry(root, next);
    return publicState(next ?? registry);
  });
}

function nextAccountId(existing: ReadonlySet<string>): string {
  for (;;) {
    const id = `acct_${Date.now().toString(36)}_${crypto.randomBytes(3).toString("hex")}`;
    if (!existing.has(id)) return id;
  }
}

export async function getCreatorAccountState(dataDir: string): Promise<CreatorAccountState> {
  const root = resolveRoot(dataDir);
  await assertNoSymlinks(root);
  return publicState(await loadRegistry(root));
}

export async function currentCreatorAccountId(dataDir: string): Promise<string | null> {
  const root = resolveRoot(dataDir);
  await assertNoSymlinks(root);
  return (await loadRegistry(root)).currentId;
}

export async function createCreatorAccount(
  dataDir: string,
  rawName: unknown,
): Promise<CreatorAccountState> {
  const name = parseAccountName(rawName);
  return mutateRegistry(dataDir, (registry) => {
    if (registry.accounts.length >= MAX_ACCOUNTS) throw new Error(`最多可创建 ${MAX_ACCOUNTS} 个创作账号。`);
    const lowered = name.toLowerCase();
    if (lowered === CREATOR_DEFAULT_ACCOUNT_NAME.toLowerCase()) {
      throw new Error("同名账号已存在，请换一个名称。");
    }
    if (registry.accounts.some((row) => row.name.toLowerCase() === lowered)) {
      throw new Error("同名账号已存在，请换一个名称。");
    }
    const id = nextAccountId(new Set(registry.accounts.map((row) => row.id)));
    registry.accounts.push({ id, name, createdAt: new Date().toISOString() });
    registry.currentId = id;
    return registry;
  });
}

export async function selectCreatorAccount(
  dataDir: string,
  id: unknown,
): Promise<CreatorAccountState> {
  if (id !== null && (typeof id !== "string" || !CREATOR_ACCOUNT_ID_PATTERN.test(id))) {
    throw new Error("账号标识格式无效");
  }
  return mutateRegistry(dataDir, (registry) => {
    if (id !== null && !registry.accounts.some((row) => row.id === id)) {
      throw new Error("创作账号不存在，请刷新后重试。");
    }
    if (registry.currentId === id) return null;
    registry.currentId = id;
    return registry;
  });
}
