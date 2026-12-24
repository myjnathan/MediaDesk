import assert from "node:assert/strict";
import test from "node:test";
import { delegateStatusText, harnessObservationText, isNativePausePending } from "../apps/desktop/src/renderer-react/domain/tasks.ts";
import { createDelegatePoller } from "../apps/desktop/src/renderer-react/domain/delegate-poll.ts";

const ACCOUNT = "acct_observe";

test("task polling ignores old-account and superseded out-of-order responses", async () => {
  const pending: Array<(value: unknown) => void> = [];
  const request = () => new Promise((resolve) => { pending.push(resolve); });
  let shown: unknown;
  const accountA = createDelegatePoller(request, (rows) => { shown = rows; });
  accountA.poll();
  accountA.stop();
  const accountB = createDelegatePoller(request, (rows) => { shown = rows; });
  accountB.poll();
  pending[1]?.(["B"]);
  await Promise.resolve();
  pending[0]?.(["A"]);
  await Promise.resolve();
  assert.deepEqual(shown, ["B"]);
  accountB.poll();
  accountB.poll();
  pending[3]?.(["B-new"]);
  await Promise.resolve();
  pending[2]?.(["B-stale"]);
  await Promise.resolve();
  assert.deepEqual(shown, ["B-new"]);
});

test("native pause with a running paid step is shown as waiting, not as fully idle", () => {
  const harness = {
    status: "paused",
    steps: [
      { id: "research", title: "候选取材", status: "completed", attempts: 1, unknown: false },
      { id: "draft", title: "候选摘要", status: "running", attempts: 1, unknown: false },
    ],
  };
  assert.equal(isNativePausePending(harness), true);
  assert.equal(harnessObservationText(harness),
    "Harness 已暂停（等待当前步骤完成） · 候选取材 完成 → 候选摘要 执行中");
  assert.equal(delegateStatusText({ status: "paused", harness }), "暂停请求已接收 · 等待当前步骤完成");
  assert.equal(isNativePausePending({ ...harness, status: "completed" }), false);
  assert.equal(delegateStatusText({ status: "paused", harness: { ...harness, status: "completed" } }), "已暂停");
  assert.equal(isNativePausePending({ ...harness, unavailable: "HARNESS_CORRUPT_LOG" }), false);
});
