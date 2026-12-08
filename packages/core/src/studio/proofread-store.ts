// StorageDriver-backed per-draft 校对 ignore whitelist. Every read/write is
// serialized; nothing here schedules, pushes or publishes, so Draft-First is
// preserved.

import type { StorageDriver } from "../storage/storage-driver.ts";
import type { ProofreadIgnoreEntry } from "./proofread.ts";

const PROOFREAD_STORAGE_KEY = "studio/proofread-ignore.json";

type ProofreadStorage = Pick<StorageDriver, "readJson" | "writeJson">;

export interface ProofreadIgnoreStoreOptions {
  storage: ProofreadStorage;
}

interface StoredState {
  [draftId: string]: ProofreadIgnoreEntry[];
}

function sameEntry(left: ProofreadIgnoreEntry, right: ProofreadIgnoreEntry): boolean {
  return left.ruleId === right.ruleId && left.term === right.term;
}

function copyEntries(entries: readonly ProofreadIgnoreEntry[]): ProofreadIgnoreEntry[] {
  return entries.map((entry) => ({ ruleId: entry.ruleId, term: entry.term }));
}

export class ProofreadIgnoreStore {
  readonly #storage: ProofreadStorage;
  #chain: Promise<void> = Promise.resolve();

  constructor(options: ProofreadIgnoreStoreOptions) {
    this.#storage = options.storage;
  }

  async list(draftId: string): Promise<ProofreadIgnoreEntry[]> {
    const state = await this.#readState();
    return copyEntries(state[draftId] ?? []);
  }

  /** Add (ignored=true) or remove one entry; returns the draft's current list. */
  async set(
    draftId: string,
    entry: ProofreadIgnoreEntry,
    ignored: boolean,
  ): Promise<ProofreadIgnoreEntry[]> {
    return this.#exclusive(async () => {
      const state = await this.#readState();
      const current = state[draftId] ?? [];
      let next: ProofreadIgnoreEntry[];
      if (ignored) {
        next = current.some((item) => sameEntry(item, entry))
          ? copyEntries(current)
          : [...copyEntries(current), { ruleId: entry.ruleId, term: entry.term }];
      } else {
        next = current.filter((item) => !sameEntry(item, entry)).map((item) => ({
          ruleId: item.ruleId,
          term: item.term,
        }));
      }
      if (next.length === 0) delete state[draftId];
      else state[draftId] = next;
      await this.#storage.writeJson(PROOFREAD_STORAGE_KEY, state);
      return copyEntries(next);
    });
  }

  async #readState(): Promise<StoredState> {
    const raw = await this.#storage.readJson(PROOFREAD_STORAGE_KEY);
    if (raw === null || raw === undefined) return {};
    if (typeof raw !== "object" || Array.isArray(raw)) return {};
    const state: StoredState = {};
    for (const [draftId, value] of Object.entries(raw as Record<string, unknown>)) {
      if (!Array.isArray(value)) continue;
      const entries: ProofreadIgnoreEntry[] = [];
      for (const item of value) {
        if (typeof item !== "object" || item === null || Array.isArray(item)) continue;
        const record = item as Record<string, unknown>;
        if (typeof record.ruleId !== "string" || typeof record.term !== "string") continue;
        if (record.ruleId.length === 0 || record.term.length === 0) continue;
        entries.push({ ruleId: record.ruleId, term: record.term });
      }
      if (entries.length > 0) state[draftId] = entries;
    }
    return state;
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
