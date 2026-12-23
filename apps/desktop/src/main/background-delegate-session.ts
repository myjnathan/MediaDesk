import { createHash } from "node:crypto";
import type { StorageDriver } from "../../../../packages/core/src/storage/storage-driver.ts";
import {
  HarnessError,
  HarnessRuntime,
  HarnessSession,
  type HarnessSnapshot,
  type HarnessWorkerRunner,
} from "../../../../packages/core/src/harness/index.ts";
import {
  DELEGATE_STEPS,
  type BackgroundDelegate,
  type DelegateHarnessObservation,
  type DelegateStep,
} from "./background-delegate-types.ts";

const STEP_TITLES: Record<DelegateStep, string> = {
  research: "候选取材",
  draft: "候选摘要",
};

export function delegateHarnessSessionId(delegate: Pick<BackgroundDelegate, "id" | "accountId">): string {
  const digest = createHash("sha256")
    .update(`${delegate.accountId ?? "default"}\0${delegate.id}`)
    .digest("hex")
    .slice(0, 48);
  return `delegate-${digest}`;
}

export class DelegateHarnessJournal {
  readonly #storage: StorageDriver;
  readonly #now: () => Date;

  constructor(storage: StorageDriver, now: () => Date = () => new Date()) {
    this.#storage = storage;
    this.#now = now;
  }

  createRuntime(runner: HarnessWorkerRunner): HarnessRuntime {
    return new HarnessRuntime({ storage: this.#storage, runner, now: this.#now });
  }

  async pauseExisting(delegate: Pick<BackgroundDelegate, "id" | "accountId">): Promise<boolean> {
    const runtime = this.createRuntime(async () => undefined);
    try {
      return (await runtime.pause(delegateHarnessSessionId(delegate))).status === "paused";
    } catch (error) {
      if (error instanceof HarnessError && (error.code === "HARNESS_SESSION_NOT_FOUND" || error.code === "HARNESS_INVALID_EVENT")) return false;
      throw error;
    }
  }

  async cancelExisting(delegate: Pick<BackgroundDelegate, "id" | "accountId">): Promise<boolean> {
    const runtime = this.createRuntime(async () => undefined);
    try {
      return (await runtime.cancel(delegateHarnessSessionId(delegate))).status === "cancelled";
    } catch (error) {
      if (error instanceof HarnessError && (error.code === "HARNESS_SESSION_NOT_FOUND" || error.code === "HARNESS_INVALID_EVENT")) return false;
      throw error;
    }
  }

  async openForRuntime(runtime: HarnessRuntime, delegate: BackgroundDelegate): Promise<HarnessSnapshot> {
    const id = delegateHarnessSessionId(delegate);
    try {
      return await runtime.recover(id);
    } catch (error) {
      if (!(error instanceof HarnessError) || error.code !== "HARNESS_SESSION_NOT_FOUND") throw error;
    }
    try {
      return await runtime.createSession({
        id,
        goal: `后台委托：${delegate.draftId}`,
        accountId: delegate.accountId,
        steps: DELEGATE_STEPS.map((step) => ({
          id: step,
          title: STEP_TITLES[step],
          action: step,
        })),
        sandbox: { mode: "read-only", workspaceRoot: process.cwd() },
      });
    } catch (error) {
      if (error instanceof HarnessError && error.code === "HARNESS_SESSION_EXISTS") return runtime.recover(id);
      throw error;
    }
  }

  async observe(delegate: BackgroundDelegate): Promise<DelegateHarnessObservation | null> {
    try {
      const session = await HarnessSession.load(this.#storage, delegateHarnessSessionId(delegate));
      const snapshot = session.snapshot();
      return {
        status: snapshot.status,
        steps: snapshot.steps.map((step) => ({
          id: step.id, title: step.title, status: step.status,
          attempts: step.attempts, unknown: step.error?.unknown === true,
        })),
      };
    } catch (error) {
      if (error instanceof HarnessError && error.code === "HARNESS_SESSION_NOT_FOUND") return null;
      return {
        status: null, steps: [],
        unavailable: error instanceof HarnessError ? error.code : "HARNESS_LOG_UNREADABLE",
      };
    }
  }
}
