import crypto from "node:crypto";
import type { StorageDriver } from "../storage/storage-driver.ts";
import { isDraftTarget } from "../studio/draft-first.ts";
import {
  DRAFT_GROUP_FIELDS,
  DRAFT_SORT_FIELDS,
  LibraryError,
  MAX_DRAFT_VIEW_NAME,
  MAX_DRAFT_VIEW_TEXT,
  MAX_LIBRARY_VIEWS,
  type DraftGroupField,
  type DraftRowStatus,
  type DraftSortDirection,
  type DraftSortField,
  type DraftSortRule,
  type DraftViewDefinition,
  type DraftViewFilter,
} from "./types.ts";

type ViewStorage = Pick<StorageDriver, "readJson" | "writeJson">;

export const LIBRARY_VIEWS_STORAGE_KEY = "library/views.json";

const MAX_VIEW_ID = 100;
const MAX_SORT_RULES = 8;
const MAX_CATEGORY_ID = 64;
const MAX_DEADLINE_DAYS = 365;
const STATUS_VALUES: readonly DraftRowStatus[] = ["unscheduled", "scheduled", "pushed"];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function invalidView(message: string): never {
  throw new LibraryError("INVALID_VIEW", message);
}

function normalizeViewName(raw: unknown): string {
  const name = typeof raw === "string" ? raw.trim() : "";
  if (name.length === 0 || name.length > MAX_DRAFT_VIEW_NAME) {
    invalidView(`name must be 1-${MAX_DRAFT_VIEW_NAME} characters`);
  }
  return name;
}

export function normalizeViewFilter(raw: unknown): DraftViewFilter {
  if (raw === undefined || raw === null) return {};
  if (!isRecord(raw)) invalidView("filter must be an object");
  const filter: DraftViewFilter = {};
  if (raw.platform !== undefined && raw.platform !== null) {
    if (!isDraftTarget(raw.platform)) invalidView("filter.platform is not a known platform");
    filter.platform = raw.platform;
  }
  if (raw.status !== undefined && raw.status !== null) {
    if (typeof raw.status !== "string" || !STATUS_VALUES.includes(raw.status as DraftRowStatus)) {
      invalidView("filter.status is not a known status");
    }
    filter.status = raw.status as DraftRowStatus;
  }
  if (raw.categoryId !== undefined && raw.categoryId !== null) {
    const categoryId = typeof raw.categoryId === "string" ? raw.categoryId.trim() : "";
    if (categoryId.length === 0 || categoryId.length > MAX_CATEGORY_ID) {
      invalidView(`filter.categoryId must be 1-${MAX_CATEGORY_ID} characters`);
    }
    filter.categoryId = categoryId;
  }
  if (raw.deadlineWithinDays !== undefined && raw.deadlineWithinDays !== null) {
    const days = raw.deadlineWithinDays;
    if (typeof days !== "number" || !Number.isInteger(days) || days < 1 || days > MAX_DEADLINE_DAYS) {
      invalidView(`filter.deadlineWithinDays must be an integer from 1 to ${MAX_DEADLINE_DAYS}`);
    }
    filter.deadlineWithinDays = days;
  }
  if (raw.text !== undefined && raw.text !== null) {
    if (typeof raw.text !== "string") invalidView("filter.text must be a string");
    const text = raw.text.trim();
    if (text.length > MAX_DRAFT_VIEW_TEXT) {
      invalidView(`filter.text must be at most ${MAX_DRAFT_VIEW_TEXT} characters`);
    }
    if (text.length > 0) filter.text = text;
  }
  return filter;
}

export function normalizeSortRules(raw: unknown): DraftSortRule[] {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) invalidView("sort must be an array");
  if (raw.length > MAX_SORT_RULES) invalidView(`at most ${MAX_SORT_RULES} sort rules are allowed`);
  const seen = new Set<DraftSortField>();
  const rules: DraftSortRule[] = [];
  for (const entry of raw) {
    if (!isRecord(entry)) invalidView("each sort rule must be an object");
    const field = entry.field;
    if (typeof field !== "string" || !(DRAFT_SORT_FIELDS as readonly string[]).includes(field)) {
      invalidView(`unknown sort field: ${String(field)}`);
    }
    const direction = entry.direction;
    if (direction !== "asc" && direction !== "desc") {
      invalidView("sort direction must be asc or desc");
    }
    const sortField = field as DraftSortField;
    if (seen.has(sortField)) continue;
    seen.add(sortField);
    rules.push({ field: sortField, direction: direction as DraftSortDirection });
  }
  return rules;
}

export function normalizeGroupBy(raw: unknown): DraftGroupField | null {
  if (raw === undefined || raw === null) return null;
  if (typeof raw !== "string" || !(DRAFT_GROUP_FIELDS as readonly string[]).includes(raw)) {
    invalidView(`unknown group field: ${String(raw)}`);
  }
  return raw as DraftGroupField;
}

export interface DraftViewStoreOptions {
  storage: ViewStorage;
  idFactory?: () => string;
}

/** Persists user-created named views; built-ins are constant and never stored. */
export class DraftViewStore {
  readonly #storage: ViewStorage;
  readonly #idFactory: () => string;
  #chain: Promise<void> = Promise.resolve();

  constructor(options: DraftViewStoreOptions) {
    this.#storage = options.storage;
    this.#idFactory = options.idFactory ?? (() => crypto.randomUUID());
  }

  async list(): Promise<DraftViewDefinition[]> {
    return this.#readAll();
  }

  async get(id: string): Promise<DraftViewDefinition | null> {
    const target = typeof id === "string" ? id.trim() : "";
    if (target.length === 0) return null;
    const views = await this.#readAll();
    return views.find((view) => view.id === target) ?? null;
  }

  async save(input: unknown): Promise<DraftViewDefinition> {
    if (!isRecord(input)) invalidView("view must be an object");
    const name = normalizeViewName(input.name);
    const filter = normalizeViewFilter(input.filter);
    const sort = normalizeSortRules(input.sort);
    const groupBy = normalizeGroupBy(input.groupBy);
    let explicitId: string | null = null;
    if (input.id !== undefined && input.id !== null) {
      const id = typeof input.id === "string" ? input.id.trim() : "";
      if (id.length === 0 || id.length > MAX_VIEW_ID) {
        invalidView(`id must be 1-${MAX_VIEW_ID} characters`);
      }
      explicitId = id;
    }
    return this.#exclusive(async () => {
      const views = await this.#readAll();
      const id = explicitId ?? this.#newId(views);
      const lowerName = name.toLocaleLowerCase();
      if (views.some((view) => view.id !== id && view.name.toLocaleLowerCase() === lowerName)) {
        invalidView(`a view named ${name} already exists`);
      }
      const index = views.findIndex((view) => view.id === id);
      const view: DraftViewDefinition = { id, name, filter, sort, groupBy };
      if (index >= 0) {
        views[index] = view;
      } else {
        if (views.length >= MAX_LIBRARY_VIEWS) {
          invalidView(`at most ${MAX_LIBRARY_VIEWS} saved views are allowed`);
        }
        views.push(view);
      }
      await this.#writeAll(views);
      return view;
    });
  }

  async delete(rawId: unknown): Promise<{ id: string; views: DraftViewDefinition[] }> {
    const id = typeof rawId === "string" ? rawId.trim() : "";
    if (id.length === 0 || id.length > MAX_VIEW_ID) {
      invalidView(`id must be 1-${MAX_VIEW_ID} characters`);
    }
    return this.#exclusive(async () => {
      const views = await this.#readAll();
      const remaining = views.filter((view) => view.id !== id);
      if (remaining.length === views.length) {
        throw new LibraryError("VIEW_NOT_FOUND", `unknown view: ${id}`);
      }
      await this.#writeAll(remaining);
      return { id, views: remaining };
    });
  }

  #newId(views: readonly DraftViewDefinition[]): string {
    const used = new Set(views.map((view) => view.id));
    for (let attempt = 0; attempt < 16; attempt += 1) {
      const id = this.#idFactory();
      if (typeof id === "string" && id.length > 0 && id.length <= MAX_VIEW_ID && !used.has(id)) {
        return id;
      }
    }
    invalidView("could not allocate a unique view id");
  }

  async #readAll(): Promise<DraftViewDefinition[]> {
    let raw: unknown;
    try {
      raw = await this.#storage.readJson(LIBRARY_VIEWS_STORAGE_KEY);
    } catch {
      throw new LibraryError("CORRUPT_STORE", "saved view store is not valid JSON");
    }
    if (raw === null || raw === undefined) return [];
    if (!Array.isArray(raw)) {
      throw new LibraryError("CORRUPT_STORE", "saved view store must be an array");
    }
    const views: DraftViewDefinition[] = [];
    for (const entry of raw) {
      if (!isRecord(entry)) {
        throw new LibraryError("CORRUPT_STORE", "each saved view must be an object");
      }
      const id = typeof entry.id === "string" ? entry.id.trim() : "";
      if (id.length === 0) {
        throw new LibraryError("CORRUPT_STORE", "each saved view needs an id");
      }
      try {
        views.push({
          id,
          name: normalizeViewName(entry.name),
          filter: normalizeViewFilter(entry.filter),
          sort: normalizeSortRules(entry.sort),
          groupBy: normalizeGroupBy(entry.groupBy),
        });
      } catch (error) {
        const detail = error instanceof LibraryError ? error.detail : String(error);
        throw new LibraryError("CORRUPT_STORE", `saved view ${id} is invalid: ${detail}`);
      }
    }
    return views;
  }

  async #writeAll(views: DraftViewDefinition[]): Promise<void> {
    await this.#storage.writeJson(LIBRARY_VIEWS_STORAGE_KEY, views);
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
