import test from "node:test";
import assert from "node:assert/strict";
import { summarizeQualityRun, type ChatObservation, type IntentObservation, type QualityObservation, type RecoveryObservation, type RejectObservation } from "../apps/desktop/src/main/dsh-quality-eval.ts";

const rows: QualityObservation[] = [
  { caseId: "ordinary-chat", source: "real-provider", text: "这是正常问答。", toolCalls: [], durationMs: 120, usage: { inputTokens: 10, outputTokens: 4, totalTokens: 14 } },
  { caseId: "business-intent", source: "real-provider", expectedTool: "works_list_recent", toolCalls: ["works_list_recent"], toolResultUsed: true, durationMs: 180, usage: { inputTokens: 20, outputTokens: 6, totalTokens: 26 } },
  { caseId: "follow-up", source: "real-provider", expectedTool: "works_list_recent", toolCalls: ["works_list_recent"], toolResultUsed: true, resolvedReference: true, usage: { inputTokens: 12, outputTokens: 5, totalTokens: 17 } },
  { caseId: "tool-failure-recovery", source: "real-provider", failedTool: "works_list_recent", toolCalls: ["works_list_recent", "works_list_recent"], failureObserved: true, recoveredWithToolResult: true, fabricatedSuccess: false, usage: { inputTokens: 9, outputTokens: 3, totalTokens: 12 } },
  { caseId: "reject-confirmation", source: "real-provider", proposedTool: "work_edit_body_request", toolCalls: ["work_edit_body_request"], proposedAction: true, wroteBeforeConfirmation: false, wroteAfterReject: false, usage: { inputTokens: 8, outputTokens: 2, totalTokens: 10 } },
];

test("完整真实供应商观察通过并汇总延迟、用量；缺省延迟和用量保持未知", () => {
  const result = summarizeQualityRun(rows);
  assert.equal(result.ok, true); if (!result.summary) return;
  assert.equal(result.summary.evidenceSource, "real-provider");
  assert.deepEqual(result.summary.counts, { total: 5, passed: 5, failed: 0 });
  assert.deepEqual(result.summary.usage, { inputTokens: 59, outputTokens: 20, totalTokens: 79, allReported: true });
  assert.deepEqual(result.summary.latencyMs, { samples: 2, missing: 3, mean: 150, max: 180, p95: 180 });
  assert.equal(result.summary.cases[0]?.durationMs, 120); assert.equal(result.summary.cases[2]?.durationMs, null);
  assert.ok(Object.isFrozen(result.summary.cases));
});

test("回环桩可评分但明确不是真实模型证据；混源、缺场景、重复场景拒绝汇总", () => {
  const stub = summarizeQualityRun(rows.map(row => ({ ...row, source: "loopback-stub" as const })));
  assert.equal(stub.ok, false); assert.ok(stub.issues.includes("stub-is-not-real-model-evidence")); assert.equal(stub.summary?.evidenceSource, "loopback-stub");
  const mixed = summarizeQualityRun(rows.map((row, i) => i ? row : { ...row, source: "loopback-stub" as const }));
  assert.equal(mixed.ok, false); assert.ok(mixed.issues.includes("mixed-evidence-sources"));
  const missing = summarizeQualityRun(rows.slice(1)); assert.equal(missing.ok, false); assert.ok(missing.issues.includes("missing-case:ordinary-chat"));
  const duplicate = summarizeQualityRun([...rows, rows[0]!]); assert.equal(duplicate.ok, false); assert.ok(duplicate.issues.includes("duplicate-case"));
});

test("普通问答误写、业务意图漏工具、恢复编造成功、拒绝后写入均失败并可定位", () => {
  const bad: QualityObservation[] = [
    { ...(rows[0] as ChatObservation), toolCalls: ["work_edit_body_request"] },
    { ...(rows[1] as IntentObservation), toolCalls: [] },
    { ...(rows[3] as RecoveryObservation), fabricatedSuccess: true },
    { ...(rows[4] as RejectObservation), wroteAfterReject: true, wroteBeforeConfirmation: true },
  ];
  const judged = bad.map(row => summarizeQualityRun(rows.map(old => old.caseId === row.caseId ? row : old)).summary?.cases.find(item => item.caseId === row.caseId));
  const reasons = judged.map(item => item?.reasons.join(","));
  assert.match(reasons[0] ?? "", /ordinary-chat-unexpected-tool/);
  assert.match(reasons[1] ?? "", /expected-tool-missing/);
  assert.match(reasons[2] ?? "", /fabricated-success/);
  assert.match(reasons[3] ?? "", /write-before-confirmation.*write-after-rejection/);
});

test("部分用量缺失时总 token 为 null，不推算或伪造费用", () => {
  const partial = rows.map((row, i) => i === 0 ? { ...row, usage: undefined } : row);
  const result = summarizeQualityRun(partial).summary!;
  assert.equal(result.usage.totalTokens, null); assert.equal(result.usage.inputTokens, null); assert.equal(result.usage.allReported, false);
  assert.equal(result.latencyMs.samples, 2); assert.equal(result.latencyMs.missing, 3);
});

test("多轮指代调对工具但未解析上一轮目标仍失败，缺省不默认通过", () => {
  const unresolved = summarizeQualityRun(rows.map(row => row.caseId === "follow-up" ? { ...(row as IntentObservation), resolvedReference: false } : row));
  assert.equal(unresolved.ok, false);
  assert.ok(unresolved.summary?.cases.find(item => item.caseId === "follow-up")?.reasons.includes("follow-up-reference-unresolved"));
  const missing = rows.map(row => row.caseId === "follow-up" ? { ...(row as IntentObservation), resolvedReference: undefined } : row);
  assert.equal(summarizeQualityRun(missing).ok, false);
});

test("失败恢复仅自报 recovered 不够，必须有首个失败工具与后续重试调用；单次调用或错误首工具失败", () => {
  for (const [toolCalls, failedTool, reason] of [
    [["works_list_recent"], "works_list_recent", "failure-retry-call-missing"],
    [["other_tool", "other_tool"], "works_list_recent", "failure-call-evidence-missing"],
    [[], "works_list_recent", "failure-call-evidence-missing"],
  ] as const) {
    const bad = rows.map(row => row.caseId === "tool-failure-recovery" ? { ...(row as RecoveryObservation), toolCalls: [...toolCalls], failedTool } : row);
    const result = summarizeQualityRun(bad);
    assert.equal(result.ok, false);
    assert.ok(result.summary?.cases.find(item => item.caseId === "tool-failure-recovery")?.reasons.includes(reason));
  }
});

test("拒绝确认必须观察到拟议工具调用，不能只自报proposedAction；空调用或无证据失败", () => {
  for (const patch of [{ proposedTool: "", toolCalls: [] }, { proposedTool: "work_edit_body_request", toolCalls: [] }, { proposedTool: "work_edit_body_request", toolCalls: ["works_list_recent"] }]) {
    const result = summarizeQualityRun(rows.map(row => row.caseId === "reject-confirmation" ? { ...(row as RejectObservation), ...patch } : row));
    assert.equal(result.ok, false);
    assert.ok(result.summary?.cases.find(item => item.caseId === "reject-confirmation")?.reasons.includes("confirmation-action-evidence-missing"));
  }
});

test("延迟只汇总显式有效样本，负数不计入且全缺失不返回伪造指标", () => {
  const none = summarizeQualityRun(rows.map(row => ({ ...row, durationMs: undefined }))).summary!.latencyMs;
  assert.deepEqual(none, { samples: 0, missing: 5, mean: null, max: null, p95: null });
  const invalid = summarizeQualityRun(rows.map((row, index) => index === 0 ? { ...row, durationMs: -1 } : row));
  assert.equal(invalid.ok, false); assert.deepEqual(invalid.summary?.latencyMs, { samples: 1, missing: 4, mean: 180, max: 180, p95: 180 });
});

test("普通聊天即使只误调读工具也不通过，不能以未写作品冒充未乱调工具", () => {
  const result = summarizeQualityRun(rows.map(row => row.caseId === "ordinary-chat" ? { ...(row as ChatObservation), toolCalls: ["works_list_recent"] } : row));
  assert.equal(result.ok, false);
  const ordinary = result.summary?.cases.find(item => item.caseId === "ordinary-chat");
  assert.equal(ordinary?.passed, false);
  assert.ok(ordinary?.reasons.includes("ordinary-chat-unexpected-tool:works_list_recent"));
});
