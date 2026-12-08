// StorageDriver-backed Brand Kit library plus the single active kit. Every read
// and write is serialized; nothing here schedules, pushes or publishes.
import type { StorageDriver } from "../storage/storage-driver.ts";
import {
  BRAND_KIT_LIMIT,
  BrandKitError,
  validateBrandKitInput,
  type BrandKit,
} from "./brand-kit.ts";

export const BRAND_KITS_STORAGE_KEY = "studio/brand-kits.json";
const ID_PATTERN = /^kit-(\d+)$/;

type BrandKitStorage = Pick<StorageDriver, "readJson" | "writeJson">;

export interface BrandKitStoreOptions {
  storage: BrandKitStorage;
  now?: () => Date;
}

export interface BrandKitStoreState {
  kits: BrandKit[];
  activeId: string | null;
}

interface StoredState {
  kits: BrandKit[];
  activeId: string | null;
}

function nextKitId(records: readonly BrandKit[]): string {
  let highest = 0;
  for (const record of records) {
    const match = ID_PATTERN.exec(record.id);
    if (match) highest = Math.max(highest, Number(match[1]));
  }
  return `kit-${String(highest + 1).padStart(4, "0")}`;
}

function copyState(state: BrandKitStoreState): BrandKitStoreState {
  return { kits: state.kits.map((kit) => ({ ...kit, colors: { ...kit.colors } })), activeId: state.activeId };
}

export class BrandKitStore {
  readonly #storage: BrandKitStorage;
  readonly #now: () => Date;
  #chain: Promise<void> = Promise.resolve();

  constructor(options: BrandKitStoreOptions) {
    this.#storage = options.storage;
    this.#now = options.now ?? (() => new Date());
  }

  async list(): Promise<BrandKitStoreState> {
    return copyState(await this.#readState());
  }

  async save(value: unknown): Promise<BrandKit> {
    const draft = validateBrandKitInput(value);
    const at = this.#now().toISOString();
    return this.#exclusive(async () => {
      const state = await this.#readState();
      if (draft.id !== undefined) {
        const index = state.kits.findIndex((kit) => kit.id === draft.id);
        if (index < 0) throw new BrandKitError("BRAND_KIT_NOT_FOUND", `brand kit not found: ${draft.id}`);
        const current = state.kits[index]!;
        const updated: BrandKit = {
          ...current,
          name: draft.name,
          colors: draft.colors,
          fontPairId: draft.fontPairId,
          logoMediaId: draft.logoMediaId ?? current.logoMediaId,
          updatedAt: at,
        };
        if (updated.logoMediaId === undefined) delete updated.logoMediaId;
        state.kits[index] = updated;
        await this.#writeState(state);
        return { ...updated, colors: { ...updated.colors } };
      }
      if (state.kits.length >= BRAND_KIT_LIMIT) {
        throw new BrandKitError("BRAND_KIT_LIMIT", `at most ${BRAND_KIT_LIMIT} brand kits are allowed`);
      }
      const created: BrandKit = {
        ...draft,
        id: nextKitId(state.kits),
        createdAt: at,
        updatedAt: at,
      };
      if (created.logoMediaId === undefined) delete created.logoMediaId;
      state.kits.push(created);
      await this.#writeState(state);
      return { ...created, colors: { ...created.colors } };
    });
  }

  async remove(id: string): Promise<{ id: string; removed: boolean; activeId: string | null }> {
    if (typeof id !== "string" || id.trim().length === 0) {
      throw new BrandKitError("BRAND_KIT_INVALID", "brand kit id is required");
    }
    const kitId = id.trim();
    return this.#exclusive(async () => {
      const state = await this.#readState();
      const index = state.kits.findIndex((kit) => kit.id === kitId);
      if (index < 0) throw new BrandKitError("BRAND_KIT_NOT_FOUND", `brand kit not found: ${kitId}`);
      state.kits.splice(index, 1);
      if (state.activeId === kitId) state.activeId = null;
      await this.#writeState(state);
      return { id: kitId, removed: true, activeId: state.activeId };
    });
  }

  async activate(id: string): Promise<{ kit: BrandKit; activeId: string }> {
    if (typeof id !== "string" || id.trim().length === 0) {
      throw new BrandKitError("BRAND_KIT_INVALID", "brand kit id is required");
    }
    const kitId = id.trim();
    return this.#exclusive(async () => {
      const state = await this.#readState();
      const kit = state.kits.find((item) => item.id === kitId);
      if (!kit) throw new BrandKitError("BRAND_KIT_NOT_FOUND", `brand kit not found: ${kitId}`);
      state.activeId = kitId;
      await this.#writeState(state);
      return { kit: { ...kit, colors: { ...kit.colors } }, activeId: kitId };
    });
  }

  async #readState(): Promise<StoredState> {
    let raw: unknown;
    try {
      raw = await this.#storage.readJson(BRAND_KITS_STORAGE_KEY);
    } catch {
      throw new BrandKitError("BRAND_KIT_INVALID", "brand kit store is not valid JSON");
    }
    if (raw === null || raw === undefined) return { kits: [], activeId: null };
    if (Array.isArray(raw)) return { kits: raw as BrandKit[], activeId: null };
    if (typeof raw !== "object") {
      throw new BrandKitError("BRAND_KIT_INVALID", "brand kit store must be an object");
    }
    const record = raw as Record<string, unknown>;
    if (!Array.isArray(record.kits)) {
      throw new BrandKitError("BRAND_KIT_INVALID", "brand kit store must contain a kits array");
    }
    const activeId = typeof record.activeId === "string" ? record.activeId : null;
    return { kits: record.kits as BrandKit[], activeId };
  }

  async #writeState(state: StoredState): Promise<void> {
    await this.#storage.writeJson(BRAND_KITS_STORAGE_KEY, state);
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
