import { randomUUID } from "node:crypto";
import type { StorageDriver } from "../storage/storage-driver.ts";
import { HarnessError, HarnessWorkerError, type HarnessSessionInput, type HarnessSnapshot, type HarnessStepError } from "./types.ts";
import { HarnessSession } from "./session.ts";
import { resolveSandboxPolicy } from "./sandbox-policy.ts";
import { runHarnessWorker, type HarnessCapabilityHandlers, type RunHarnessWorkerOptions } from "./worker.ts";

export type HarnessWorkerRunner = (options: RunHarnessWorkerOptions) => Promise<unknown>;
const activeRunsByStorage = new WeakMap<StorageDriver, Map<string, Promise<HarnessSnapshot>>>();

export interface HarnessRuntimeOptions {
  storage: StorageDriver;
  workerEntry?: string;
  runner?: HarnessWorkerRunner;
  now?: () => Date;
  capabilities?: HarnessCapabilityHandlers;
}

export class HarnessRuntime {
  readonly #storage: StorageDriver;
  readonly #workerEntry: string | undefined;
  readonly #runner: HarnessWorkerRunner;
  readonly #now: () => Date;
  readonly #capabilities: HarnessCapabilityHandlers | undefined;
  readonly #locks = new Map<string, Promise<unknown>>();

  constructor(options: HarnessRuntimeOptions) {
    if (!options.runner && !options.workerEntry) {
      throw new HarnessError("HARNESS_WORKER_REQUIRED", "workerEntry is required when no runner is supplied");
    }
    this.#storage = options.storage;
    this.#workerEntry = options.workerEntry;
    this.#runner = options.runner ?? runHarnessWorker;
    this.#now = options.now ?? (() => new Date());
    this.#capabilities = options.capabilities;
  }

  async #locked<T>(id: string, action: () => Promise<T>): Promise<T> {
    const previous = this.#locks.get(id) ?? Promise.resolve();
    const next = previous.catch(() => undefined).then(action);
    this.#locks.set(id, next);
    try {
      return await next;
    } finally {
      if (this.#locks.get(id) === next) this.#locks.delete(id);
    }
  }

  async createSession(input: HarnessSessionInput): Promise<HarnessSnapshot> {
    const sandbox = await resolveSandboxPolicy(input.sandbox);
    const session = await HarnessSession.create(this.#storage, { ...input, sandbox }, this.#now());
    return session.snapshot();
  }

  async recover(id: string): Promise<HarnessSnapshot> {
    const active = this.#activeMap().get(id);
    if (active) return active;
    return this.#locked(id, async () => {
      const session = await HarnessSession.load(this.#storage, id);
      let snapshot = session.snapshot();
      for (const step of snapshot.steps.filter((item) => item.status === "running")) {
        await session.append({
          type: "step.unknown",
          stepId: step.id,
          operationId: step.operationId,
          data: {
            error: {
              code: "HARNESS_INTERRUPTED",
              message: "上次执行在结果写入前中断，未自动重放。",
              unknown: true,
            },
          },
        }, this.#now());
      }
      snapshot = session.snapshot();
      return snapshot;
    });
  }

  run(id: string, options: { signal?: AbortSignal } = {}): Promise<HarnessSnapshot> {
    const activeMap = this.#activeMap();
    const active = activeMap.get(id);
    if (active) return active;
    const promise = this.#runLoop(id, options).finally(() => {
      if (activeMap.get(id) === promise) activeMap.delete(id);
    });
    activeMap.set(id, promise);
    return promise;
  }

  #activeMap(): Map<string, Promise<HarnessSnapshot>> {
    let map = activeRunsByStorage.get(this.#storage);
    if (!map) {
      map = new Map();
      activeRunsByStorage.set(this.#storage, map);
    }
    return map;
  }

  async #runLoop(id: string, options: { signal?: AbortSignal } = {}): Promise<HarnessSnapshot> {
    for (;;) {
      const next = await this.#locked(id, async () => {
        const session = await HarnessSession.load(this.#storage, id);
        let snapshot = session.snapshot();
        if (snapshot.steps.some((step) => step.status === "running")) {
          for (const step of snapshot.steps.filter((item) => item.status === "running")) {
            await session.append({
              type: "step.unknown",
              stepId: step.id,
              operationId: step.operationId,
              data: {
                error: {
                  code: "HARNESS_INTERRUPTED",
                  message: "上次执行在结果写入前中断，未自动重放。",
                  unknown: true,
                },
              },
            }, this.#now());
          }
          return { step: null, snapshot: session.snapshot() };
        }
        if (snapshot.status !== "running" || options.signal?.aborted) return { step: null, snapshot };
        const step = snapshot.steps.find((item) => item.status === "queued");
        if (!step) return { step: null, snapshot };
        const operationId = randomUUID();
        await session.append({ type: "step.started", stepId: step.id, operationId }, this.#now());
        snapshot = session.snapshot();
        return { step: { ...step, operationId }, snapshot };
      });
      if (!next.step) return next.snapshot;

      let outcome: { ok: true; result: unknown } | { ok: false; error: HarnessStepError };
      try {
        const result = await this.#runner({
          policy: next.snapshot.sandbox,
          workerEntry: this.#workerEntry ?? "",
          action: next.step.action,
          input: next.step.input,
          timeoutMs: next.step.timeoutMs,
          signal: options.signal,
          capabilities: this.#capabilities,
        });
        outcome = { ok: true, result };
      } catch (error) {
        const failure = error instanceof HarnessWorkerError
          ? error
          : new HarnessWorkerError("WORKER_UNKNOWN", error instanceof Error ? error.message : String(error), true);
        outcome = {
          ok: false,
          error: { code: failure.code, message: failure.message, unknown: failure.unknownOutcome },
        };
      }
      const finished = await this.#locked(id, async () => {
        const session = await HarnessSession.load(this.#storage, id);
        if (outcome.ok) {
          await session.append({
            type: "step.completed",
            stepId: next.step!.id,
            operationId: next.step!.operationId,
            data: { result: outcome.result },
          }, this.#now());
        } else {
          await session.append({
            type: outcome.error.unknown ? "step.unknown" : "step.failed",
            stepId: next.step!.id,
            operationId: next.step!.operationId,
            data: { error: outcome.error },
          }, this.#now());
        }
        return session.snapshot();
      });
      if (finished.status !== "running") return finished;
    }
  }

  async pause(id: string): Promise<HarnessSnapshot> {
    return this.#locked(id, async () => {
      const session = await HarnessSession.load(this.#storage, id);
      if (session.snapshot().status === "paused") return session.snapshot();
      return session.append({ type: "session.paused" }, this.#now());
    });
  }

  async resume(id: string): Promise<HarnessSnapshot> {
    return this.#locked(id, async () => {
      const session = await HarnessSession.load(this.#storage, id);
      if (session.snapshot().status !== "paused") return session.snapshot();
      return session.append({ type: "session.resumed" }, this.#now());
    });
  }

  async cancel(id: string): Promise<HarnessSnapshot> {
    return this.#locked(id, async () => {
      const session = await HarnessSession.load(this.#storage, id);
      if (session.snapshot().status === "cancelled") return session.snapshot();
      return session.append({ type: "session.cancelled" }, this.#now());
    });
  }

  async requeueStep(id: string, stepId: string, options: { confirm: boolean }): Promise<HarnessSnapshot> {
    if (options?.confirm !== true) {
      throw new HarnessError("HARNESS_CONFIRM_REQUIRED", "重新排队未知步骤需要明确确认");
    }
    return this.#locked(id, async () => {
      const session = await HarnessSession.load(this.#storage, id);
      if (session.snapshot().status !== "blocked") {
        throw new HarnessError("HARNESS_INVALID_EVENT", "only blocked session can requeue");
      }
      const step = session.snapshot().steps.find((item) => item.id === stepId);
      if (!step || (step.status !== "unknown" && step.status !== "failed")) {
        throw new HarnessError("HARNESS_INVALID_EVENT", "only failed or unknown step can requeue");
      }
      return session.append({ type: "step.requeued", stepId }, this.#now());
    });
  }
}
