export type CheckTarget = {
  disabled: boolean;
  visible: boolean;
  label: string;
  hasImage: boolean;
};

export type CheckStepState = {
  ended: boolean;
  hidden: boolean;
  focused: boolean;
  initialToken: number | null;
  currentToken: number | null;
};

export type CheckStepDecision = { ok: true } | { ok: false; reason: string };

export type CheckTraceEntry = {
  index: number;
  status: "ok" | "stopped";
  reason?: string;
};

const UNSAFE_LABEL = /发布|发表|公开|投稿|删除|清空|支付|购买|提交|publish|delete|submit|pay/i;

export function isSafeCheckTarget(target: CheckTarget): boolean {
  if (target.disabled || !target.visible || !target.hasImage) return false;
  return !UNSAFE_LABEL.test(target.label);
}

export function shouldContinueStep(state: CheckStepState): CheckStepDecision {
  if (state.ended) return { ok: false, reason: "检查已结束，不再继续下一步。" };
  if (state.hidden) return { ok: false, reason: "窗口已隐藏，已停止检查。" };
  if (!state.focused) return { ok: false, reason: "窗口失焦，已停止检查。" };
  if (state.initialToken === null) return { ok: false, reason: "未获得焦点凭据，已停止检查。" };
  if (state.currentToken === null) return { ok: false, reason: "焦点凭据已撤销，已停止检查。" };
  if (state.currentToken !== state.initialToken) return { ok: false, reason: "焦点凭据已变更，已停止检查。" };
  return { ok: true };
}

export function createCheckTrace() {
  const entries: CheckTraceEntry[] = [];
  return {
    record(entryOrIndex: CheckTraceEntry | number, status?: "ok" | "stopped", reason?: string): void {
      const entry = typeof entryOrIndex === "number"
        ? { index: entryOrIndex, status: status ?? "stopped", ...(reason === undefined ? {} : { reason }) }
        : { index: entryOrIndex.index, status: entryOrIndex.status, ...(entryOrIndex.reason === undefined ? {} : { reason: entryOrIndex.reason }) };
      entries.push(entry);
    },
    snapshot(): readonly Readonly<CheckTraceEntry>[] {
      return Object.freeze(entries.map(entry => Object.freeze({ ...entry })));
    },
  };
}
