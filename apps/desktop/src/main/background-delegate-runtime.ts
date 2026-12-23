import { HarnessWorkerError, type HarnessSnapshot } from "../../../../packages/core/src/harness/index.ts";
import type { CheckpointOperation, StoryCheckpointStore } from "./story-checkpoint.ts";
import {
  DELEGATE_STEPS, applyResult, delegateCheckpointKey, stepPayload,
  type BackgroundDelegate, type DelegateRunner, type DelegateStep, type DelegateStepResult,
} from "./background-delegate-types.ts";
import type { DelegateHarnessJournal } from "./background-delegate-session.ts";
import { executeDelegateStep } from "./background-delegate-worker.ts";

export type DelegateAbortReason = "none" | "pause" | "revoke" | "quit";
export interface DelegateRunState {
  reason: DelegateAbortReason;
}

function reasonOf(state: DelegateRunState): DelegateAbortReason {
  return state.reason;
}

export interface DelegateRunHost {
  explicitResume: boolean;
  checkpoints: StoryCheckpointStore;
  runner: DelegateRunner;
  journal: DelegateHarnessJournal;
  accountId(): Promise<string | null>;
  read(id: string): Promise<BackgroundDelegate | undefined>;
  update(id: string, mutate: (record: BackgroundDelegate) => void): Promise<void>;
  stop(id: string, message: string): Promise<void>;
  complete(id: string): Promise<void>;
  isStopping(): boolean;
  onError(error: unknown): void;
  workerEntry?: string | null;
}

function savedDraftProjection(result: unknown): DelegateStepResult | undefined {
  if (!result || typeof result !== "object") return undefined;
  const row = result as DelegateStepResult;
  return typeof row.candidateTitle === "string" || typeof row.candidateSummary === "string" ? row : undefined;
}

function checkpointDraftProjection(cached: { context?: string; notice?: string } | undefined): DelegateStepResult | undefined {
  if (!cached || (typeof cached.context !== "string" && typeof cached.notice !== "string")) return undefined;
  return {
    ...(typeof cached.context === "string" ? { candidateTitle: cached.context } : {}),
    ...(typeof cached.notice === "string" ? { candidateSummary: cached.notice } : {}),
  };
}

function errorReason(error: unknown): string {
  return error instanceof Error && error.message.trim() ? error.message.trim().slice(0, 400) : "后台委托未完成。";
}

export async function runBackgroundDelegate(
  delegateId: string,
  controller: AbortController,
  state: DelegateRunState,
  host: DelegateRunHost,
): Promise<void> {
  const signal = controller.signal;
  let currentKey = "";
  let currentOp: CheckpointOperation | undefined;
  let opened: HarnessSnapshot | undefined;

  async function settleCheckpoint(unknown: boolean): Promise<void> {
    if (!currentOp) return;
    if (unknown) host.checkpoints.markUnknown(currentKey, currentOp);
    else host.checkpoints.cancelOperation(currentKey, currentOp.opId);
    currentOp = undefined;
  }

  const runtime = host.journal.createRuntime(async ({ action, signal: stepSignal }) => {
    const step = action as DelegateStep;
    if (step !== "research" && step !== "draft") {
      throw new HarnessWorkerError("DELEGATE_INVALID_STEP", "未知的后台委托步骤。", false);
    }
    try {
      const delegate = await host.read(delegateId);
      if (!delegate || (delegate.status !== "active" && delegate.status !== "paused")) {
        throw new HarnessWorkerError("DELEGATE_INACTIVE", "后台委托已不在活动状态。", false);
      }
      const account = await host.accountId();
      if (account !== delegate.accountId) {
        throw new HarnessWorkerError("DELEGATE_ACCOUNT_CHANGED", "创作身份已切换，后台委托已停止以隔离数据。", false);
      }
      const key = delegateCheckpointKey(delegate, step);
      const cached = host.checkpoints.peekWithoutExpiry(key);
      if (cached?.status === "unknown" || cached?.status === "pending") {
        throw new HarnessWorkerError("DELEGATE_CHECKPOINT_BLOCKED", "上一步结果未知，已停止以避免重复扣费。", true);
      }
      if (cached?.status === "done") return { reusedFromCheckpoint: true };
      currentKey = key;
      currentOp = host.checkpoints.beginOperation(key);
      await host.update(delegateId, (record) => {
        record.lastStep = step;
        delete record.lastError;
      });
      if (stepSignal?.aborted || reasonOf(state) !== "none") {
        const unknown = reasonOf(state) === "quit" || host.isStopping();
        await settleCheckpoint(unknown);
        throw new HarnessWorkerError("DELEGATE_CANCELLED", "后台委托在结果保存前被暂停、撤销或停止。", unknown);
      }
      let result: DelegateStepResult | void;
      try {
        result = await executeDelegateStep(delegateId, step, signal, host);
      } catch (error) {
        if (signal.aborted || reasonOf(state) !== "none" || host.isStopping()) {
          const unknown = reasonOf(state) === "quit" || host.isStopping();
          await settleCheckpoint(unknown);
          throw new HarnessWorkerError("DELEGATE_CANCELLED", "后台委托在结果保存前被暂停、撤销或停止。", unknown);
        }
        const reason = errorReason(error);
        await settleCheckpoint(true);
        throw new HarnessWorkerError("DELEGATE_UNKNOWN", reason, true);
      }
      if (signal.aborted || reasonOf(state) !== "none" || host.isStopping()) {
        const unknown = reasonOf(state) === "quit" || host.isStopping();
        await settleCheckpoint(unknown);
        throw new HarnessWorkerError("DELEGATE_CANCELLED", "后台委托在结果保存前被暂停、撤销或停止。", unknown);
      }
      if ((await host.accountId()) !== delegate.accountId) {
        await settleCheckpoint(false);
        throw new HarnessWorkerError("DELEGATE_ACCOUNT_CHANGED", "创作身份已切换，后台委托已停止以隔离数据。", false);
      }
      if (!host.checkpoints.resolveOperation(key, currentOp, stepPayload(step, result))) {
        currentOp = undefined;
        throw new HarnessWorkerError("DELEGATE_STALE_RESULT", "后台结果在生成期间已被取消或修改，本次结果已丢弃。", false);
      }
      currentOp = undefined;
      return result ?? null;
    } catch (error) {
      if (error instanceof HarnessWorkerError) throw error;
      if (currentOp) await settleCheckpoint(true);
      throw new HarnessWorkerError("DELEGATE_UNKNOWN", errorReason(error), true);
    }
  });

  try {
    const initial = await host.read(delegateId);
    if (!initial) return;
    let snapshot = await host.journal.openForRuntime(runtime, initial);
    opened = snapshot;
    if (reasonOf(state) === "revoke") {
      if (snapshot.status !== "completed" && snapshot.status !== "cancelled") await runtime.cancel(snapshot.id);
      return;
    }
    const current = await host.read(delegateId);
    if (current?.status === "paused" && snapshot.status === "running") {
      await runtime.pause(snapshot.id);
      return;
    }
    if (host.explicitResume && snapshot.status === "paused") {
      snapshot = await runtime.resume(snapshot.id);
    }
    for (const step of DELEGATE_STEPS) {
      if (signal.aborted || reasonOf(state) !== "none") return;
      const delegate = await host.read(delegateId);
      if (!delegate || delegate.status !== "active") return;
      if ((await host.accountId()) !== delegate.accountId) {
        await host.stop(delegateId, "创作身份已切换，后台委托已停止以隔离数据。");
        return;
      }
      const key = delegateCheckpointKey(delegate, step);
      const cached = host.checkpoints.peekWithoutExpiry(key);
      if (cached?.status === "unknown" || cached?.status === "pending") {
        if (!host.explicitResume) {
          if (cached.status === "pending") {
            host.checkpoints.markUnknown(key, { opId: cached.opId, revision: cached.revision });
          }
          await host.stop(delegateId, "上一步结果未知，已停止以避免重复扣费。请先核对模型用量。");
          return;
        }
        if (!host.checkpoints.cancelOperation(key, cached.opId)) {
          await host.stop(delegateId, "上一步检查点无法确认，已停止以避免重复扣费。");
          return;
        }
      }
      const completedStep = snapshot.steps.find((item) => item.id === step);
      if (completedStep?.status === "completed") {
        if (step === "draft") {
          const projected = savedDraftProjection(completedStep.result) ??
            (cached?.status === "done" ? checkpointDraftProjection(cached) : undefined);
          if (projected) await host.update(delegateId, (record) => applyResult(record, projected));
        }
        continue;
      }
      if (cached?.status === "done") {
        const current = snapshot.steps.find((item) => item.id === step);
        if (snapshot.status === "blocked" && current &&
          (current.status === "unknown" || current.status === "failed")) {
          snapshot = await runtime.requeueStep(snapshot.id, step, { confirm: true });
        }
        break;
      }
      if (snapshot.status === "blocked") {
        if (host.explicitResume) {
          const blocked = snapshot.steps.find((item) => item.status === "unknown" || item.status === "failed");
          if (!blocked) {
            await host.stop(delegateId, "上一项后台步骤结果未知或失败，已停止以避免重复扣费，需明确确认后重试。");
            return;
          }
          snapshot = await runtime.requeueStep(snapshot.id, blocked.id, { confirm: true });
          break;
        }
        await host.stop(delegateId, "上一项后台步骤结果未知或失败，已停止以避免重复扣费，需明确确认后重试。");
        return;
      }
      if (snapshot.status !== "running") {
        await host.stop(delegateId, "后台会话当前不可继续执行。");
        return;
      }
      break;
    }
    if (reasonOf(state) === "revoke") {
      if (snapshot.status !== "completed" && snapshot.status !== "cancelled") await runtime.cancel(snapshot.id);
      return;
    }
    if (signal.aborted || reasonOf(state) !== "none") return;
    let finalSnapshot: HarnessSnapshot = snapshot;
    if (finalSnapshot.status === "running") {
      finalSnapshot = await runtime.run(snapshot.id, { signal });
    }
    if (reasonOf(state) === "revoke") {
      if (finalSnapshot.status !== "completed" && finalSnapshot.status !== "cancelled") {
        finalSnapshot = await runtime.cancel(snapshot.id);
      }
      return;
    }
    if (finalSnapshot.status === "completed") {
      const draft = finalSnapshot.steps.find((item) => item.id === "draft");
      const delegate = await host.read(delegateId);
      const cached = delegate ? host.checkpoints.peekWithoutExpiry(delegateCheckpointKey(delegate, "draft")) : undefined;
      const projected = savedDraftProjection(draft?.result) ??
        (cached?.status === "done" ? checkpointDraftProjection(cached) : undefined);
      if (projected) await host.update(delegateId, (record) => applyResult(record, projected));
      if (signal.aborted || reasonOf(state) !== "none") return;
      await host.complete(delegateId);
      return;
    }
    if (finalSnapshot.status === "blocked" && !signal.aborted && reasonOf(state) === "none" && !host.isStopping()) {
      const failed = finalSnapshot.steps.find((item) => item.status === "unknown" || item.status === "failed");
      const failure = failed?.error;
      const reason = failure?.message?.trim() || "后台委托未完成。";
      const stopped = failure?.unknown ? `${reason}；结果未知，已停止以避免重复扣费。` : reason;
      await host.stop(delegateId, stopped);
    }
  } catch (error) {
    if (reasonOf(state) !== "none" || signal.aborted) {
      await settleCheckpoint(reasonOf(state) === "quit" || host.isStopping());
      return;
    }
    const reason = errorReason(error);
    if (currentOp) {
      await settleCheckpoint(true);
      await host.stop(delegateId, `${reason}；结果未知，已停止以避免重复扣费。`);
    } else {
      await host.stop(delegateId, reason);
    }
  } finally {
    if (reasonOf(state) === "revoke" && opened) {
      try {
        const current = await runtime.recover(opened.id);
        if (current.status !== "completed" && current.status !== "cancelled") await runtime.cancel(opened.id);
      } catch (error) {
        host.onError(error);
      }
    }
  }
}
