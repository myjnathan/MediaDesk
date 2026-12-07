import type { StorageDriver } from "../storage/storage-driver.ts";
import {
  EMPTY_GOALS_STATE,
  GOALS_STORAGE_KEY,
  GoalError,
  MS_PER_DAY,
  type DraftDeadlineGoal,
  type GoalsLedgerState,
  type GoalsSummary,
} from "./types.ts";
import { applyWordDelta, buildGoalsSummary, localDateKey } from "./writing-goals.ts";

type GoalStorage = Pick<StorageDriver, "readJson" | "writeJson">;

const MAX_DRAFT_ID = 256;

export interface WritingGoalsStoreOptions {
  storage: GoalStorage;
  now?: () => Date;
  timeZone?: string;
}

export interface SetDeadlineInput {
  draftId: string;
  targetWords: number;
  deadline: string;
  currentWords: number;
}

function resolveTimeZone(value?: string): string {
  if (typeof value === "string" && value.trim().length > 0) return value.trim();
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}

function normalizeCountMap(value: unknown): Record<string, number> {
  const result: Record<string, number> = {};
  if (value && typeof value === "object" && !Array.isArray(value)) {
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      if (Number.isInteger(entry) && (entry as number) >= 0) result[key] = entry as number;
    }
  }
  return result;
}

function normalizeDeadlines(value: unknown): Record<string, DraftDeadlineGoal> {
  const result: Record<string, DraftDeadlineGoal> = {};
  if (value && typeof value === "object" && !Array.isArray(value)) {
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
      const goal = entry as Partial<DraftDeadlineGoal>;
      if (
        Number.isInteger(goal.targetWords) &&
        (goal.targetWords as number) >= 0 &&
        typeof goal.deadline === "string" &&
        !Number.isNaN(Date.parse(goal.deadline))
      ) {
        result[key] = { targetWords: goal.targetWords as number, deadline: goal.deadline };
      }
    }
  }
  return result;
}

export class WritingGoalsStore {
  readonly #storage: GoalStorage;
  readonly #now: () => Date;
  readonly #timeZone: string;
  #chain: Promise<void> = Promise.resolve();

  constructor(options: WritingGoalsStoreOptions) {
    this.#storage = options.storage;
    this.#now = options.now ?? (() => new Date());
    this.#timeZone = resolveTimeZone(options.timeZone);
  }

  get timeZone(): string {
    return this.#timeZone;
  }

  async recordDraftSave(draftId: string, wordCount: number): Promise<void> {
    const id = typeof draftId === "string" ? draftId.trim() : "";
    if (id.length === 0 || id.length > MAX_DRAFT_ID) {
      throw new GoalError("GOAL_INVALID_PAYLOAD", "draftId must be 1-256 characters");
    }
    if (!Number.isInteger(wordCount) || wordCount < 0) {
      throw new GoalError("GOAL_INVALID_PAYLOAD", "wordCount must be a non-negative integer");
    }
    const dateKey = localDateKey(this.#now(), this.#timeZone);
    await this.#exclusive(async () => {
      const state = await this.#readState();
      await this.#writeState(applyWordDelta(state, id, wordCount, dateKey));
    });
  }

  async setDailyTarget(targetWords: number): Promise<void> {
    if (!Number.isInteger(targetWords) || targetWords < 0) {
      throw new GoalError("GOAL_INVALID_PAYLOAD", "每日目标必须是非负整数");
    }
    await this.#exclusive(async () => {
      const state = await this.#readState();
      await this.#writeState({ ...state, dailyTarget: targetWords });
    });
  }

  async setDeadline(input: SetDeadlineInput): Promise<void> {
    const draftId = typeof input.draftId === "string" ? input.draftId.trim() : "";
    if (draftId.length === 0 || draftId.length > MAX_DRAFT_ID) {
      throw new GoalError("GOAL_INVALID_PAYLOAD", "draftId must be 1-256 characters");
    }
    if (!Number.isInteger(input.targetWords) || input.targetWords < 0) {
      throw new GoalError("GOAL_INVALID_PAYLOAD", "目标字数必须是非负整数");
    }
    if (!Number.isInteger(input.currentWords) || input.currentWords < 0) {
      throw new GoalError("GOAL_INVALID_PAYLOAD", "currentWords must be a non-negative integer");
    }
    const deadlineMs = typeof input.deadline === "string" ? Date.parse(input.deadline) : Number.NaN;
    if (Number.isNaN(deadlineMs)) {
      throw new GoalError("GOAL_INVALID_PAYLOAD", "截止日期不合法");
    }
    const daysLeft = Math.ceil((deadlineMs - this.#now().getTime()) / MS_PER_DAY);
    if (daysLeft <= 0) {
      throw new GoalError("GOAL_INVALID_PAYLOAD", "截止日期必须晚于今天");
    }
    if (input.targetWords <= input.currentWords) {
      throw new GoalError("GOAL_INVALID_PAYLOAD", "目标字数必须大于当前字数");
    }
    await this.#exclusive(async () => {
      const state = await this.#readState();
      await this.#writeState({
        ...state,
        deadlines: {
          ...state.deadlines,
          [draftId]: { targetWords: input.targetWords, deadline: input.deadline },
        },
      });
    });
  }

  async removeDeadline(draftId: string): Promise<void> {
    const id = typeof draftId === "string" ? draftId.trim() : "";
    if (id.length === 0) {
      throw new GoalError("GOAL_INVALID_PAYLOAD", "draftId is required");
    }
    await this.#exclusive(async () => {
      const state = await this.#readState();
      if (!(id in state.deadlines)) return;
      const deadlines = { ...state.deadlines };
      delete deadlines[id];
      await this.#writeState({ ...state, deadlines });
    });
  }

  async getState(): Promise<GoalsLedgerState> {
    return this.#readState();
  }

  async summary(
    wordCounts: Record<string, number>,
    titles: Record<string, string>,
  ): Promise<GoalsSummary> {
    return buildGoalsSummary(await this.#readState(), {
      now: this.#now(),
      timeZone: this.#timeZone,
      wordCounts,
      titles,
    });
  }

  async #readState(): Promise<GoalsLedgerState> {
    let raw: unknown;
    try {
      raw = await this.#storage.readJson(GOALS_STORAGE_KEY);
    } catch {
      throw new GoalError("CORRUPT_STORE", "writing goals store is not valid JSON");
    }
    if (raw === null || raw === undefined) {
      return { ...EMPTY_GOALS_STATE, activity: {}, baselines: {}, deadlines: {} };
    }
    if (typeof raw !== "object" || Array.isArray(raw)) {
      throw new GoalError("CORRUPT_STORE", "writing goals store must be an object");
    }
    const record = raw as Partial<GoalsLedgerState>;
    const dailyTarget =
      Number.isInteger(record.dailyTarget) && (record.dailyTarget as number) >= 0
        ? (record.dailyTarget as number)
        : 0;
    return {
      dailyTarget,
      activity: normalizeCountMap(record.activity),
      baselines: normalizeCountMap(record.baselines),
      deadlines: normalizeDeadlines(record.deadlines),
    };
  }

  async #writeState(state: GoalsLedgerState): Promise<void> {
    await this.#storage.writeJson(GOALS_STORAGE_KEY, state);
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
