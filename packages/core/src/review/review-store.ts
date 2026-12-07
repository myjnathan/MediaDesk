import type { StorageDriver } from "../storage/storage-driver.ts";
import { scheduleNextReview, selectDailyQueue } from "./scheduler.ts";
import {
  DAILY_QUEUE_LIMIT,
  MAX_PASSAGE_CHARS,
  REVIEW_STORAGE_KEY,
  ReviewError,
  type ReviewGrade,
  type ReviewPassage,
} from "./types.ts";

type ReviewStorage = Pick<StorageDriver, "readJson" | "writeJson">;

const MAX_DRAFT_ID = 256;
const MAX_DRAFT_TITLE = 256;
const DEFAULT_DRAFT_TITLE = "未命名草稿";

export interface CapturePassageInput {
  draftId: string;
  markdown: string;
  start: number;
  end: number;
  title?: string;
}

export interface ReviewStoreOptions {
  storage: ReviewStorage;
  now?: () => Date;
}

function nextPassageId(passages: readonly ReviewPassage[]): string {
  let highest = 0;
  for (const passage of passages) {
    const match = /^rv-(\d+)$/.exec(passage.id);
    if (match) highest = Math.max(highest, Number(match[1]));
  }
  return `rv-${String(highest + 1).padStart(4, "0")}`;
}

export class ReviewStore {
  readonly #storage: ReviewStorage;
  readonly #now: () => Date;
  #chain: Promise<void> = Promise.resolve();

  constructor(options: ReviewStoreOptions) {
    this.#storage = options.storage;
    this.#now = options.now ?? (() => new Date());
  }

  async capturePassage(input: CapturePassageInput): Promise<ReviewPassage> {
    const draftId = typeof input.draftId === "string" ? input.draftId.trim() : "";
    if (draftId.length === 0 || draftId.length > MAX_DRAFT_ID) {
      throw new ReviewError("INVALID_PAYLOAD", "draftId must be 1-256 characters");
    }
    const { markdown, start, end } = input;
    if (typeof markdown !== "string") {
      throw new ReviewError("INVALID_PAYLOAD", "markdown must be a string");
    }
    if (
      typeof start !== "number" ||
      typeof end !== "number" ||
      !Number.isInteger(start) ||
      !Number.isInteger(end)
    ) {
      throw new ReviewError("INVALID_PAYLOAD", "start and end must be integers");
    }
    if (start < 0 || start >= end || end > markdown.length) {
      throw new ReviewError("INVALID_PAYLOAD", "selection offsets are out of range");
    }
    const text = markdown.slice(start, end).trim();
    if (text.length === 0) {
      throw new ReviewError("INVALID_PAYLOAD", "selection is empty");
    }
    const title = typeof input.title === "string" ? input.title.trim() : "";
    const at = this.#now().toISOString();

    return this.#exclusive(async () => {
      const passages = await this.#readAll();
      const passage: ReviewPassage = {
        id: nextPassageId(passages),
        draftId,
        draftTitle: title.length > 0 ? title.slice(0, MAX_DRAFT_TITLE) : DEFAULT_DRAFT_TITLE,
        text: text.slice(0, MAX_PASSAGE_CHARS),
        createdAt: at,
        dueAt: at,
        intervalDays: 0,
        repetitions: 0,
        status: "active",
      };
      passages.push(passage);
      await this.#writeAll(passages);
      return passage;
    });
  }

  async selectDailyQueue(limit = DAILY_QUEUE_LIMIT): Promise<ReviewPassage[]> {
    return selectDailyQueue(await this.#readAll(), this.#now(), limit);
  }

  async grade(id: string, action: ReviewGrade): Promise<ReviewPassage> {
    const passageId = typeof id === "string" ? id.trim() : "";
    if (passageId.length === 0) {
      throw new ReviewError("INVALID_PAYLOAD", "passage id is required");
    }
    if (action !== "keep" && action !== "master" && action !== "discard") {
      throw new ReviewError("INVALID_PAYLOAD", "unknown review grade");
    }
    return this.#exclusive(async () => {
      const passages = await this.#readAll();
      const index = passages.findIndex((passage) => passage.id === passageId);
      if (index < 0) {
        throw new ReviewError("NOT_FOUND", `passage not found: ${passageId}`);
      }
      const current = passages[index]!;
      // master/discard retire the passage without consulting the clock.
      let updated: ReviewPassage;
      if (action === "keep") {
        const advance = scheduleNextReview(current.repetitions, this.#now());
        updated = { ...current, ...advance, status: "active" };
      } else {
        updated = { ...current, status: action === "master" ? "mastered" : "discarded" };
      }
      passages[index] = updated;
      await this.#writeAll(passages);
      return updated;
    });
  }

  async list(): Promise<ReviewPassage[]> {
    return this.#readAll();
  }

  async #readAll(): Promise<ReviewPassage[]> {
    let raw: unknown;
    try {
      raw = await this.#storage.readJson(REVIEW_STORAGE_KEY);
    } catch {
      throw new ReviewError("CORRUPT_STORE", "review store is not valid JSON");
    }
    if (raw === null || raw === undefined) return [];
    if (!Array.isArray(raw)) {
      throw new ReviewError("CORRUPT_STORE", "review store must be an array");
    }
    return raw as ReviewPassage[];
  }

  async #writeAll(passages: ReviewPassage[]): Promise<void> {
    await this.#storage.writeJson(REVIEW_STORAGE_KEY, passages);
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
