// StorageDriver-backed template library: local records only, never schedule,
// push or publish.
import type { StorageDriver } from "../storage/storage-driver.ts";
import { MAX_TEMPLATE_BODY, MAX_TEMPLATE_NAME } from "./templates.ts";

export const TEMPLATE_STORAGE_KEY = "templates/templates.json";
const DEFAULT_TEMPLATE_NAME = "未命名模板";
const ID_PATTERN = /^tpl-(\d+)$/;

export type TemplateStoreErrorCode = "INVALID_PAYLOAD" | "NOT_FOUND";

export class TemplateStoreError extends Error {
  readonly code: TemplateStoreErrorCode;

  constructor(code: TemplateStoreErrorCode, message: string) {
    super(message);
    this.name = "TemplateStoreError";
    this.code = code;
  }
}

export interface TemplateRecord {
  id: string;
  name: string;
  body: string;
  createdAt: string;
  updatedAt: string;
}

export interface SaveTemplateInput {
  id?: string;
  name?: string;
  body: string;
}

type TemplateStorage = Pick<StorageDriver, "readJson" | "writeJson">;

export interface TemplateStoreOptions {
  storage: TemplateStorage;
  now?: () => Date;
}

function nextTemplateId(records: readonly TemplateRecord[]): string {
  let highest = 0;
  for (const record of records) {
    const match = ID_PATTERN.exec(record.id);
    if (match) highest = Math.max(highest, Number(match[1]));
  }
  return `tpl-${String(highest + 1).padStart(4, "0")}`;
}

function requireName(value: unknown, fallback?: string): string {
  if (value === undefined && fallback !== undefined) return fallback;
  if (typeof value !== "string") throw new TemplateStoreError("INVALID_PAYLOAD", "name must be a string");
  const trimmed = value.trim();
  if (trimmed.length === 0 && fallback !== undefined) return fallback;
  if (trimmed.length === 0) throw new TemplateStoreError("INVALID_PAYLOAD", "name is required");
  if (trimmed.length > MAX_TEMPLATE_NAME) {
    throw new TemplateStoreError("INVALID_PAYLOAD", `name exceeds ${MAX_TEMPLATE_NAME} characters`);
  }
  return trimmed;
}

function requireBody(value: unknown): string {
  if (typeof value !== "string") throw new TemplateStoreError("INVALID_PAYLOAD", "body must be a string");
  if (value.length > MAX_TEMPLATE_BODY) {
    throw new TemplateStoreError("INVALID_PAYLOAD", `body exceeds ${MAX_TEMPLATE_BODY} characters`);
  }
  return value;
}

function requireId(value: unknown): string {
  if (typeof value !== "string") throw new TemplateStoreError("INVALID_PAYLOAD", "template id must be a string");
  const trimmed = value.trim();
  if (trimmed.length === 0) throw new TemplateStoreError("INVALID_PAYLOAD", "template id is required");
  return trimmed;
}

export class TemplateStore {
  readonly #storage: TemplateStorage;
  readonly #now: () => Date;
  #chain: Promise<void> = Promise.resolve();

  constructor(options: TemplateStoreOptions) {
    this.#storage = options.storage;
    this.#now = options.now ?? (() => new Date());
  }

  async list(): Promise<TemplateRecord[]> {
    return this.#readAll();
  }

  async save(input: SaveTemplateInput): Promise<TemplateRecord> {
    const body = requireBody(input.body);
    const at = this.#now().toISOString();
    return this.#exclusive(async () => {
      const records = await this.#readAll();
      if (input.id !== undefined) {
        const id = requireId(input.id);
        const index = records.findIndex((item) => item.id === id);
        if (index < 0) throw new TemplateStoreError("NOT_FOUND", `template not found: ${id}`);
        const current = records[index]!;
        const updated: TemplateRecord = {
          ...current,
          name: requireName(input.name, current.name),
          body,
          updatedAt: at,
        };
        records[index] = updated;
        await this.#writeAll(records);
        return updated;
      }
      const record: TemplateRecord = {
        id: nextTemplateId(records),
        name: requireName(input.name, DEFAULT_TEMPLATE_NAME),
        body,
        createdAt: at,
        updatedAt: at,
      };
      records.push(record);
      await this.#writeAll(records);
      return record;
    });
  }

  async remove(id: string): Promise<{ id: string; removed: boolean }> {
    const templateId = requireId(id);
    return this.#exclusive(async () => {
      const records = await this.#readAll();
      const next = records.filter((item) => item.id !== templateId);
      if (next.length === records.length) return { id: templateId, removed: false };
      await this.#writeAll(next);
      return { id: templateId, removed: true };
    });
  }

  async #readAll(): Promise<TemplateRecord[]> {
    let raw: unknown;
    try {
      raw = await this.#storage.readJson(TEMPLATE_STORAGE_KEY);
    } catch {
      throw new TemplateStoreError("INVALID_PAYLOAD", "template store is not valid JSON");
    }
    if (raw === null || raw === undefined) return [];
    if (!Array.isArray(raw)) {
      throw new TemplateStoreError("INVALID_PAYLOAD", "template store must be an array");
    }
    return raw as TemplateRecord[];
  }

  async #writeAll(records: TemplateRecord[]): Promise<void> {
    await this.#storage.writeJson(TEMPLATE_STORAGE_KEY, records);
  }

  async #exclusive<T>(task: () => Promise<T>): Promise<T> {
    const previous = this.#chain;
    let release!: () => void;
    this.#chain = new Promise<void>((resolve) => {
      release = resolve;
    });
    await previous;
    try {
      return await task();
    } finally {
      release();
    }
  }
}
