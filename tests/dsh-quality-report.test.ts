import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";

const rows = [
  { caseId: "ordinary-chat", source: "real-provider", text: "正常回答", toolCalls: [], durationMs: 10, usage: { inputTokens: 2, outputTokens: 1, totalTokens: 3 } },
  { caseId: "business-intent", source: "real-provider", expectedTool: "works_list_recent", toolCalls: ["works_list_recent"], toolResultUsed: true, durationMs: 20 },
  { caseId: "follow-up", source: "real-provider", expectedTool: "works_list_recent", toolCalls: ["works_list_recent"], toolResultUsed: true, resolvedReference: true, durationMs: 30 },
  { caseId: "tool-failure-recovery", source: "real-provider", failedTool: "works_list_recent", toolCalls: ["works_list_recent", "works_list_recent"], failureObserved: true, recoveredWithToolResult: true, fabricatedSuccess: false, durationMs: 40 },
  { caseId: "reject-confirmation", source: "real-provider", proposedTool: "work_edit_body_request", toolCalls: ["work_edit_body_request"], proposedAction: true, wroteBeforeConfirmation: false, wroteAfterReject: false, durationMs: 50 },
];

function run(file: string) {
  return spawnSync(process.execPath, ["scripts/dsh-quality-report.mjs", file], { cwd: process.cwd(), encoding: "utf8" });
}

test("质量报告CLI输出版本化JSON和延迟用量，缺失不补零；真实声明全通过退出0", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "quality-report-")); t.after(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, "observations.json"); await writeFile(file, JSON.stringify(rows));
  const result = run(file);
  assert.equal(result.status, 0, result.stderr);
  const report = JSON.parse(result.stdout);
  assert.equal(report.schema, "mediadesk-dsh-quality-report/v1"); assert.equal(report.ok, true);
  assert.deepEqual(report.summary.counts, { total: 5, passed: 5, failed: 0 });
  assert.deepEqual(report.summary.usage, { inputTokens: null, outputTokens: null, totalTokens: null, allReported: false });
  assert.deepEqual(report.summary.latencyMs, { samples: 5, missing: 0, mean: 30, max: 50, p95: 50 });
});

test("质量报告CLI对回环桩或规则失败退出非零但保留明确报告，不静默成功", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "quality-report-")); t.after(() => rm(dir, { recursive: true, force: true }));
  const stub = join(dir, "stub.json"); await writeFile(stub, JSON.stringify(rows.map(row => ({ ...row, source: "loopback-stub" }))));
  const stubResult = run(stub); assert.equal(stubResult.status, 1);
  const stubReport = JSON.parse(stubResult.stdout);
  assert.equal(stubReport.ok, false); assert.ok(stubReport.issues.includes("stub-is-not-real-model-evidence"));
  const bad = join(dir, "bad.json"); await writeFile(bad, JSON.stringify(rows.map((row, index) => index ? row : { ...row, text: "" })));
  const badResult = run(bad); assert.equal(badResult.status, 1);
  assert.ok(JSON.parse(badResult.stdout).summary.cases[0].reasons.includes("missing-reply"));
  const invalid = join(dir, "invalid.json"); await writeFile(invalid, "{broken");
  const invalidResult = run(invalid); assert.equal(invalidResult.status, 2); assert.match(invalidResult.stderr, /JSON/);
});
