import { createHash, randomBytes } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { renderLesson } from "./render-lesson.ts";
import { CREATOR_ACCOUNT_ID_PATTERN } from "../shared/creator-account.ts";
import {
  BILINGUAL_SCHEMA_VERSION,
  type BilingualCard,
  type BilingualDocument,
  type BilingualLayer,
  type BilingualSource,
  type BilingualSummary,
  type BilingualXContent,
  type BilingualXhsContent,
  type BilingualXhsEdition,
  type BilingualXEdition,
} from "../shared/bilingual.ts";
import { currentCreatorAccountId } from "./creator-account.ts";
import { CREATOR_BUILTIN_ACCOUNT_SCOPE } from "../shared/creator-account.ts";

const ID_PATTERN = /^\d{13}-[a-f0-9]{6}$/;
const NAME_PATTERN = /^[A-Za-z0-9._-]+$/;
const CJK_RE = /[㐀-鿿]/;
const MAX_DOC_BYTES = 4 * 1024 * 1024;
const DOC_FILE = "edition.json";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function corrupt(): Error {
  return Error("双语作品文件损坏，无法读取。");
}

export function bilingualHash(value: string | Buffer): string {
  return createHash("sha256").update(value).digest("hex");
}

export function newBilingualId(now = Date.now()): string {
  return `${now.toString().padStart(13, "0")}-${randomBytes(3).toString("hex")}`;
}

function copyCard(card: BilingualCard): BilingualCard {
  return {
    id: card.id,
    title: card.title,
    caption: card.caption,
    layers: card.layers.map(layer => [...layer]),
    ...(card.locked ? { locked: true } : {}),
  };
}

export function xhsContent(edition: BilingualXhsEdition): BilingualXhsContent {
  return { title: edition.title, body: edition.body, tags: [...edition.tags], cards: edition.cards.map(copyCard) };
}

export function xContent(edition: BilingualXEdition): BilingualXContent {
  return {
    text: edition.text,
    posts: [...edition.posts],
    includeCards: edition.includeCards,
    cards: edition.cards.map(copyCard),
  };
}

export function assertValidCards(cards: readonly BilingualCard[]): void {
  try {
    renderLesson(cards.map(card => ({ title: card.title, caption: card.caption, layers: card.layers })));
  } catch {
    throw Error("文案或画面未通过检查，请核对标题、配文与图层。");
  }
}

export function assertValidX(content: BilingualXContent): void {
  const text = content.text.trim();
  if (!text || text.length > 4000 || CJK_RE.test(text) || !/[A-Za-z]/.test(text)) {
    throw Error("X 主帖需为英文，且不超过 4000 字符。");
  }
  if (content.posts.length < 1 || content.posts.length > 8) throw Error("X 版本需 1 至 8 段英文。");
  for (const post of content.posts) {
    const trimmed = post.trim();
    if (!trimmed || trimmed.length > 1000 || CJK_RE.test(trimmed)) {
      throw Error("X 串帖每段需为英文且不超过 1000 字符。");
    }
  }
  if (content.includeCards && content.cards.length > 0) {
    if (content.cards.length !== 4) throw Error("X 图卡需为四张。");
    assertValidCards(content.cards);
  }
}

export function normalizeTags(tags: readonly string[]): string[] {
  const cleaned = tags.map(tag => tag.trim().replace(/^#+/, "")).filter(Boolean);
  if (!cleaned.length || cleaned.length > 8 || cleaned.some(tag => tag.length > 24)) {
    throw Error("话题需为 1 至 8 个、每个不超过 24 字的短语。");
  }
  return cleaned;
}

export function sanitizeSources(input: unknown): BilingualSource[] {
  if (!Array.isArray(input)) return [];
  const rows: BilingualSource[] = [];
  for (const value of input) {
    if (!isRecord(value)) continue;
    if (typeof value.title !== "string" || typeof value.snippet !== "string" || typeof value.url !== "string") continue;
    if (!value.url || value.url.length > 1000 || !URL.canParse(value.url)) continue;
    const url = new URL(value.url);
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) continue;
    rows.push({
      title: value.title.slice(0, 100),
      snippet: value.snippet.slice(0, 340),
      url: value.url,
      ...(typeof value.date === "string" && value.date ? { date: value.date.slice(0, 20) } : {}),
    });
    if (rows.length === 8) break;
  }
  return rows;
}

export function bilingualErrorMessage(error: unknown): string {
  const message = error instanceof Error ? error.message.trim() : "";
  if (!message || message.length > 200) return "双语作品检查未通过，请核对文案与画面。";
  if (!/^[一-鿿]/.test(message) || /[\\/]/.test(message) || /(?:token|secret|api[_-]?key)/i.test(message)) {
    return "双语作品检查未通过，请核对文案与画面。";
  }
  return message;
}

function parseCard(value: unknown): BilingualCard {
  if (!isRecord(value)) throw corrupt();
  const { id, title, caption, layers, locked } = value;
  if (typeof id !== "string" || !id || typeof title !== "string" || typeof caption !== "string") throw corrupt();
  if (!Array.isArray(layers) || layers.some(layer => !Array.isArray(layer))) throw corrupt();
  if (locked !== undefined && typeof locked !== "boolean") throw corrupt();
  return {
    id, title, caption,
    layers: layers.map(layer => [...(layer as BilingualLayer)]),
    ...(locked ? { locked: true } : {}),
  };
}

function parseXhsContent(value: unknown): BilingualXhsContent {
  if (!isRecord(value)) throw corrupt();
  const { title, body, tags, cards } = value;
  if (typeof title !== "string" || typeof body !== "string" || !Array.isArray(tags) || tags.some(tag => typeof tag !== "string")) throw corrupt();
  if (!Array.isArray(cards)) throw corrupt();
  if (cards.length !== 4) throw corrupt();
  return { title, body, tags: tags as string[], cards: cards.map(parseCard) };
}

function parseXContent(value: unknown): BilingualXContent {
  if (!isRecord(value)) throw corrupt();
  const { text, posts, includeCards, cards } = value;
  if (typeof text !== "string" || !Array.isArray(posts) || posts.some(post => typeof post !== "string")) throw corrupt();
  if (typeof includeCards !== "boolean" || !Array.isArray(cards)) throw corrupt();
  if (cards.length !== 0 && cards.length !== 4) throw corrupt();
  if (includeCards && cards.length !== 4) throw corrupt();
  return { text, posts: posts as string[], includeCards, cards: cards.map(parseCard) };
}

function parseHistory<T>(value: unknown, parseContent: (raw: unknown) => T): Array<{ revision: number; at: string; content: T }> {
  if (!Array.isArray(value)) throw corrupt();
  return value.map(entry => {
    if (!isRecord(entry) || typeof entry.revision !== "number" || typeof entry.at !== "string") throw corrupt();
    return { revision: entry.revision, at: entry.at, content: parseContent(entry.content) };
  });
}

function parseDocument(raw: unknown): BilingualDocument {
  if (!isRecord(raw) || raw.schemaVersion !== BILINGUAL_SCHEMA_VERSION) throw corrupt();
  if (typeof raw.id !== "string" || !ID_PATTERN.test(raw.id) || typeof raw.goal !== "string") throw corrupt();
  if (typeof raw.createdAt !== "string" || typeof raw.updatedAt !== "string" || typeof raw.notice !== "string") throw corrupt();
  if (!Array.isArray(raw.sources)) throw corrupt();
  const sources = raw.sources.map(value => {
    if (!isRecord(value) || typeof value.title !== "string" || typeof value.snippet !== "string" || typeof value.url !== "string") throw corrupt();
    return {
      title: value.title, snippet: value.snippet, url: value.url,
      ...(typeof value.date === "string" ? { date: value.date } : {}),
    };
  });
  if (!isRecord(raw.xhs) || !isRecord(raw.x)) throw corrupt();
  const xhsRaw = raw.xhs;
  const xhsContentValue = parseXhsContent({ title: xhsRaw.title, body: xhsRaw.body, tags: xhsRaw.tags, cards: xhsRaw.cards });
  if (typeof xhsRaw.revision !== "number" || !Number.isInteger(xhsRaw.revision) || xhsRaw.revision < 1) throw corrupt();
  if (xhsRaw.approval !== "approved" && xhsRaw.approval !== "unapproved") throw corrupt();
  const xhs: BilingualXhsEdition = {
    ...xhsContentValue,
    revision: xhsRaw.revision,
    approval: xhsRaw.approval,
    history: parseHistory(xhsRaw.history, parseXhsContent),
  };
  const xRaw = raw.x;
  const xContentValue = parseXContent({ text: xRaw.text, posts: xRaw.posts, includeCards: xRaw.includeCards, cards: xRaw.cards });
  if (typeof xRaw.revision !== "number" || !Number.isInteger(xRaw.revision) || xRaw.revision < 1) throw corrupt();
  if (xRaw.approval !== "approved" && xRaw.approval !== "unapproved") throw corrupt();
  const x: BilingualXEdition = {
    ...xContentValue,
    revision: xRaw.revision,
    approval: xRaw.approval,
    history: parseHistory(xRaw.history, parseXContent),
  };
  return {
    schemaVersion: BILINGUAL_SCHEMA_VERSION,
    id: raw.id, goal: raw.goal, createdAt: raw.createdAt, updatedAt: raw.updatedAt,
    notice: raw.notice, sources, xhs, x,
  };
}

async function safeJoin(root: string, parts: string[]): Promise<string> {
  let current = root;
  for (const part of parts) {
    current = path.join(current, part);
    const stat = await fs.lstat(current).catch((error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT" || error.code === "ENOTDIR") return null;
      throw error;
    });
    if (stat?.isSymbolicLink()) throw Error("作品目录不可为软链接");
  }
  return current;
}

async function bilingualRoot(dataDir: string, accountId: string | null): Promise<string> {
  if (accountId !== null && !CREATOR_ACCOUNT_ID_PATTERN.test(accountId)) throw Error("账号标识无效，已只读拒绝。");
  const builtin = accountId === null || accountId === CREATOR_BUILTIN_ACCOUNT_SCOPE;
  const parts = builtin ? ["双语作品"] : ["creator", "accounts", accountId, "双语作品"];
  return safeJoin(path.resolve(dataDir), parts);
}

export async function bilingualDocDir(dataDir: string, id: string, accountId?: string | null): Promise<string> {
  if (!ID_PATTERN.test(id)) throw Error("作品编号无效。");
  const account = accountId === undefined ? await currentCreatorAccountId(dataDir) : accountId;
  const root = await bilingualRoot(dataDir, account);
  return safeJoin(root, [id]);
}

export async function writeDocFile(dir: string, name: string, bytes: Uint8Array | string): Promise<void> {
  if (!NAME_PATTERN.test(name)) throw Error("文件名无效。");
  await fs.mkdir(dir, { recursive: true });
  const target = path.join(dir, name);
  const temp = path.join(dir, `.${name}.${randomBytes(4).toString("hex")}.tmp`);
  const data = typeof bytes === "string" ? Buffer.from(bytes, "utf8") : Buffer.from(bytes);
  await fs.writeFile(temp, data, { flag: "wx", mode: 0o600 });
  await fs.rename(temp, target);
}

export async function readDocFile(dir: string, name: string, maxBytes = 64 * 1024 * 1024): Promise<Buffer | null> {
  if (!NAME_PATTERN.test(name)) throw Error("文件名无效。");
  const file = path.join(dir, name);
  const stat = await fs.lstat(file).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return null;
    throw error;
  });
  if (!stat) return null;
  if (stat.isSymbolicLink() || !stat.isFile() || stat.nlink !== 1 || stat.size > maxBytes) throw Error("作品文件不可用。");
  return fs.readFile(file);
}

export async function saveBilingualDocument(
  dataDir: string,
  doc: BilingualDocument,
  accountId?: string | null,
): Promise<void> {
  const dir = await bilingualDocDir(dataDir, doc.id, accountId);
  await writeDocFile(dir, DOC_FILE, JSON.stringify(doc, null, 2));
}

const docLocks = new Map<string, Promise<void>>();

export async function withBilingualDocLock<T>(
  dataDir: string,
  accountId: string | null,
  id: string,
  task: () => Promise<T>,
): Promise<T> {
  const key = `${path.resolve(dataDir)}\u0000${accountId ?? "default"}\u0000${id}`;
  const previous = docLocks.get(key) ?? Promise.resolve();
  let release!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  const queued = previous.then(() => gate);
  docLocks.set(key, queued);
  await previous.catch(() => undefined);
  try {
    return await task();
  } finally {
    release();
    if (docLocks.get(key) === queued) docLocks.delete(key);
  }
}

export async function loadBilingualDocument(
  dataDir: string,
  id: string,
  accountId?: string | null,
): Promise<BilingualDocument | null> {
  const dir = await bilingualDocDir(dataDir, id, accountId);
  const bytes = await readDocFile(dir, DOC_FILE, MAX_DOC_BYTES);
  if (!bytes) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(bytes.toString("utf8"));
  } catch {
    throw corrupt();
  }
  const doc = parseDocument(parsed);
  if (doc.id !== id) throw corrupt();
  return doc;
}

function summarize(doc: BilingualDocument): BilingualSummary {
  return {
    id: doc.id,
    goal: doc.goal,
    updatedAt: doc.updatedAt,
    xhs: { title: doc.xhs.title, revision: doc.xhs.revision, approval: doc.xhs.approval, cards: doc.xhs.cards.length },
    x: { text: doc.x.text, revision: doc.x.revision, approval: doc.x.approval, posts: doc.x.posts.length },
  };
}

export async function listBilingualDocuments(
  dataDir: string,
  accountId?: string | null,
): Promise<BilingualSummary[]> {
  const account = accountId === undefined ? await currentCreatorAccountId(dataDir) : accountId;
  const root = await bilingualRoot(dataDir, account);
  const entries = await fs.readdir(root, { withFileTypes: true }).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT" || error.code === "ENOTDIR") return [];
    throw error;
  });
  const rows: BilingualSummary[] = [];
  for (const entry of entries) {
    if (!entry.isDirectory() || entry.isSymbolicLink() || !ID_PATTERN.test(entry.name)) continue;
    try {
      const doc = await loadBilingualDocument(dataDir, entry.name, account);
      if (doc) rows.push(summarize(doc));
    } catch {
      continue;
    }
  }
  return rows.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}
