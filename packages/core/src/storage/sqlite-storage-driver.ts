import fs from "node:fs";
import type { Dirent } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import {
  StorageError,
  normalizeStorageKey,
  type StorageDriver,
} from "./storage-driver.ts";
import {
  buildFts5Query,
  extractDocuments,
  likePattern,
  parseJson,
  type IndexDocument,
} from "./sqlite-search.ts";

const DEFAULT_DB_FILE = "mediadesk.db";
const MIGRATION_MARKER = "__metadata__/legacy-json-migrated-v1";
const MIN_TRIGRAM_LENGTH = 3;
const DEFAULT_SEARCH_LIMIT = 20;
const MAX_SEARCH_LIMIT = 100;

export interface StorageSearchOptions {
  limit?: number;
  key?: string;
}

export interface StorageSearchHit {
  key: string;
  docId: string;
  title: string;
  snippet: string;
  rank: number;
}

export interface SearchableStorageDriver extends StorageDriver {
  search(query: string, options?: StorageSearchOptions): Promise<StorageSearchHit[]>;
  close(): void;
}

export interface SqliteStorageDriverOptions {
  rootDir: string;
  fileName?: string;
  migrateLegacy?: boolean;
}

function clampLimit(limit: number | undefined): number {
  if (typeof limit !== "number" || !Number.isFinite(limit)) return DEFAULT_SEARCH_LIMIT;
  return Math.min(MAX_SEARCH_LIMIT, Math.max(1, Math.floor(limit)));
}

function asString(value: unknown): string {
  if (typeof value === "string") return value;
  if (value === null || value === undefined) return "";
  return String(value);
}

function asNumber(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

function migrationReadError(target: string, error: unknown): StorageError {
  const reason = error instanceof Error ? error.message : String(error);
  return new StorageError(
    "migration_read_failed",
    `unable to read legacy snapshot ${target}: ${reason}`,
  );
}

/**
 * Key/value storage backed by Node 24's built-in node:sqlite (DatabaseSync).
 * The first open of a data directory migrates any legacy JSON snapshots written
 * by FileStorageDriver into the database, then indexes indexed collections
 * (drafts, chat turns, style sheets) into an FTS5 table for fast search.
 */
export class SqliteStorageDriver implements SearchableStorageDriver {
  readonly #rootDir: string;
  readonly #dbPath: string;
  readonly #dbFileName: string;
  readonly #migrateLegacy: boolean;
  readonly #db: DatabaseSync;
  #closed = false;

  readonly #selectValue;
  readonly #upsertValue;
  readonly #insertIgnore;
  readonly #deleteDoc;
  readonly #insertDoc;
  readonly #searchAll;
  readonly #searchByKey;
  readonly #likeAll;
  readonly #likeByKey;

  constructor(options: SqliteStorageDriverOptions) {
    if (!options || typeof options.rootDir !== "string" || options.rootDir.length === 0) {
      throw new StorageError("invalid_options", "rootDir is required");
    }
    this.#rootDir = path.resolve(options.rootDir);
    this.#dbFileName = options.fileName ?? DEFAULT_DB_FILE;
    this.#dbPath = path.join(this.#rootDir, this.#dbFileName);
    this.#migrateLegacy = options.migrateLegacy ?? true;

    fs.mkdirSync(this.#rootDir, { recursive: true });
    this.#db = new DatabaseSync(this.#dbPath);
    this.#db.exec("PRAGMA journal_mode = WAL;");
    this.#db.exec("PRAGMA synchronous = NORMAL;");
    this.#db.exec(`
      CREATE TABLE IF NOT EXISTS storage (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE VIRTUAL TABLE IF NOT EXISTS storage_fts USING fts5(
        key UNINDEXED,
        doc_id UNINDEXED,
        title,
        body,
        tokenize = 'trigram'
      );
    `);

    this.#selectValue = this.#db.prepare("SELECT value FROM storage WHERE key = ?");
    this.#upsertValue = this.#db.prepare(`
      INSERT INTO storage (key, value, updated_at) VALUES (?, ?, ?)
      ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
    `);
    this.#insertIgnore = this.#db.prepare(`
      INSERT OR IGNORE INTO storage (key, value, updated_at) VALUES (?, ?, ?)
    `);
    this.#deleteDoc = this.#db.prepare("DELETE FROM storage_fts WHERE key = ?");
    this.#insertDoc = this.#db.prepare(
      "INSERT INTO storage_fts (key, doc_id, title, body) VALUES (?, ?, ?, ?)",
    );
    this.#searchAll = this.#db.prepare(`
      SELECT key, doc_id, title,
             snippet(storage_fts, 3, '[', ']', '…', 12) AS snippet,
             bm25(storage_fts) AS rank
      FROM storage_fts
      WHERE storage_fts MATCH ?
      ORDER BY rank
      LIMIT ?
    `);
    this.#searchByKey = this.#db.prepare(`
      SELECT key, doc_id, title,
             snippet(storage_fts, 3, '[', ']', '…', 12) AS snippet,
             bm25(storage_fts) AS rank
      FROM storage_fts
      WHERE storage_fts MATCH ? AND key = ?
      ORDER BY rank
      LIMIT ?
    `);
    this.#likeAll = this.#db.prepare(`
      SELECT key, doc_id, title, substr(body, 1, 160) AS snippet, 0 AS rank
      FROM storage_fts
      WHERE title LIKE ? ESCAPE '\\' OR body LIKE ? ESCAPE '\\'
      LIMIT ?
    `);
    this.#likeByKey = this.#db.prepare(`
      SELECT key, doc_id, title, substr(body, 1, 160) AS snippet, 0 AS rank
      FROM storage_fts
      WHERE (title LIKE ? ESCAPE '\\' OR body LIKE ? ESCAPE '\\') AND key = ?
      LIMIT ?
    `);

    try {
      this.#migrateLegacySnapshots();
    } catch (error) {
      this.#db.close();
      throw error;
    }
  }

  get dbPath(): string {
    return this.#dbPath;
  }

  async readJson<T = unknown>(key: string): Promise<T | null> {
    const raw = this.readTextSync(key);
    if (raw === null) return null;
    try {
      return JSON.parse(raw) as T;
    } catch {
      throw new StorageError("corrupt_json", `invalid JSON at ${normalizeStorageKey(key)}`);
    }
  }

  readJsonSync<T = unknown>(key: string): T | null {
    const raw = this.readTextSync(key);
    if (raw === null) return null;
    try {
      return JSON.parse(raw) as T;
    } catch {
      throw new StorageError("corrupt_json", `invalid JSON at ${normalizeStorageKey(key)}`);
    }
  }

  async writeJson(key: string, value: unknown): Promise<void> {
    this.writeJsonSync(key, value);
  }

  writeJsonSync(key: string, value: unknown): void {
    const normalized = normalizeStorageKey(key);
    const wire = `${JSON.stringify(value, null, 2)}\n`;
    this.#writeEntry(normalized, wire, extractDocuments(value));
  }

  async readText(key: string): Promise<string | null> {
    return this.readTextSync(key);
  }

  readTextSync(key: string): string | null {
    this.#assertOpen();
    const row = this.#selectValue.get(normalizeStorageKey(key));
    return row ? asString(row.value) : null;
  }

  async writeText(key: string, content: string): Promise<void> {
    if (typeof content !== "string") {
      throw new StorageError("invalid_content", "content must be a string");
    }
    const normalized = normalizeStorageKey(key);
    this.#writeEntry(normalized, content, extractDocuments(content));
  }

  async exists(key: string): Promise<boolean> {
    this.#assertOpen();
    return this.#selectValue.get(normalizeStorageKey(key)) !== undefined;
  }

  async search(query: string, options: StorageSearchOptions = {}): Promise<StorageSearchHit[]> {
    this.#assertOpen();
    const text = typeof query === "string" ? query.trim() : "";
    if (text.length === 0) return [];
    const limit = clampLimit(options.limit);
    const key = typeof options.key === "string" ? normalizeStorageKey(options.key) : null;
    const rows =
      text.length >= MIN_TRIGRAM_LENGTH
        ? this.#phraseRows(text, key, limit)
        : this.#likeRows(likePattern(text), key, limit);
    return rows.map((row) => ({
      key: asString(row.key),
      docId: asString(row.doc_id),
      title: asString(row.title),
      snippet: asString(row.snippet) || asString(row.title),
      rank: asNumber(row.rank),
    }));
  }

  close(): void {
    if (this.#closed) return;
    this.#closed = true;
    this.#db.close();
  }

  // Tries the exact phrase, then an OR of CJK/Latin tokens (fixes multi-word
  // CJK zero-hit searches), then a LIKE fallback for 2-char Chinese words.
  #phraseRows(text: string, key: string | null, limit: number): Array<Record<string, unknown>> {
    const { exactPhrase, orTokens } = buildFts5Query(text);
    const patterns = orTokens && orTokens !== exactPhrase ? [exactPhrase, orTokens] : [exactPhrase];
    for (const pattern of patterns) {
      if (!pattern) continue;
      const rows = this.#matchRows(pattern, key, limit);
      if (rows.length > 0) return rows;
    }
    const token = text.replace(/"/g, "").split(/\s+/)[0] ?? text;
    return this.#likeRows(likePattern(token || text), key, limit);
  }

  #matchRows(pattern: string, key: string | null, limit: number): Array<Record<string, unknown>> {
    return (
      key === null
        ? this.#searchAll.all(pattern, limit)
        : this.#searchByKey.all(pattern, key, limit)
    ) as Array<Record<string, unknown>>;
  }

  #likeRows(pattern: string, key: string | null, limit: number): Array<Record<string, unknown>> {
    return (
      key === null
        ? this.#likeAll.all(pattern, pattern, limit)
        : this.#likeByKey.all(pattern, pattern, key, limit)
    ) as Array<Record<string, unknown>>;
  }

  #writeEntry(key: string, wire: string, docs: IndexDocument[]): void {
    this.#assertOpen();
    this.#transaction(() => {
      this.#upsertValue.run(key, wire, new Date().toISOString());
      this.#reindex(key, docs);
    });
  }

  #reindex(key: string, docs: IndexDocument[]): void {
    this.#deleteDoc.run(key);
    for (const doc of docs) {
      this.#insertDoc.run(key, doc.docId, doc.title, doc.body);
    }
  }

  #transaction(fn: () => void): void {
    this.#db.exec("BEGIN");
    try {
      fn();
      this.#db.exec("COMMIT");
    } catch (error) {
      try {
        this.#db.exec("ROLLBACK");
      } catch {
        // Ignore rollback failures; surface the original error.
      }
      throw error;
    }
  }

  #migrateLegacySnapshots(): void {
    this.#assertOpen();
    if (this.#selectValue.get(MIGRATION_MARKER) !== undefined) return;
    if (!this.#migrateLegacy) return;
    this.#transaction(() => {
      this.#scan(this.#rootDir);
      this.#upsertValue.run(MIGRATION_MARKER, "1", new Date().toISOString());
    });
  }

  #scan(dir: string): void {
    let entries: Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch (error) {
      throw migrationReadError(path.relative(this.#rootDir, dir) || ".", error);
    }
    for (const entry of entries) {
      if (entry.name.startsWith(".")) continue;
      const absolute = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        this.#scan(absolute);
        continue;
      }
      if (!entry.isFile()) continue;
      if (this.#isDatabaseArtifact(entry.name)) continue;
      if (entry.name.endsWith(".tmp")) continue;
      const relative = path.relative(this.#rootDir, absolute).split(path.sep).join("/");
      if (relative.startsWith("..")) continue;
      let raw: string;
      try {
        raw = fs.readFileSync(absolute, "utf8");
      } catch (error) {
        throw migrationReadError(relative, error);
      }
      const result = this.#insertIgnore.run(relative, raw, new Date().toISOString());
      if (Number(result.changes) > 0) {
        const parsed = parseJson(raw);
        this.#reindex(relative, extractDocuments(parsed === undefined ? raw : parsed));
      }
    }
  }

  #isDatabaseArtifact(name: string): boolean {
    return (
      name === this.#dbFileName ||
      name === `${this.#dbFileName}-wal` ||
      name === `${this.#dbFileName}-shm` ||
      name === `${this.#dbFileName}-journal`
    );
  }

  #assertOpen(): void {
    if (this.#closed) {
      throw new StorageError("closed", "storage driver is already closed");
    }
  }
}
