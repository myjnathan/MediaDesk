import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  HarnessWorkerError, resolveSandboxPolicy, runHarnessWorker,
} from "../../../../packages/core/src/harness/index.ts";
import { delegateCheckpointKey, type DelegateStep, type DelegateStepResult } from "./background-delegate-types.ts";
import type { DelegateRunHost } from "./background-delegate-runtime.ts";

const WORKER_FILE = "harness-production-worker.mjs";

export function resolveProductionWorkerEntry(): string {
  const resources = (process as NodeJS.Process & { resourcesPath?: string }).resourcesPath;
  if (typeof resources === "string" && resources) {
    const packaged = path.join(resources, WORKER_FILE);
    if (existsSync(packaged)) return packaged;
  }
  return path.join(path.dirname(fileURLToPath(import.meta.url)), WORKER_FILE);
}

export async function executeDelegateStep(
  delegateId: string,
  step: DelegateStep,
  signal: AbortSignal,
  host: DelegateRunHost,
): Promise<DelegateStepResult | void> {
  if (!host.workerEntry || host.runner.directExecution === true) {
    const delegate = await host.read(delegateId);
    if (!delegate) return;
    const prior = step === "draft" ? host.checkpoints.peekWithoutExpiry(delegateCheckpointKey(delegate, "research")) : undefined;
    return host.runner({ delegate, step, signal, prior });
  }
  const policy = await resolveSandboxPolicy({ mode: "read-only", workspaceRoot: process.cwd() });
  let invoked = false;
  let violated = false;
  let violationCode = "DELEGATE_INVALID_STEP";
  let hostCompleted = false;
  let hostResult: DelegateStepResult | void = undefined;
  const result = await runHarnessWorker({
    policy,
    workerEntry: host.workerEntry,
    action: "delegate.execute",
    input: { step },
    signal,
    allowWorkspaceRead: false,
    timeoutMs: 10 * 60_000,
    capabilities: {
      "delegate.execute": async (input, context) => {
        const requested = input && typeof input === "object" ? (input as { step?: unknown }).step : undefined;
        if (violated || invoked || requested !== step) {
          violated = true;
          if (invoked) violationCode = "DELEGATE_DUPLICATE_CALL";
          throw new HarnessWorkerError(
            violationCode,
            invoked ? "生产 worker 重复请求了宿主能力。" : "宿主收到的步骤与当前执行不符。",
            false,
          );
        }
        invoked = true;
        const delegate = await host.read(delegateId);
        if (!delegate || delegate.status !== "active") {
          throw new HarnessWorkerError("DELEGATE_INACTIVE", "后台委托已不在活动状态。", false);
        }
        if ((await host.accountId()) !== delegate.accountId) {
          throw new HarnessWorkerError("DELEGATE_ACCOUNT_CHANGED", "创作身份已切换，后台委托已停止以隔离数据。", false);
        }
        const prior = requested === "draft"
          ? host.checkpoints.peekWithoutExpiry(delegateCheckpointKey(delegate, "research"))
          : undefined;
        hostResult = await host.runner({ delegate, step, signal: context.signal, prior });
        hostCompleted = true;
        return hostResult ?? null;
      },
    },
  });
  if (violated || !invoked || !hostCompleted) {
    throw new HarnessWorkerError(
      violated ? violationCode : "DELEGATE_INVALID_RESULT",
      "生产 worker 的能力调用不符合当前步骤或未完成。",
      invoked,
    );
  }
  if (result !== null && result !== undefined && (typeof result !== "object" || Array.isArray(result))) {
    throw new HarnessWorkerError("DELEGATE_INVALID_RESULT", "生产 worker 返回了无效步骤结果。", false);
  }
  return hostResult;
}
