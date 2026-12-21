import crypto from "node:crypto";
import { isDraftTarget } from "../../../../packages/core/src/studio/draft-first.ts";
import { StoryCheckpointStore, type CheckpointOperation } from "./story-checkpoint.ts";
import {
  DELEGATE_STEPS, DELEGATES_STORAGE_KEY, SerialLock, applyResult, cloneDelegate, delegateCheckpointKey,
  parseDelegates, stepPayload, type BackgroundDelegate, type BackgroundDelegateServiceOptions,
  type CreateDelegateInput, type DelegateAlert, type DelegateRunner,
} from "./background-delegate-types.ts";

export * from "./background-delegate-types.ts";

type AbortReason = "none" | "pause" | "revoke" | "quit";
type RunState = { reason: AbortReason };
interface RunEntry { controller: AbortController; state: RunState; promise: Promise<void>; }

export class BackgroundDelegateService {
  readonly #storage: BackgroundDelegateServiceOptions["storage"];
  readonly #checkpoints: StoryCheckpointStore;
  readonly #accountId: () => Promise<string | null>;
  readonly #runner: DelegateRunner;
  readonly #notify: (alert: DelegateAlert) => void | Promise<void>;
  readonly #now: () => Date;
  readonly #idFactory: () => string;
  readonly #onError: (error: unknown) => void;
  readonly #runs = new Map<string, RunEntry>();
  readonly #lock = new SerialLock();
  #records: BackgroundDelegate[] | null = null;
  #stopping = false;

  constructor(options: BackgroundDelegateServiceOptions) {
    this.#storage = options.storage;
    this.#checkpoints = options.checkpoints;
    this.#accountId = options.accountId ?? (async () => null);
    this.#runner = options.runner;
    this.#notify = options.notify ?? (() => undefined);
    this.#now = options.now ?? (() => new Date());
    this.#idFactory = options.idFactory ?? (() => crypto.randomUUID());
    this.#onError = options.onError ?? ((error) => {
      console.warn("Background delegate error:", error instanceof Error ? error.message : "unknown");
    });
  }

  async list(): Promise<BackgroundDelegate[]> {
    const account = await this.#accountId();
    return this.#lock.run(async () => {
      const items = await this.#ensureLoaded();
      return items.filter((item) => item.accountId === account).map(cloneDelegate);
    });
  }

  async create(input: CreateDelegateInput): Promise<BackgroundDelegate> {
    if (this.#stopping) throw new Error("应用正在退出，无法创建后台委托。");
    const draftId = typeof input.draftId === "string" ? input.draftId.trim() : "";
    if (!draftId || draftId.length > 120) throw new Error("委托主题需为 1 至 120 个字符。");
    if (!isDraftTarget(input.platform)) throw new Error("不支持的目标平台。");
    const account = await this.#accountId();
    const outcome = await this.#lock.run(async () => {
      if (this.#stopping) throw new Error("应用正在退出，无法创建后台委托。");
      const items = await this.#ensureLoaded();
      const duplicate = input.scheduleItemId
        ? items.find((item) => item.accountId === account && item.scheduleItemId === input.scheduleItemId &&
            (item.status === "active" || item.status === "paused"))
        : undefined;
      if (duplicate) return { record: cloneDelegate(duplicate), isNew: false };
      const now = this.#now().toISOString();
      const record: BackgroundDelegate = {
        id: this.#nextId(items),
        accountId: account,
        draftId,
        platform: input.platform,
        status: "active",
        candidateAlerts: input.candidateAlerts ?? true,
        createdAt: now,
        updatedAt: now,
        ...(input.scheduleItemId ? { scheduleItemId: input.scheduleItemId } : {}),
      };
      items.push(record);
      await this.#save();
      return { record: cloneDelegate(record), isNew: true };
    });
    if (outcome.isNew) void this.#startRun(outcome.record.id);
    return outcome.record;
  }

  async pause(id: string): Promise<BackgroundDelegate | null> {
    const updated = await this.#transition(id, (record) => {
      if (record.status !== "active") return false;
      record.status = "paused";
      return true;
    });
    if (updated?.status === "paused") this.#abort(id, "pause");
    return updated;
  }

  async resume(id: string): Promise<BackgroundDelegate | null> {
    if (this.#stopping) throw new Error("应用正在退出，无法继续后台委托。");
    const updated = await this.#transition(id, (record) => {
      if (this.#stopping) throw new Error("应用正在退出，无法继续后台委托。");
      if (record.status === "revoked" || record.status === "completed") return false;
      if (record.status === "active") return false;
      record.status = "active";
      delete record.lastError;
      return true;
    });
    if (updated?.status === "active" && !this.#stopping) void this.#startRun(id);
    return updated;
  }

  async revoke(id: string): Promise<BackgroundDelegate | null> {
    const updated = await this.#transition(id, (record) => {
      if (record.status === "revoked") return false;
      record.status = "revoked";
      return true;
    });
    if (updated?.status === "revoked") this.#abort(id, "revoke");
    return updated;
  }

  async setCandidateAlerts(id: string, candidateAlerts: boolean): Promise<BackgroundDelegate | null> {
    if (typeof candidateAlerts !== "boolean") throw new Error("候选提醒开关无效。");
    const account = await this.#accountId();
    return this.#lock.run(async () => {
      const items = await this.#ensureLoaded();
      const record = items.find((item) => item.id === id && item.accountId === account);
      if (!record) return null;
      if (record.candidateAlerts !== candidateAlerts) {
        record.candidateAlerts = candidateAlerts;
        record.updatedAt = this.#now().toISOString();
        await this.#save();
      }
      return cloneDelegate(record);
    });
  }

  async stopAll(): Promise<void> {
    this.#stopping = true;
    const runs = await this.#lock.run(async () => {
      const items = await this.#ensureLoaded();
      const stamp = this.#now().toISOString();
      let changed = false;
      for (const item of items) {
        if (item.status !== "active") continue;
        item.status = "stopped";
        item.updatedAt = stamp;
        changed = true;
      }
      if (changed) await this.#save();
      const active = [...this.#runs.values()];
      for (const run of active) {
        if (run.state.reason === "none") run.state.reason = "quit";
        run.controller.abort();
      }
      return active;
    });
    await Promise.all(runs.map((run) => run.promise.catch((error) => this.#onError(error))));
  }

  async resumeOnLaunch(): Promise<void> {
    if (this.#stopping) return;
    const account = await this.#accountId();
    await this.#lock.run(async () => {
      if (this.#stopping) return;
      const items = await this.#ensureLoaded();
      const stamp = this.#now().toISOString();
      let changed = false;
      for (const record of items) {
        if (record.accountId !== account || record.status !== "stopped") continue;
        record.status = "active"; delete record.lastError;
        record.updatedAt = stamp;
        changed = true;
      }
      if (changed) await this.#save();
    });
    const items = await this.list();
    const started: Promise<void>[] = [];
    for (const record of items) {
      if (record.status === "active") started.push(this.#startRun(record.id));
    }
    await Promise.all(started);
  }

  async waitForIdle(): Promise<void> {
    for (;;) {
      const runs = [...this.#runs.values()];
      if (runs.length === 0) return;
      await Promise.all(runs.map((run) => run.promise));
      await Promise.resolve();
    }
  }

  #nextId(items: readonly BackgroundDelegate[]): string {
    for (let attempt = 0; attempt < 16; attempt += 1) {
      const id = this.#idFactory();
      if (typeof id === "string" && id && !items.some((item) => item.id === id)) return id;
    }
    throw new Error("无法生成后台委托标识。");
  }

  async #transition(
    id: string,
    mutate: (record: BackgroundDelegate) => boolean,
  ): Promise<BackgroundDelegate | null> {
    const account = await this.#accountId();
    return this.#lock.run(async () => {
      const items = await this.#ensureLoaded();
      const record = items.find((item) => item.id === id && item.accountId === account);
      if (!record) return null;
      if (mutate(record)) {
        record.updatedAt = this.#now().toISOString();
        await this.#save();
      }
      return cloneDelegate(record);
    });
  }

  async #ensureLoaded(): Promise<BackgroundDelegate[]> {
    if (this.#records) return this.#records;
    const raw = await this.#storage.readJson<unknown>(DELEGATES_STORAGE_KEY);
    this.#records = parseDelegates(raw);
    return this.#records;
  }

  async #save(): Promise<void> {
    await this.#storage.writeJson(DELEGATES_STORAGE_KEY, this.#records ?? []);
  }

  async #read(id: string): Promise<BackgroundDelegate | undefined> {
    return this.#lock.run(async () => {
      const items = await this.#ensureLoaded();
      const record = items.find((item) => item.id === id);
      return record ? cloneDelegate(record) : undefined;
    });
  }

  async #update(id: string, mutate: (record: BackgroundDelegate) => void): Promise<void> {
    await this.#lock.run(async () => {
      const items = await this.#ensureLoaded();
      const record = items.find((item) => item.id === id);
      if (!record) return;
      mutate(record);
      record.updatedAt = this.#now().toISOString();
      await this.#save();
    });
  }

  #abort(id: string, reason: Exclude<AbortReason, "none">): void {
    const run = this.#runs.get(id);
    if (!run) return;
    if (run.state.reason === "none") run.state.reason = reason;
    run.controller.abort();
  }

  #settleAborted(key: string, op: CheckpointOperation, reason: AbortReason): void {
    if (reason === "pause" || reason === "revoke") this.#checkpoints.cancelOperation(key, op.opId);
    else this.#checkpoints.markUnknown(key, op);
  }

  #startRun(delegateId: string): Promise<void> {
    if (this.#stopping) return Promise.resolve();
    const existing = this.#runs.get(delegateId);
    if (existing) {
      return existing.state.reason === "none"
        ? existing.promise
        : existing.promise.then(() => this.#startRun(delegateId));
    }
    const controller = new AbortController();
    const state: RunState = { reason: "none" };
    const entry: RunEntry = { controller, state, promise: Promise.resolve() };
    const promise = this.#run(delegateId, controller, state)
      .catch((error) => {
        this.#onError(error);
      })
      .finally(() => {
        if (this.#runs.get(delegateId) === entry) this.#runs.delete(delegateId);
      });
    entry.promise = promise;
    this.#runs.set(delegateId, entry);
    return promise;
  }

  async #run(delegateId: string, controller: AbortController, state: RunState): Promise<void> {
    const signal = controller.signal;
    let currentKey = "";
    let currentOp: CheckpointOperation | undefined;
    try {
      for (const step of DELEGATE_STEPS) {
        if (signal.aborted || state.reason !== "none") return;
        const delegate = await this.#read(delegateId);
        if (!delegate || delegate.status !== "active") return;
        const account = await this.#accountId();
        if (account !== delegate.accountId) {
          await this.#stop(delegateId, "创作身份已切换，后台委托已停止以隔离数据。");
          return;
        }
        const key = delegateCheckpointKey(delegate, step);
        const cached = this.#checkpoints.peek(key);
        if (cached?.status === "done") continue;
        if (cached?.status === "unknown" || cached?.status === "pending") {
          if (cached.status === "pending") this.#checkpoints.markUnknown(key, { opId: cached.opId, revision: cached.revision });
          await this.#stop(delegateId, "上一步结果未知，已停止以避免重复扣费。请先核对模型用量。");
          return;
        }
        currentKey = key;
        currentOp = this.#checkpoints.beginOperation(key);
        await this.#update(delegateId, (record) => {
          record.lastStep = step;
          delete record.lastError;
        });
        if (signal.aborted || state.reason !== "none") {
          this.#settleAborted(currentKey, currentOp, state.reason);
          return;
        }
        const prior = step === "draft"
          ? this.#checkpoints.peek(delegateCheckpointKey(delegate, "research"))
          : undefined;
        const result = await this.#runner({ delegate, step, signal, prior });
        if (signal.aborted || state.reason !== "none") {
          this.#settleAborted(currentKey, currentOp, state.reason);
          return;
        }
        const activeAccount = await this.#accountId();
        if (signal.aborted || state.reason !== "none" || this.#stopping) {
          this.#settleAborted(currentKey, currentOp, state.reason);
          return;
        }
        if (activeAccount !== delegate.accountId) {
          this.#checkpoints.cancelOperation(currentKey, currentOp.opId);
          await this.#stop(delegateId, "创作身份已切换，后台委托已停止以隔离数据。");
          return;
        }
        if (!this.#checkpoints.resolveOperation(currentKey, currentOp, stepPayload(step, result))) {
          await this.#stop(delegateId, "后台结果在生成期间已被取消或修改，本次结果已丢弃。");
          return;
        }
        currentOp = undefined;
        await this.#update(delegateId, (record) => applyResult(record, result));
      }
      if (signal.aborted || state.reason !== "none") return;
      await this.#complete(delegateId);
    } catch (error) {
      if (state.reason !== "none" || signal.aborted) {
        if (currentOp) this.#settleAborted(currentKey, currentOp, state.reason);
        return;
      }
      const reason = error instanceof Error && error.message.trim()
        ? error.message.trim().slice(0, 400)
        : "后台委托未完成。";
      if (currentOp) {
        this.#checkpoints.markUnknown(currentKey, currentOp);
        await this.#stop(delegateId, `${reason}；结果未知，已停止以避免重复扣费。`);
      } else {
        await this.#stop(delegateId, reason);
      }
    }
  }

  async #stop(delegateId: string, message: string): Promise<void> {
    await this.#update(delegateId, (record) => {
      if (record.status !== "active") return;
      record.status = "stopped";
      record.lastError = message;
    });
  }

  async #complete(delegateId: string): Promise<void> {
    const outcome = await this.#lock.run(async () => {
      const items = await this.#ensureLoaded();
      const record = items.find((item) => item.id === delegateId);
      if (!record || record.status !== "active") return null;
      const account = await this.#accountId();
      if (account !== record.accountId) {
        record.status = "stopped";
        record.lastError = "创作身份已切换，后台委托已停止以隔离数据。";
        record.updatedAt = this.#now().toISOString();
        await this.#save();
        return null;
      }
      const stamp = this.#now().toISOString();
      record.status = "completed";
      record.updatedAt = stamp;
      delete record.lastError;
      const alert = record.candidateAlerts && !record.alertedAt;
      if (alert) record.alertedAt = stamp;
      await this.#save();
      return { delegate: cloneDelegate(record), alert };
    });
    if (!outcome?.alert || this.#stopping) return;
    if ((await this.#accountId()) !== outcome.delegate.accountId) return;
    const title = outcome.delegate.candidateTitle ?? outcome.delegate.draftId;
    try {
      await this.#notify({
        delegate: outcome.delegate,
        title: "后台候选已准备",
        body: `${title} 的本地候选已就绪，等待你查看。`,
      });
    } catch (error) {
      this.#onError(error);
    }
  }
}
