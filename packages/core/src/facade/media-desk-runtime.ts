import { randomUUID } from "node:crypto";
import type {
  RemoteBriefing,
  RemoteDraft,
  RemotePlatformSnapshot,
  RemoteSubagent,
} from "../contracts/remote-api.ts";
import type {
  McpContentSource,
  McpDraftRequest,
  McpVaultLike,
} from "../mcp-client/index.ts";
import { MemoryStorageDriver, type StorageDriver } from "../storage/storage-driver.ts";
import { KeyedMutex } from "../storage/keyed-mutex.ts";
import {
  SubagentCoordinator,
  type SubagentRecord,
} from "../subagents/subagent-coordinator.ts";
import {
  pushToDrafts,
  StudioError,
  type DraftPushTransport,
  type DraftTargetPlatform,
} from "../studio/draft-first.ts";
import type { ChannelVariantStore } from "../studio/channel-variants.ts";
import { countWords, type WritingGoalsStore } from "../goals/index.ts";
import { TemplateStore } from "../templates/index.ts";
import {
  rewriteDraftRecord,
  type DraftRewriteFn,
  type DraftRewriteResult,
} from "./remote-rewrite.ts";

const BRIEFINGS_KEY = "runtime/briefings.json";
const DRAFTS_KEY = "runtime/drafts.json";
const SNAPSHOTS_KEY = "runtime/snapshots.json";
const SUBAGENTS_KEY = "runtime/subagents.json";

const DEFAULT_DRAFT_TITLE = "未命名草稿";
const MAX_DRAFT_MARKDOWN = 20000;

export class MediaDeskRuntimeError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(`MediaDeskRuntimeError: ${code}: ${message}`);
    this.name = "MediaDeskRuntimeError";
    this.code = code;
  }
}

export interface DraftRecord extends RemoteDraft {
  serverId: string;
  sourceDocumentId: string;
  fetchedAt: string;
  importedAt: string;
  url?: string;
  pushedAt?: string;
  platform?: DraftTargetPlatform;
  pushMode?: "drafts";
  remoteDraftId?: string;
}

export interface SnapshotRecord extends RemotePlatformSnapshot {
  id: string;
  platform: string;
  syncedAt: string;
}

export type BriefingRecord = RemoteBriefing;

export interface MediaDeskRuntimeOptions {
  storage?: StorageDriver;
  vault?: McpVaultLike;
  mcp?: McpContentSource;
  now?: () => Date;
  generateBriefing?: () => Promise<Omit<RemoteBriefing, "id">>;
  syncPlatforms?: (platforms?: string[]) => Promise<RemotePlatformSnapshot[]>;
  draftTransport?: DraftPushTransport;
  rewriteDraft?: DraftRewriteFn;
  variantStore?: ChannelVariantStore;
  writingGoals?: WritingGoalsStore;
}

export class MediaDeskRuntime {
  readonly subagents: SubagentCoordinator;
  readonly #storage: StorageDriver;
  readonly #vault: McpVaultLike | undefined;
  readonly #mcp: McpContentSource | undefined;
  readonly #now: () => Date;
  readonly #generateBriefing: MediaDeskRuntimeOptions["generateBriefing"];
  readonly #syncPlatforms: MediaDeskRuntimeOptions["syncPlatforms"];
  readonly #draftTransport: DraftPushTransport | undefined;
  readonly #rewriteDraft: DraftRewriteFn | undefined;
  readonly variantStore: ChannelVariantStore | undefined;
  readonly templatesStore: TemplateStore;
  readonly #writingGoals: WritingGoalsStore | undefined;
  readonly #writes = new Set<Promise<void>>();
  readonly #locks = new KeyedMutex();

  constructor(options: MediaDeskRuntimeOptions = {}) {
    this.#storage = options.storage ?? new MemoryStorageDriver();
    this.#vault = options.vault;
    this.#mcp = options.mcp;
    this.#now = options.now ?? (() => new Date());
    this.#generateBriefing = options.generateBriefing;
    this.#syncPlatforms = options.syncPlatforms;
    this.#draftTransport = options.draftTransport;
    this.#rewriteDraft = options.rewriteDraft;
    this.variantStore = options.variantStore;
    this.templatesStore = new TemplateStore({ storage: this.#storage, now: this.#now });
    this.#writingGoals = options.writingGoals;
    this.subagents = new SubagentCoordinator({ now: this.#now });
  }

  static async create(options: MediaDeskRuntimeOptions = {}): Promise<MediaDeskRuntime> {
    return new MediaDeskRuntime(options);
  }

  get vault(): McpVaultLike | undefined {
    return this.#vault;
  }

  get hasDraftTransport(): boolean {
    return this.#draftTransport !== undefined;
  }

  async generateBriefing(): Promise<BriefingRecord> {
    if (!this.#generateBriefing) throw new MediaDeskRuntimeError("briefing_not_configured", "no briefing generator is configured");
    const generated = await this.#generateBriefing();
    const record: BriefingRecord = { ...generated, id: `brief_${randomUUID()}` };
    await this.#append(BRIEFINGS_KEY, record);
    return record;
  }

  async saveBriefing(
    briefing: Omit<BriefingRecord, "id"> & { id?: string },
  ): Promise<BriefingRecord> {
    const record: BriefingRecord = {
      ...briefing,
      id: briefing.id ?? `brief_${randomUUID()}`,
    };
    await this.#append(BRIEFINGS_KEY, record);
    return record;
  }

  async listBriefings(): Promise<BriefingRecord[]> {
    return this.#readList<BriefingRecord>(BRIEFINGS_KEY);
  }

  async latestBriefing(): Promise<BriefingRecord | null> {
    const items = await this.listBriefings();
    return items.at(-1) ?? null;
  }

  async syncPlatforms(platforms?: string[]): Promise<SnapshotRecord[]> {
    if (!this.#syncPlatforms) throw new MediaDeskRuntimeError("sync_not_configured", "no platform sync is configured");
    const syncedAt = this.#now().toISOString();
    const received = await this.#syncPlatforms(platforms);
    const records: SnapshotRecord[] = received.map((item) => ({
      ...item,
      id: `snap_${randomUUID()}`,
      platform: item.platform,
      syncedAt: item.syncedAt ?? syncedAt,
    }));
    await this.#appendMany(SNAPSHOTS_KEY, records);
    return records;
  }

  async listSnapshots(): Promise<SnapshotRecord[]> {
    return this.#readList<SnapshotRecord>(SNAPSHOTS_KEY);
  }

  async importMcpDraft(input: McpDraftRequest): Promise<DraftRecord> {
    if (!this.#mcp) throw new MediaDeskRuntimeError("mcp_not_configured", "no MCP content source is configured");
    const fetched = await this.#mcp.fetchDocumentAsDraft(input);
    const createdAt = this.#now().toISOString();
    const draft: DraftRecord = {
      id: `draft_${randomUUID()}`,
      serverId: fetched.serverId,
      sourceDocumentId: fetched.sourceDocumentId,
      source: fetched.source,
      title: fetched.title,
      markdown: fetched.markdown,
      status: "draft",
      createdAt,
      updatedAt: createdAt,
      fetchedAt: fetched.fetchedAt,
      importedAt: createdAt,
    };
    if (fetched.url) draft.url = fetched.url;
    await this.#append(DRAFTS_KEY, draft);
    return draft;
  }

  async createDraft(
    input: { title?: string; markdown?: string } = {},
  ): Promise<DraftRecord> {
    const trimmedTitle = typeof input.title === "string" ? input.title.trim() : "";
    const markdown = typeof input.markdown === "string" ? input.markdown : "";
    if (markdown.length > MAX_DRAFT_MARKDOWN) {
      throw new MediaDeskRuntimeError("invalid_payload", `draft markdown exceeds ${MAX_DRAFT_MARKDOWN} characters`);
    }
    const createdAt = this.#now().toISOString();
    const draft: DraftRecord = {
      id: `draft_${randomUUID()}`,
      serverId: "",
      sourceDocumentId: "",
      source: "local",
      title: trimmedTitle.length > 0 ? trimmedTitle : DEFAULT_DRAFT_TITLE,
      markdown,
      status: "draft",
      createdAt,
      updatedAt: createdAt,
      fetchedAt: createdAt,
      importedAt: createdAt,
    };
    await this.#append(DRAFTS_KEY, draft);
    return draft;
  }

  async listDrafts(): Promise<DraftRecord[]> {
    return this.#readList<DraftRecord>(DRAFTS_KEY);
  }

  async pushDraft(draftId: string): Promise<DraftRecord> {
    return this.#locks.run(DRAFTS_KEY, async () => {
      const drafts = await this.listDrafts();
      const index = drafts.findIndex((draft) => draft.id === draftId);
      if (index < 0) throw new MediaDeskRuntimeError("draft_not_found", `draft ${draftId} does not exist`);
      const updatedAt = this.#now().toISOString();
      const updated: DraftRecord = { ...drafts[index], status: "pushed", updatedAt, pushedAt: updatedAt };
      drafts[index] = updated;
      await this.#storage.writeJson(DRAFTS_KEY, drafts);
      return updated;
    });
  }

  async rewriteDraft(draftId: string, instruction: string): Promise<DraftRewriteResult> {
    return rewriteDraftRecord(this, this.#rewriteDraft, draftId, instruction);
  }

  async getDraft(draftId: string): Promise<DraftRecord> {
    const drafts = await this.listDrafts();
    const draft = drafts.find((item) => item.id === draftId);
    if (!draft) throw new MediaDeskRuntimeError("draft_not_found", `draft ${draftId} does not exist`);
    return draft;
  }

  async saveDraft(
    draftId: string,
    patch: { title?: string; markdown?: string },
  ): Promise<DraftRecord> {
    const updated = await this.#locks.run(DRAFTS_KEY, async () => {
      const drafts = await this.listDrafts();
      const index = drafts.findIndex((draft) => draft.id === draftId);
      if (index < 0) throw new MediaDeskRuntimeError("draft_not_found", `draft ${draftId} does not exist`);
      const next: DraftRecord = { ...drafts[index], updatedAt: this.#now().toISOString() };
      if (patch.title !== undefined) next.title = patch.title;
      if (patch.markdown !== undefined) next.markdown = patch.markdown;
      drafts[index] = next;
      await this.#storage.writeJson(DRAFTS_KEY, drafts);
      return next;
    });
    if (this.#writingGoals) {
      await this.#writingGoals.recordDraftSave(draftId, countWords(updated.markdown ?? ""));
    }
    return updated;
  }

  async pushDraftToDrafts(
    draftId: string,
    platform: DraftTargetPlatform,
    options?: { title?: string; markdown?: string },
  ): Promise<DraftRecord> {
    const draft = await this.getDraft(draftId);
    const resolved = this.variantStore
      ? await this.variantStore.resolve(draftId, platform, draft.title, draft.markdown)
      : { title: draft.title, markdown: draft.markdown };
    const pushed = await pushToDrafts(
      {
        platform,
        draftId,
        title: options?.title ?? resolved.title,
        markdown: options?.markdown ?? resolved.markdown,
      },
      this.#draftTransport,
    );
    if (!pushed.remoteDraftId?.trim()) {
      throw new StudioError("delivery_unknown", "No draft receipt returned");
    }
    return this.#locks.run(DRAFTS_KEY, async () => {
      const drafts = await this.listDrafts();
      const index = drafts.findIndex((item) => item.id === draftId);
      if (index < 0) throw new MediaDeskRuntimeError("draft_not_found", `draft ${draftId} does not exist`);
      const updatedAt = this.#now().toISOString();
      const updated: DraftRecord = {
        ...drafts[index]!,
        status: "pushed",
        pushMode: "drafts",
        platform: pushed.platform,
        updatedAt,
        pushedAt: updatedAt,
      };
      if (pushed.remoteDraftId !== undefined) updated.remoteDraftId = pushed.remoteDraftId;
      if (pushed.url !== undefined) updated.url = pushed.url;
      else delete updated.url;
      drafts[index] = updated;
      await this.#storage.writeJson(DRAFTS_KEY, drafts);
      return updated;
    });
  }

  async runSubagent(type: string, input?: unknown): Promise<unknown> {
    const handle = this.subagents.submit(type, input);
    const record = await handle.done;
    await this.#append(SUBAGENTS_KEY, record);
    if (record.state === "failed") throw new MediaDeskRuntimeError("subagent_failed", record.error ?? `subagent ${type} failed`);
    if (record.state === "cancelled") throw new MediaDeskRuntimeError("subagent_cancelled", `subagent ${type} was cancelled`);
    return record.result;
  }

  async startSubagent(type: string, input?: unknown): Promise<RemoteSubagent> {
    const handle = this.subagents.submit(type, input);
    const write = handle.done.then((record: SubagentRecord) =>
      this.#append(SUBAGENTS_KEY, record),
    );
    this.#writes.add(write);
    const record = this.subagents.get(handle.id);
    if (!record) throw new MediaDeskRuntimeError("subagent_not_found", `subagent ${handle.id} vanished`);
    return record;
  }

  async listSubagents(): Promise<RemoteSubagent[]> {
    return this.#readList<RemoteSubagent>(SUBAGENTS_KEY);
  }

  async close(): Promise<void> {
    await this.subagents.close();
    await Promise.allSettled(this.#writes);
    await this.#mcp?.close?.();
  }

  async #readList<T>(key: string): Promise<T[]> {
    const parsed = await this.#storage.readJson<unknown>(key);
    if (parsed === null) return [];
    if (!Array.isArray(parsed)) throw new MediaDeskRuntimeError("corrupt_store", `stored collection ${key} is not an array`);
    return parsed as T[];
  }

  async #append(key: string, item: unknown): Promise<void> {
    await this.#locks.run(key, async () => {
      const items = await this.#readList<unknown>(key);
      items.push(item);
      await this.#storage.writeJson(key, items);
    });
  }

  async #appendMany(key: string, items: unknown[]): Promise<void> {
    await this.#locks.run(key, async () => {
      const existing = await this.#readList<unknown>(key);
      existing.push(...items);
      await this.#storage.writeJson(key, existing);
    });
  }
}
