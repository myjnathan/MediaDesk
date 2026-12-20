import assert from "node:assert/strict";
import test from "node:test";
import {
  createCheckTrace,
  isSafeCheckTarget,
  shouldContinueStep,
  type CheckStepState,
  type CheckTarget,
} from "../apps/desktop/src/renderer-react/story/page-check-guard.ts";

const safeTarget: CheckTarget = {
  disabled: false,
  visible: true,
  label: "查看第1页",
  hasImage: true,
};

function activeState(overrides: Partial<CheckStepState> = {}): CheckStepState {
  return {
    ended: false,
    hidden: false,
    focused: true,
    initialToken: 7,
    currentToken: 7,
    ...overrides,
  };
}

function runGuardedStep(
  index: number,
  target: CheckTarget,
  state: CheckStepState,
  trace: ReturnType<typeof createCheckTrace>,
  clicks: number[],
) {
  const active = shouldContinueStep(state);
  if (!active.ok) {
    trace.record({ index, status: "stopped", reason: active.reason });
    return "stopped";
  }
  if (!isSafeCheckTarget(target)) {
    trace.record({ index, status: "stopped", reason: "目标按钮不安全，已停止检查。" });
    return "stopped";
  }
  clicks.push(index);
  trace.record({ index, status: "ok" });
  return "clicked";
}

test("A03-01: normal step target passes and records a read-only trace", () => {
  assert.equal(isSafeCheckTarget(safeTarget), true);
  assert.deepEqual(shouldContinueStep(activeState()), { ok: true });

  const trace = createCheckTrace();
  const clicks: number[] = [];
  assert.equal(runGuardedStep(0, safeTarget, activeState(), trace, clicks), "clicked");
  assert.deepEqual(clicks, [0]);
  assert.deepEqual(trace.snapshot(), [{ index: 0, status: "ok" }]);

  const entry = { index: 1, status: "stopped" as const, reason: "窗口失焦，已停止检查。" };
  trace.record(entry);
  entry.reason = "changed after record";
  assert.deepEqual(trace.snapshot(), [
    { index: 0, status: "ok" },
    { index: 1, status: "stopped", reason: "窗口失焦，已停止检查。" },
  ]);
  const snapshot = trace.snapshot();
  assert.equal(Object.isFrozen(snapshot), true);
  assert.equal(Object.isFrozen(snapshot[0]), true);
  assert.throws(() => {
    (snapshot as unknown as Array<unknown>).push({ index: 2, status: "ok" });
  }, TypeError);
  assert.equal(JSON.stringify(snapshot).includes("token"), false);
});

test("A03-02: blur or hidden window stops immediately with a clear Chinese reason", () => {
  const blurred = shouldContinueStep(activeState({ focused: false }));
  assert.equal(blurred.ok, false);
  assert.match(blurred.ok ? "" : blurred.reason, /失焦/);
  assert.match(blurred.ok ? "" : blurred.reason, /已停止检查/);

  const hidden = shouldContinueStep(activeState({ hidden: true, focused: false }));
  assert.equal(hidden.ok, false);
  assert.match(hidden.ok ? "" : hidden.reason, /隐藏/);
  assert.match(hidden.ok ? "" : hidden.reason, /已停止检查/);

  const ended = shouldContinueStep(activeState({ ended: true }));
  assert.equal(ended.ok, false);
  assert.match(ended.ok ? "" : ended.reason, /[一-鿿]/);

  const trace = createCheckTrace();
  const clicks: number[] = [];
  assert.equal(runGuardedStep(0, safeTarget, activeState({ focused: false }), trace, clicks), "stopped");
  assert.deepEqual(clicks, []);
  assert.equal(trace.snapshot()[0]?.status, "stopped");
  assert.match(trace.snapshot()[0]?.reason ?? "", /失焦/);
});

test("A03-03: rapid hide, resume, and re-blur sequence fails closed without stale token", () => {
  const initialToken = 11;
  const trace = createCheckTrace();
  const clicks: number[] = [];

  const beforeHide = activeState({ initialToken, currentToken: initialToken });
  assert.equal(runGuardedStep(0, safeTarget, beforeHide, trace, clicks), "clicked");

  const hidden = activeState({ hidden: true, focused: false, initialToken, currentToken: null });
  const hiddenDecision = shouldContinueStep(hidden);
  assert.equal(hiddenDecision.ok, false);
  assert.equal(runGuardedStep(1, safeTarget, hidden, trace, clicks), "stopped");

  const resumedWithNewToken = activeState({
    hidden: false,
    focused: true,
    initialToken,
    currentToken: initialToken + 1,
  });
  const resumedDecision = shouldContinueStep(resumedWithNewToken);
  assert.equal(resumedDecision.ok, false);
  assert.match(resumedDecision.ok ? "" : resumedDecision.reason, /凭据/);
  assert.equal(runGuardedStep(1, safeTarget, resumedWithNewToken, trace, clicks), "stopped");

  const rapidReBlur = activeState({
    hidden: true,
    focused: false,
    initialToken,
    currentToken: initialToken + 2,
  });
  assert.equal(shouldContinueStep(rapidReBlur).ok, false);
  assert.equal(runGuardedStep(2, safeTarget, rapidReBlur, trace, clicks), "stopped");

  const revokedInitial = activeState({ initialToken: null, currentToken: 12 });
  assert.equal(shouldContinueStep(revokedInitial).ok, false);

  const revokedCurrent = activeState({ initialToken, currentToken: null });
  assert.equal(shouldContinueStep(revokedCurrent).ok, false);

  assert.deepEqual(clicks, [0]);
  assert.deepEqual(
    trace.snapshot().map(entry => entry.status),
    ["ok", "stopped", "stopped", "stopped"],
  );
});

test("A03-04: disabled, hidden, missing-image, and publish-like targets are rejected with zero clicks", () => {
  const rejected: CheckTarget[] = [
    { ...safeTarget, disabled: true },
    { ...safeTarget, visible: false },
    { ...safeTarget, hasImage: false },
    { ...safeTarget, label: "立即发布" },
    { ...safeTarget, label: "Publish" },
    { ...safeTarget, label: "删除作品" },
    { ...safeTarget, label: "提交草稿" },
    { ...safeTarget, label: "PAY NOW" },
    { ...safeTarget, label: "Delete draft" },
  ];

  for (const target of rejected) {
    assert.equal(isSafeCheckTarget(target), false, JSON.stringify(target));
    const trace = createCheckTrace();
    const clicks: number[] = [];
    assert.equal(runGuardedStep(0, target, activeState(), trace, clicks), "stopped");
    assert.deepEqual(clicks, []);
    assert.deepEqual(trace.snapshot(), [
      { index: 0, status: "stopped", reason: "目标按钮不安全，已停止检查。" },
    ]);
  }

  const trace = createCheckTrace();
  const clicks: number[] = [];
  assert.equal(runGuardedStep(0, safeTarget, activeState(), trace, clicks), "clicked");
  assert.deepEqual(clicks, [0]);
});
