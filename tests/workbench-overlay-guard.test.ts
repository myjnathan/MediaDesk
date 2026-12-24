import assert from "node:assert/strict";
import test from "node:test";
import { hideWorkbenchBeforeOverlay, registerWorkbenchPreHide } from "../apps/desktop/src/renderer-react/domain/workbench-overlay-guard.ts";

test("工作台预隐藏回调可身份安全注册/释放，宿主覆盖动作只调用当前实例", () => {
  const calls: string[] = [];
  hideWorkbenchBeforeOverlay();
  assert.equal(calls.length, 0, "no workbench registered is a safe no-op");
  const releaseFirst = registerWorkbenchPreHide(() => { calls.push("first"); });
  hideWorkbenchBeforeOverlay();
  const releaseSecond = registerWorkbenchPreHide(() => { calls.push("second"); });
  releaseFirst();
  hideWorkbenchBeforeOverlay();
  assert.deepEqual(calls, ["first", "second"], "stale release cannot clear replacement");
  releaseSecond();
  hideWorkbenchBeforeOverlay();
  assert.deepEqual(calls, ["first", "second"]);
  const releaseThrow = registerWorkbenchPreHide(() => { throw Error("disposed renderer"); });
  assert.doesNotThrow(() => hideWorkbenchBeforeOverlay());
  releaseThrow();
  hideWorkbenchBeforeOverlay();
});
