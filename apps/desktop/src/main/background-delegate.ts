import crypto from "node:crypto";
import { isDraftTarget } from "../../../../packages/core/src/studio/draft-first.ts";
import {
  DELEGATES_STORAGE_KEY, SerialLock, cloneDelegate, parseDelegates,
  type BackgroundDelegate, type BackgroundDelegateServiceOptions,
  type DelegateHarnessObservation,
  type CreateDelegateInput, type DelegateAlert, type DelegateRunner,
} from "./background-delegate-types.ts";
import { DelegateHarnessJournal } from "./background-delegate-session.ts";
import {
  runBackgroundDelegate, type DelegateAbortReason, type DelegateRunState,
} from "./background-delegate-runtime.ts";

export * from "./background-delegate-types.ts";

interface RunEntry { controller: AbortController; state: DelegateRunState; promise: Promise<void>; }
export class BackgroundDelegateService {
  readonly #storage: BackgroundDelegateServiceOptions["storage"];
  readonly #checkpoints: BackgroundDelegateServiceOptions["checkpoints"];
  readonly #accountId: () => Promise<string | null>;
  readonly #runner: DelegateRunner;
  readonly #notify: (alert: DelegateAlert) => void | Promise<void>;
  readonly #now: () => Date;
  readonly #idFactory: () => string;
  readonly #onError: (error: unknown) => void;
  readonly #workerEntry: string | null;
  readonly #journal: DelegateHarnessJournal;
  readonly #runs = new Map<string, RunEntry>();
  readonly #alertsInFlight = new Set<string>();
  readonly #pausing = new Set<string>(); readonly #abortOnPause: boolean;
  readonly #lock = new SerialLock();
  #records: BackgroundDelegate[] | null = null;
  #stopping = false;

  constructor(options: BackgroundDelegateServiceOptions) {
    this.#storage = options.storage;
    this.#checkpoints = options.checkpoints;
    this.#accountId = options.accountId ?? (async () => null);
    this.#runner = options.runner; this.#abortOnPause = options.runner.abortOnPause === true;
    this.#notify = options.notify ?? (() => undefined);
    this.#now = options.now ?? (() => new Date());
    this.#journal = new DelegateHarnessJournal(this.#storage, this.#now);
    this.#idFactory = options.idFactory ?? (() => crypto.randomUUID());
    this.#workerEntry = options.workerEntry ?? null;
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
  async listObserved(): Promise<Array<BackgroundDelegate & { harness: DelegateHarnessObservation | null }>> {
    return Promise.all((await this.list()).map(async (record) => ({
      ...record, harness: await this.#journal.observe(record),
    })));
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
    this.#pausing.add(id);
    try {
      const updated = await this.#transition(id, (record) => {
        if (record.status !== "active") return false;
        record.status = "paused";
        return true;
      });
      if (updated?.status === "paused") {
        if (this.#abortOnPause) this.#abort(id, "pause");
        await this.#journal.pauseExisting(updated);
      }
      return updated;
    } finally {
      this.#pausing.delete(id);
    }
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
    if (updated?.status === "active" && !this.#stopping) void this.#startRun(id, true);
    return updated;
  }
  async revoke(id: string): Promise<BackgroundDelegate | null> {
    const updated = await this.#transition(id, (record) => {
      if (record.status === "revoked") return false;
      record.status = "revoked";
      delete record.alertPending;
      return true;
    });
    if (updated?.status === "revoked") {
      this.#abort(id, "revoke");
      await this.#journal.cancelExisting(updated);
    }
    return updated;
  }
  async setCandidateAlerts(id: string, candidateAlerts: boolean): Promise<BackgroundDelegate | null> {
    if (typeof candidateAlerts !== "boolean") throw new Error("候选提醒开关无效。");
    const account = await this.#accountId();
    return this.#lock.run(async () => {
      const items = await this.#ensureLoaded();
      const record = items.find((item) => item.id === id && item.accountId === account);
      if (!record) return null;
      if (record.candidateAlerts !== candidateAlerts || (!candidateAlerts && record.alertPending)) {
        record.candidateAlerts = candidateAlerts;
        if (!candidateAlerts) delete record.alertPending;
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
    const pendingAlerts = items
      .filter((record) => record.status === "completed" && record.candidateAlerts && record.alertPending && !record.alertedAt)
      .map((record) => this.#deliverAlert(record.id));
    await Promise.all([...started, ...pendingAlerts]);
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

  #abort(id: string, reason: Exclude<DelegateAbortReason, "none">): void {
    const run = this.#runs.get(id);
    if (!run) return;
    if (run.state.reason === "none") run.state.reason = reason;
    run.controller.abort();
  }

  #startRun(delegateId: string, explicitResume = false): Promise<void> {
    if (this.#stopping) return Promise.resolve();
    const existing = this.#runs.get(delegateId);
    if (existing) {
      return existing.state.reason === "none"
        ? existing.promise
        : existing.promise.then(() => this.#startRun(delegateId, explicitResume));
    }
    const controller = new AbortController();
    const state: DelegateRunState = { reason: "none" };
    const entry: RunEntry = { controller, state, promise: Promise.resolve() };
    const promise = this.#run(delegateId, controller, state, explicitResume)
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
  async #run(
    delegateId: string,
    controller: AbortController,
    state: DelegateRunState,
    explicitResume: boolean,
  ): Promise<void> {
    await runBackgroundDelegate(delegateId, controller, state, {
      explicitResume,
      checkpoints: this.#checkpoints,
      runner: this.#runner,
      journal: this.#journal,
      accountId: () => this.#accountId(),
      read: (id) => this.#read(id),
      update: (id, mutate) => this.#update(id, mutate),
      stop: (id, message) => this.#stop(id, message),
      complete: (id) => this.#complete(id),
      isStopping: () => this.#stopping,
      onError: (error) => this.#onError(error),
      workerEntry: this.#workerEntry,
    });
  }
  async #stop(delegateId: string, message: string): Promise<void> {
    await this.#update(delegateId, (record) => {
      if (record.status !== "active" || this.#pausing.has(delegateId)) return;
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
      const previous = { status: record.status, updatedAt: record.updatedAt, lastError: record.lastError, alertPending: record.alertPending };
      const stamp = this.#now().toISOString();
      record.status = "completed";
      record.updatedAt = stamp;
      delete record.lastError;
      if (record.candidateAlerts && !record.alertedAt) record.alertPending = true;
      try { await this.#save(); } catch (error) {
        record.status = previous.status;
        record.updatedAt = previous.updatedAt;
        if (previous.lastError === undefined) delete record.lastError; else record.lastError = previous.lastError;
        if (previous.alertPending === undefined) delete record.alertPending; else record.alertPending = previous.alertPending;
        throw error;
      }
      return { alert: record.alertPending === true };
    });
    if (outcome?.alert) await this.#deliverAlert(delegateId);
  }
  async #deliverAlert(id: string): Promise<void> {
    if (this.#stopping || this.#alertsInFlight.has(id)) return;
    this.#alertsInFlight.add(id);
    try {
      const account = await this.#accountId();
      const pending = await this.#lock.run(async () => {
        const items = await this.#ensureLoaded();
        const record = items.find((item) => item.id === id);
        if (!record || record.accountId !== account || record.status !== "completed" ||
          !record.candidateAlerts || !record.alertPending || record.alertedAt) return null;
        return cloneDelegate(record);
      });
      if (!pending || (await this.#accountId()) !== pending.accountId) return;
      let notifyFailed = false;
      let notifyError: unknown;
      await this.#lock.run(async () => {
        const items = await this.#ensureLoaded();
        const record = items.find((item) => item.id === id);
        if (!record || record.accountId !== pending.accountId || record.status !== "completed" ||
          !record.candidateAlerts || !record.alertPending || record.alertedAt) return;
        if ((await this.#accountId()) !== record.accountId) return;
        const title = record.candidateTitle ?? record.draftId;
        try {
          await this.#notify({
            id: `background-delegate:${record.id}`,
            delegate: cloneDelegate(record),
            title: "后台候选已准备",
            body: `${title} 的本地候选已就绪，等待你查看。`,
          });
        } catch (error) { notifyFailed = true; notifyError = error; return; }
        const stamp = this.#now().toISOString();
        const previousAlertedAt = record.alertedAt;
        const previousPending = record.alertPending;
        const previousUpdatedAt = record.updatedAt;
        record.alertedAt = stamp;
        delete record.alertPending;
        record.updatedAt = stamp;
        try {
          await this.#save();
        } catch (error) {
          if (previousAlertedAt === undefined) delete record.alertedAt;
          else record.alertedAt = previousAlertedAt;
          if (previousPending === undefined) delete record.alertPending;
          else record.alertPending = previousPending;
          record.updatedAt = previousUpdatedAt;
          throw error;
        }
      });
      if (notifyFailed) this.#onError(notifyError);
    } catch (error) { this.#onError(error); } finally {
      this.#alertsInFlight.delete(id);
    }
  }
}
