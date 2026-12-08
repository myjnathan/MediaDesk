import type { StorageDriver } from "../storage/storage-driver.ts";
import { isDraftTarget, type DraftTargetPlatform } from "../studio/draft-first.ts";
import type { ScheduleItem } from "../schedule/types.ts";
import { createIdea, listIdeas, normalizeNote, normalizeTags, normalizeTitle } from "./idea-inbox.ts";
import {
  IDEAS_STORAGE_KEY,
  IdeaError,
  type CreateIdeaInput,
  type Idea,
  type IdeaQuery,
} from "./types.ts";

type IdeaStorage = Pick<StorageDriver, "readJson" | "writeJson">;
const ID_PATTERN = /^idea-(\d+)$/;

export interface IdeaDraftCreatorInput {
  title: string;
  markdown: string;
}

export interface IdeaQueueInput {
  draftId: string;
  platform: DraftTargetPlatform;
}

export interface IdeaStoreOptions {
  storage: IdeaStorage;
  now?: () => Date;
  createDraft?: (input: IdeaDraftCreatorInput) => Promise<{ id: string }>;
  queueNextSlot?: (input: IdeaQueueInput) => Promise<{ item: ScheduleItem }>;
}

export interface CreateIdeaResult {
  idea: Idea;
  duplicateTitle: boolean;
}

export interface UpdateIdeaInput {
  id: string;
  title?: string;
  note?: string;
  tags?: string[];
}

export interface ConvertIdeaResult {
  idea: Idea;
  draftId: string;
}

export interface ScheduleIdeaResult {
  idea: Idea;
  item: ScheduleItem;
}

export interface RemoveIdeaResult {
  id: string;
  removed: boolean;
  ideas: Idea[];
}

function nextIdeaId(ideas: readonly Idea[]): string {
  let highest = 0;
  for (const idea of ideas) {
    const match = ID_PATTERN.exec(idea.id);
    if (match) highest = Math.max(highest, Number(match[1]));
  }
  return `idea-${String(highest + 1).padStart(4, "0")}`;
}

function requireId(value: unknown): string {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new IdeaError("INVALID_PAYLOAD", "idea id is required");
  }
  return value.trim();
}

export class IdeaStore {
  readonly #storage: IdeaStorage;
  readonly #now: () => Date;
  readonly #createDraft?: IdeaStoreOptions["createDraft"];
  readonly #queueNextSlot?: IdeaStoreOptions["queueNextSlot"];
  #chain: Promise<void> = Promise.resolve();

  constructor(options: IdeaStoreOptions) {
    this.#storage = options.storage;
    this.#now = options.now ?? (() => new Date());
    this.#createDraft = options.createDraft;
    this.#queueNextSlot = options.queueNextSlot;
  }

  async list(query: IdeaQuery = {}): Promise<Idea[]> {
    return listIdeas(await this.#readAll(), query);
  }

  async create(input: CreateIdeaInput): Promise<CreateIdeaResult> {
    return this.#exclusive(async () => {
      const ideas = await this.#readAll();
      const at = this.#now().toISOString();
      const idea = createIdea(input, at, nextIdeaId(ideas));
      const duplicateTitle = ideas.some(
        (entry) => entry.title.toLowerCase() === idea.title.toLowerCase(),
      );
      ideas.push(idea);
      await this.#writeAll(ideas);
      return { idea, duplicateTitle };
    });
  }

  async update(input: UpdateIdeaInput): Promise<Idea> {
    const id = requireId(input.id);
    return this.#exclusive(async () => {
      const ideas = await this.#readAll();
      const index = ideas.findIndex((idea) => idea.id === id);
      if (index < 0) throw new IdeaError("NOT_FOUND", `idea not found: ${id}`);
      const current = ideas[index]!;
      const updated: Idea = {
        ...current,
        title: input.title === undefined ? current.title : normalizeTitle(input.title),
        note: input.note === undefined ? current.note : normalizeNote(input.note),
        tags: input.tags === undefined ? current.tags : normalizeTags(input.tags),
        updatedAt: this.#now().toISOString(),
      };
      ideas[index] = updated;
      await this.#writeAll(ideas);
      return updated;
    });
  }

  async remove(id: string): Promise<RemoveIdeaResult> {
    const ideaId = requireId(id);
    return this.#exclusive(async () => {
      const ideas = await this.#readAll();
      const next = ideas.filter((idea) => idea.id !== ideaId);
      if (next.length === ideas.length) {
        return { id: ideaId, removed: false, ideas };
      }
      await this.#writeAll(next);
      return { id: ideaId, removed: true, ideas: next };
    });
  }

  async convertToDraft(id: string): Promise<ConvertIdeaResult> {
    const ideaId = requireId(id);
    if (!this.#createDraft) {
      throw new IdeaError("UNAVAILABLE", "draft creation is not configured");
    }
    return this.#exclusive(async () => {
      const ideas = await this.#readAll();
      const index = ideas.findIndex((idea) => idea.id === ideaId);
      if (index < 0) throw new IdeaError("NOT_FOUND", `idea not found: ${ideaId}`);
      const current = ideas[index]!;
      if (current.status !== "inbox" || current.draftId !== null) {
        throw new IdeaError("INVALID_PAYLOAD", "idea is already linked to a draft");
      }
      const draft = await this.#createDraft!({
        title: current.title,
        markdown: current.note,
      });
      const updated: Idea = {
        ...current,
        status: "draft",
        draftId: draft.id,
        updatedAt: this.#now().toISOString(),
      };
      ideas[index] = updated;
      await this.#writeAll(ideas);
      return { idea: updated, draftId: draft.id };
    });
  }

  async scheduleIdea(id: string, platform: DraftTargetPlatform): Promise<ScheduleIdeaResult> {
    const ideaId = requireId(id);
    if (!isDraftTarget(platform)) {
      throw new IdeaError("INVALID_PAYLOAD", "unknown draft platform");
    }
    if (!this.#queueNextSlot) {
      throw new IdeaError("UNAVAILABLE", "schedule queue is not configured");
    }
    return this.#exclusive(async () => {
      const ideas = await this.#readAll();
      const index = ideas.findIndex((idea) => idea.id === ideaId);
      if (index < 0) throw new IdeaError("NOT_FOUND", `idea not found: ${ideaId}`);
      const current = ideas[index]!;
      if (current.status === "scheduled") {
        throw new IdeaError("INVALID_PAYLOAD", "idea is already scheduled");
      }
      let draftId = current.draftId;
      if (!draftId) {
        if (!this.#createDraft) {
          throw new IdeaError("UNAVAILABLE", "draft creation is not configured");
        }
        const draft = await this.#createDraft({
          title: current.title,
          markdown: current.note,
        });
        draftId = draft.id;
      }
      const { item } = await this.#queueNextSlot!({ draftId, platform });
      if (item.status !== "scheduled") {
        throw new IdeaError("UNAVAILABLE", "queue did not schedule the draft");
      }
      const updated: Idea = {
        ...current,
        status: "scheduled",
        draftId,
        scheduleItemId: item.id,
        updatedAt: this.#now().toISOString(),
      };
      ideas[index] = updated;
      await this.#writeAll(ideas);
      return { idea: updated, item };
    });
  }

  async #readAll(): Promise<Idea[]> {
    let raw: unknown;
    try {
      raw = await this.#storage.readJson(IDEAS_STORAGE_KEY);
    } catch {
      throw new IdeaError("INVALID_PAYLOAD", "idea store is not valid JSON");
    }
    if (raw === null || raw === undefined) return [];
    if (!Array.isArray(raw)) {
      throw new IdeaError("INVALID_PAYLOAD", "idea store must be an array");
    }
    return raw as Idea[];
  }

  async #writeAll(ideas: Idea[]): Promise<void> {
    await this.#storage.writeJson(IDEAS_STORAGE_KEY, ideas);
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
