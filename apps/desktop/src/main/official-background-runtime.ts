import {
  DELEGATE_STEPS, applyResult, delegateCheckpointKey, stepPayload,
  type BackgroundDelegate, type DelegateHarnessObservation, type DelegateStepResult,
} from "./background-delegate-types.ts";
import type { StoryCheckpointStore } from "./story-checkpoint.ts";
import type { DelegateRunner } from "./background-delegate-types.ts";

export type DelegateAbortReason = "none" | "pause" | "revoke" | "quit";
export interface DelegateRunState { reason: DelegateAbortReason }
export interface DelegateRunHost {
  explicitResume: boolean;
  checkpoints: StoryCheckpointStore;
  runner: DelegateRunner;
  accountId(): Promise<string | null>;
  read(id: string): Promise<BackgroundDelegate | undefined>;
  update(id: string, mutate: (record: BackgroundDelegate) => void): Promise<void>;
  stop(id: string, message: string): Promise<void>;
  complete(id: string): Promise<void>;
  isStopping(): boolean;
  onError(error: unknown): void;
}

const STEP_TITLES = { research: "候选取材", draft: "候选摘要" } as const;

/** Read-only observation from durable business state; it creates or mutates no legacy runtime session. */
export function observeOfficialDelegate(delegate: BackgroundDelegate, checkpoints: StoryCheckpointStore): DelegateHarnessObservation {
  const steps = DELEGATE_STEPS.map(step => {
    const entry = checkpoints.peekWithoutExpiry(delegateCheckpointKey(delegate, step));
    const status = entry?.status === "done" ? "completed"
      : entry?.status === "pending" ? "running"
      : entry?.status === "unknown" ? "unknown"
      : delegate.status === "completed" ? "completed" : "queued";
    return {
      id: step, title: STEP_TITLES[step], status,
      attempts: entry || delegate.status === "completed" ? 1 : 0,
      unknown: entry?.status === "unknown",
    };
  });
  const unknown = steps.some(step => step.unknown);
  const status = delegate.status === "completed" ? "completed"
    : delegate.status === "paused" ? "paused"
    : delegate.status === "revoked" ? "cancelled"
    : delegate.status === "stopped" ? (unknown ? "blocked" : "cancelled")
    : "running";
  return { status, steps };
}

/** Official direct runner coordination. Durable business checkpoints and delegate state only; no legacy session state machine. */
export async function runOfficialBackgroundDelegate(
  delegateId: string,
  controller: AbortController,
  state: DelegateRunState,
  host: DelegateRunHost,
): Promise<void> {
  const stopped = () => controller.signal.aborted || state.reason !== "none" || host.isStopping();
  const settle = (key: string, operation: Parameters<DelegateRunHost["checkpoints"]["markUnknown"]>[1], unknown: boolean) => {
    if (unknown) host.checkpoints.markUnknown(key, operation);
    else host.checkpoints.cancelOperation(key, operation?.opId);
  };
  try {
    for (const step of DELEGATE_STEPS) {
      if (stopped()) return;
      const delegate = await host.read(delegateId);
      if (!delegate || delegate.status !== "active") return;
      if ((await host.accountId()) !== delegate.accountId) {
        await host.stop(delegateId, "创作身份已切换，后台委托已停止以隔离数据。");
        return;
      }
      const key = delegateCheckpointKey(delegate, step);
      let cached = host.checkpoints.peekWithoutExpiry(key);
      if (cached?.status === "unknown" || cached?.status === "pending") {
        if (cached.status === "pending") host.checkpoints.markUnknown(key, cached);
        if (!host.explicitResume) {
          await host.stop(delegateId, "上一步结果未知，已停止以避免重复扣费。请先核对模型用量。");
          return;
        }
        if (!host.checkpoints.cancelOperation(key, cached.opId)) {
          await host.stop(delegateId, "上一步检查点无法确认，已停止以避免重复扣费。");
          return;
        }
        cached = undefined;
      }
      if (cached?.status === "done") {
        if (step === "draft" && typeof cached.context === "string" && typeof cached.notice === "string") {
          await host.update(delegateId, record => applyResult(record, { candidateTitle: cached.context, candidateSummary: cached.notice }));
        }
        continue;
      }
      const operation = host.checkpoints.beginOperation(key);
      let result: DelegateStepResult | void;
      try {
        await host.update(delegateId, record => { record.lastStep = step; delete record.lastError; });
        if (stopped()) {
          settle(key, operation, state.reason === "quit" || host.isStopping());
          return;
        }
        const prior = step === "draft"
          ? host.checkpoints.peekWithoutExpiry(delegateCheckpointKey(delegate, "research"))
          : undefined;
        result = await host.runner({ delegate, step, signal: controller.signal, prior });
        if (stopped()) {
          settle(key, operation, state.reason === "quit" || host.isStopping());
          return;
        }
        if ((await host.accountId()) !== delegate.accountId) {
          settle(key, operation, false);
          await host.stop(delegateId, "创作身份已切换，后台委托已停止以隔离数据。");
          return;
        }
      } catch (error) {
        if (stopped()) {
          settle(key, operation, state.reason === "quit" || host.isStopping());
          return;
        }
        const reason = error instanceof Error && error.message.trim() ? error.message.trim().slice(0, 400) : "后台委托未完成。";
        settle(key, operation, true);
        await host.stop(delegateId, `${reason}；结果未知，已停止以避免重复扣费。`);
        return;
      }
      if (!host.checkpoints.resolveOperation(key, operation, stepPayload(step, result))) {
        await host.stop(delegateId, "后台结果在生成期间已被取消或修改，本次结果已丢弃。");
        return;
      }
      if (step === "draft") await host.update(delegateId, record => applyResult(record, result));
    }
    if (!stopped()) await host.complete(delegateId);
  } catch (error) {
    const reason = error instanceof Error && error.message.trim() ? error.message.trim().slice(0, 400) : "后台委托未完成。";
    const reasonKind: DelegateAbortReason = state.reason;
    if (reasonKind === "none" && !controller.signal.aborted) await host.stop(delegateId, reason);
    else host.onError(error);
  }
}
