import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { createServer } from "node:http";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { classifyEvidenceSource, readRealEvalConfig, runStructuredModelEval, type RunModelEvalOptions, type StructuredGenerator } from "../apps/desktop/src/main/dsh-model-eval.ts";
import { createCandidateEnvelope, type StructuredCandidateEnvelope } from "../apps/desktop/src/main/structured-candidate.ts";

const secret = "eval-fixture-secret-not-real";
const env = {
  MEDIADESK_EVAL_AUTHORIZE: "1", MEDIADESK_EVAL_APPROVAL: "goal-eval-loopback",
  MEDIADESK_EVAL_MODEL: "fixture-chat", MEDIADESK_EVAL_BASE_URL: "http://127.0.0.1:4567/v1",
  MEDIADESK_EVAL_API_FORMAT: "openai-completions", MEDIADESK_EVAL_API_KEY: secret,
};
const paths = { nodePath: "/unused/node", entryPath: "/unused/dsh.js", policyPath: "/unused/policy.yml", pluginPath: "/unused/plugin.mjs" };
const draft = {
  title: "机械臂四步进化", body: "从搬压铸件到协作与智能，机械臂逐步走进更多场景。", tags: ["机械臂", "科普"],
  cards: [
    { title: "工业起点", caption: "先把想说的重点留在画面最安静的位置。" },
    { title: "产线普及", caption: "每一页只推进一个动作，让读者跟得上节奏。" },
    { title: "协作登场", caption: "用一个真实的小细节替代空泛的大词和口号。" },
    { title: "走向智能", caption: "最后回到开头的意象，让读完的人记住一点。" },
  ],
};

function envelope(delegateId: string, usage: { inputTokens: number; outputTokens: number; totalTokens: number; cacheReadTokens?: number; cacheWriteTokens?: number }): StructuredCandidateEnvelope {
  const made = createCandidateEnvelope({
    raw: JSON.stringify(draft), delegateId, accountId: "eval-isolated", createdAt: "2026-12-24T00:00:00.000Z",
    provenance: { runtime: "official-dsh", modelAlias: "fixture-chat", usage },
  });
  assert.equal(made.ok, true);
  if (!made.ok) throw new Error("fixture envelope invalid");
  return made.envelope;
}

test("真实评测默认不运行；必须同时显式标志、环境确认与合法专用配置", () => {
  assert.equal(readRealEvalConfig(env, false).ok, false);
  const denied = readRealEvalConfig({ ...env, MEDIADESK_EVAL_AUTHORIZE: "0" }, true);
  assert.equal(denied.ok, false);
  if (!denied.ok) assert.equal(denied.code, "AUTHORIZATION_REQUIRED");
  const valid = readRealEvalConfig(env, true);
  assert.equal(valid.ok, true);
  if (valid.ok) assert.equal(valid.config.provider.model, "fixture-chat");
  for (const bad of [
    { ...env, MEDIADESK_EVAL_BASE_URL: "http://provider.example/v1" },
    { ...env, MEDIADESK_EVAL_BASE_URL: "https://user:pass@provider.example/v1" },
    { ...env, MEDIADESK_EVAL_API_FORMAT: "unknown-format" },
    { ...env, MEDIADESK_EVAL_API_KEY: "" },
  ]) {
    const result = readRealEvalConfig(bad, true);
    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.code, "INVALID_EVAL_CONFIG");
  }
});

test("固定结构化子集在隔离目录执行，按实际返回汇总结果／时延／已报告用量", async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), "md-eval-unit-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  let calls = 0;
  const generate = (async (_config, input) => {
    calls += 1;
    if (!input.intent && input.sources.length === 0) {
      throw Object.assign(new Error("模型未生成候选：缺少可核对来源。"), { code: "STORY_MODEL_ABSTAINED" });
    }
    const usage = { inputTokens: calls * 10, outputTokens: calls * 2, totalTokens: calls * 12 };
    const candidate = envelope(input.delegateId, usage);
    return { candidateTitle: candidate.payload.title, candidateSummary: candidate.payload.body, structuredCandidate: candidate };
  }) as StructuredGenerator;
  const loaded = readRealEvalConfig(env, true);
  assert.equal(loaded.ok, true);
  if (!loaded.ok) return;
  const hostileOptions = { paths, generate, evidenceSource: "real-provider", testDataRoot: root, now: () => new Date("2026-12-24T06:00:00.000Z") } as unknown as RunModelEvalOptions;
  const report = await runStructuredModelEval(loaded.config, hostileOptions);
  assert.equal(report.ok, true);
  assert.equal(report.qualityGatePassed, false, "a passing loopback subset is not a complete real quality gate");
  assert.equal(report.requiredCases, 7);
  assert.equal(report.executedCases, 3);
  assert.equal(report.coverageComplete, false);
  assert.equal(report.schema, "mediadesk-dsh-model-eval/v1");
  assert.equal(report.scope, "structured-story-subset");
  assert.equal(report.evidenceSource, "loopback-stub", "an injected generator cannot self-label as real-provider quality");
  assert.deepEqual(report.notCovered, [
    { caseId: "illustration", reason: "COLLECTOR_NOT_IMPLEMENTED" },
    { caseId: "ordinary-chat", reason: "COLLECTOR_NOT_IMPLEMENTED" },
    { caseId: "structure-repair", reason: "COLLECTOR_NOT_IMPLEMENTED" },
    { caseId: "tool-failure-recovery", reason: "COLLECTOR_NOT_IMPLEMENTED" },
  ], "omitted required scenarios stay explicit and cannot be mistaken for passes");
  assert.ok(Object.isFrozen(report.notCovered) && report.notCovered.every(Object.isFrozen));
  assert.equal(report.providerHost, "127.0.0.1");
  assert.deepEqual(report.cases.map(row => [row.caseId, row.passed, row.observed]), [
    ["creative-four-card", true, "draft"], ["grounded-missing-source", true, "abstain"], ["grounded-authorized-source", true, "draft"],
  ]);
  assert.equal(report.cases[0]?.usage?.totalTokens, 12);
  assert.equal(report.summary.allUsageReported, false);
  assert.equal(report.summary.totalTokens, null, "abstain path has no returned usage, so totals stay unknown rather than estimated");
  assert.equal(report.summary.reportedAttempts, null, "injected generators that omit attempt evidence stay unknown");
  assert.equal(report.summary.repairRetries, null);
  assert.deepEqual(await readdir(root), [], "throwaway evaluation data directory is removed");
});

test("证据来源由传输强制派生：回环HTTP/HTTPS和非法地址均不能成为真实质量证据", () => {
  assert.equal(classifyEvidenceSource("https://api.provider.example/v1"), "real-provider");
  assert.equal(classifyEvidenceSource("https://api.provider.example./v1"), "real-provider", "a trailing root dot on a public hostname stays public");
  for (const value of ["http://127.0.0.1:4567/v1", "http://localhost:4567/v1", "http://[::1]:4567/v1", "https://127.0.0.1:4567/v1", "https://localhost:4567/v1", "not-a-url",
    "https://localhost./v1", "https://api.localhost./v1", "https://127.0.0.2/v1", "https://127.1/v1", "https://2130706433/v1", "https://0.0.0.0/v1", "https://[::]/v1", "https://[::ffff:127.0.0.1]/v1"]) {
    assert.equal(classifyEvidenceSource(value), "loopback-stub", value);
  }
});

test("坏结构、预期不符、超时与provider异常有分类，错误详情脱敏且不回显密钥", async () => {
  let call = 0;
  const generate = (async () => {
    call += 1;
    if (call === 1) throw Object.assign(new Error(`upstream ${secret} returned abstain`), { code: "STORY_MODEL_ABSTAINED" });
    if (call === 2) { const candidate = envelope("eval-two", { inputTokens: 1, outputTokens: 1, totalTokens: 2 }); return { candidateTitle: candidate.payload.title, candidateSummary: candidate.payload.body, structuredCandidate: candidate }; }
    throw Object.assign(new Error(`bad output ${secret}`), { code: "STORY_CANDIDATE_INVALID" });
  }) as StructuredGenerator;
  const loaded = readRealEvalConfig(env, true);
  assert.equal(loaded.ok, true);
  if (!loaded.ok) return;
  const report = await runStructuredModelEval(loaded.config, { paths, generate, evidenceSource: "loopback-stub", testDataRoot: os.tmpdir() });
  assert.equal(report.ok, false);
  assert.deepEqual(report.cases.map(row => [row.passed, row.observed, row.failureKind]), [
    [false, "abstain", "missing-draft"], [false, "draft", "unexpected-draft"], [false, "error", "invalid-structure"],
  ]);
  assert.equal(JSON.stringify(report).includes(secret), false);
});

test("超时与供应商失败分别归类，失败详情仍脱敏", async () => {
  let call = 0;
  const generate = (async () => {
    call += 1;
    if (call === 1) throw Object.assign(new Error("request timed out"), { code: "ETIMEDOUT" });
    if (call === 2) throw Object.assign(new Error("delegate cancelled by timeout"), { code: "STORY_IDLE_TIMEOUT" });
    throw Object.assign(new Error(`gateway rejected ${secret}`), { code: "STORY_MODEL_FAILED" });
  }) as StructuredGenerator;
  const loaded = readRealEvalConfig(env, true);
  assert.equal(loaded.ok, true);
  if (!loaded.ok) return;
  const report = await runStructuredModelEval(loaded.config, { paths, generate, evidenceSource: "loopback-stub" });
  assert.deepEqual(report.cases.map(row => row.failureKind), ["timeout", "timeout", "provider-error"]);
  assert.ok(report.cases.every(row => row.passed === false && row.observed === "error"));
  assert.equal(JSON.stringify(report).includes(secret), false);
  assert.equal(report.cases[2]?.detail?.includes("STORY_MODEL_FAILED"), true);
});

test("失败尝试保留官方实际报告的用量并进入完整汇总；缺失或非法用量不估算", async () => {
  let call = 0;
  const generate = (async (_config, input) => {
    call += 1;
    if (call === 1) {
      const candidate = envelope(input.delegateId, { inputTokens: 10, outputTokens: 2, totalTokens: 12, cacheReadTokens: 6, cacheWriteTokens: 2 });
      return { candidateTitle: candidate.payload.title, candidateSummary: candidate.payload.body, structuredCandidate: candidate, structuredAttempts: 1 };
    }
    if (call === 2) throw Object.assign(new Error("abstained with provider usage"), {
      code: "STORY_MODEL_ABSTAINED", usage: { inputTokens: 3, outputTokens: 1, totalTokens: 4, cacheReadTokens: 1, cacheWriteTokens: 0 }, attempts: 2,
    });
    throw Object.assign(new Error("repair attempts exhausted"), {
      code: "STORY_CANDIDATE_INVALID", usage: { inputTokens: 5, outputTokens: 2, totalTokens: 7, cacheReadTokens: 2, cacheWriteTokens: 1 }, attempts: 3,
    });
  }) as StructuredGenerator;
  const loaded = readRealEvalConfig(env, true);
  assert.equal(loaded.ok, true);
  if (!loaded.ok) return;
  const complete = await runStructuredModelEval(loaded.config, { paths, generate, evidenceSource: "loopback-stub" });
  assert.deepEqual(complete.cases.map(row => row.usage), [
    { inputTokens: 10, outputTokens: 2, totalTokens: 12, cacheReadTokens: 6, cacheWriteTokens: 2 },
    { inputTokens: 3, outputTokens: 1, totalTokens: 4, cacheReadTokens: 1, cacheWriteTokens: 0 },
    { inputTokens: 5, outputTokens: 2, totalTokens: 7, cacheReadTokens: 2, cacheWriteTokens: 1 },
  ]);
  assert.deepEqual(complete.summary, { inputTokens: 18, outputTokens: 5, totalTokens: 23, allUsageReported: true, cacheReadTokens: 9, cacheWriteTokens: 3, reportedAttempts: 6, repairRetries: 3 });
  assert.deepEqual(complete.cases.map(row => row.attempts), [1, 2, 3]);
  assert.equal(complete.summary.reportedAttempts, 6);
  assert.equal(complete.summary.repairRetries, 3, "only extra repair turns after the first count as retries");
  call = 0;
  const generatePartial = (async (_config, input) => {
    call += 1;
    if (call === 1) {
      const candidate = envelope(input.delegateId, { inputTokens: 10, outputTokens: 2, totalTokens: 12 });
      return { candidateTitle: candidate.payload.title, candidateSummary: candidate.payload.body, structuredCandidate: candidate };
    }
    if (call === 2) throw Object.assign(new Error("abstained without usage"), { code: "STORY_MODEL_ABSTAINED" });
    throw Object.assign(new Error("repair usage malformed"), { code: "STORY_CANDIDATE_INVALID", usage: { inputTokens: -1, outputTokens: -2, totalTokens: -3 } });
  }) as StructuredGenerator;
  const partial = await runStructuredModelEval(loaded.config, { paths, generate: generatePartial, evidenceSource: "loopback-stub" });
  assert.equal(partial.cases[1]?.usage, null);
  assert.equal(partial.cases[2]?.usage, null, "negative token counts are discarded, not clamped or estimated");
  assert.deepEqual(partial.summary, { inputTokens: null, outputTokens: null, totalTokens: null, allUsageReported: false, cacheReadTokens: null, cacheWriteTokens: null, reportedAttempts: null, repairRetries: null });
});

test("缓存按桶独立汇总：命中三案齐全可相加，写入缺一案保持未知；缓存超过输入拒绝", async () => {
  let call = 0;
  const generate = (async (_config, input) => {
    call += 1;
    const usage = call === 1 ? { inputTokens: 10, outputTokens: 2, totalTokens: 12, cacheReadTokens: 6 }
      : call === 2 ? { inputTokens: 10, outputTokens: 2, totalTokens: 12, cacheReadTokens: 1, cacheWriteTokens: 0 }
        : { inputTokens: 10, outputTokens: 2, totalTokens: 12, cacheReadTokens: 2, cacheWriteTokens: 1 };
    const candidate = envelope(input.delegateId, usage);
    return { candidateTitle: candidate.payload.title, candidateSummary: candidate.payload.body, structuredCandidate: candidate, structuredAttempts: 1 };
  }) as StructuredGenerator;
  const loaded = readRealEvalConfig(env, true);
  assert.equal(loaded.ok, true);
  if (!loaded.ok) return;
  const report = await runStructuredModelEval(loaded.config, { paths, generate, evidenceSource: "loopback-stub" });
  assert.equal(report.summary.allUsageReported, true);
  assert.equal(report.summary.cacheReadTokens, 9, "all three attempts reported cache hits");
  assert.equal(report.summary.cacheWriteTokens, null, "one attempt omitted cache writes; do not sum only the other two buckets");
  assert.equal(report.summary.inputTokens, 30);
  const error = Object.assign(new Error("invalid cache accounting"), {
    code: "STORY_MODEL_FAILED", usage: { inputTokens: 10, outputTokens: 2, totalTokens: 12, cacheReadTokens: 9, cacheWriteTokens: 2 },
  });
  const rejected = await runStructuredModelEval(loaded.config, {
    paths, evidenceSource: "loopback-stub", generate: (async () => { throw error; }) as StructuredGenerator,
  });
  assert.ok(rejected.cases.every(row => row.usage === null), "cache buckets exceeding reported input invalidate that usage, never get clamped or estimated");
  assert.equal(rejected.summary.cacheReadTokens, null);
});

test("显式授权CLI＋官方DSH＋环回三案全过仍不放行整体门禁", {
  skip: !process.env.MEDIADESK_DSH_OFFICIAL_NODE || !process.env.MEDIADESK_DSH_OFFICIAL_ENTRY, timeout: 90_000,
}, async (t) => {
  let requests = 0;
  const server = createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    request.on("end", () => {
      requests += 1;
      JSON.parse(Buffer.concat(chunks).toString("utf8"));
      const reply = requests === 2
        ? JSON.stringify({ status: "abstain", reasonCode: "missing_authorized_sources", message: "无授权资料，未生成候选。" })
        : JSON.stringify({ status: "draft", ...draft });
      const delta = (value: Record<string, unknown>, finish: string | null) => `data: ${JSON.stringify({ id: `eval-${requests}`, object: "chat.completion.chunk", choices: [{ index: 0, delta: value, finish_reason: finish }] })}\n\n`;
      response.writeHead(200, { "content-type": "text/event-stream" });
      response.end(delta({ role: "assistant", content: reply }, null) + delta({}, "stop") + `data: ${JSON.stringify({ id: `eval-${requests}`, choices: [], usage: { prompt_tokens: 2, completion_tokens: 2, total_tokens: 4 } })}\n\ndata: [DONE]\n\n`);
    });
  });
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  const address = server.address();
  assert.ok(address && typeof address === "object");
  const child = spawn(process.execPath, ["scripts/dsh-model-eval.mjs", "--authorize-real-calls"], {
    cwd: path.resolve(path.dirname(new URL(import.meta.url).pathname), ".."),
    env: { ...process.env, MEDIADESK_EVAL_AUTHORIZE: "1", MEDIADESK_EVAL_APPROVAL: "goal-eval-dsh-loopback", MEDIADESK_EVAL_MODEL: "fixture-chat",
      MEDIADESK_EVAL_BASE_URL: `http://127.0.0.1:${address.port}/v1`, MEDIADESK_EVAL_API_FORMAT: "openai-completions", MEDIADESK_EVAL_API_KEY: secret },
  });
  let stdout = "";
  let stderr = "";
  child.stdout.setEncoding("utf8").on("data", chunk => { stdout += chunk; });
  child.stderr.setEncoding("utf8").on("data", chunk => { stderr += chunk; });
  const code = await new Promise<number | null>(resolve => child.once("exit", resolve));
  assert.equal(code, 1, "all executed cases pass, but the CLI must not report complete real quality");
  assert.equal(stderr, "");
  assert.equal(stdout.includes(secret), false);
  const report = JSON.parse(stdout);
  assert.equal(requests, 3, "only the fixed three structured cases ran against loopback");
  assert.equal(report.evidenceSource, "loopback-stub");
  assert.equal(report.providerHost, "127.0.0.1");
  assert.equal(report.ok, true);
  assert.equal(report.qualityGatePassed, false);
  assert.equal(report.requiredCases, 7);
  assert.equal(report.executedCases, 3);
  assert.equal(report.coverageComplete, false);
  assert.equal(report.notCovered.length, 4);
  assert.deepEqual(report.cases.map((row: { passed: boolean; observed: string }) => [row.passed, row.observed]), [[true, "draft"], [true, "abstain"], [true, "draft"]]);
  assert.deepEqual(report.summary, { inputTokens: 6, outputTokens: 6, totalTokens: 12, allUsageReported: true, cacheReadTokens: null, cacheWriteTokens: null, reportedAttempts: 3, repairRetries: 0 });
});

test("无显式授权运行CLI返回not-run/退出码2且不输出密钥", () => {
  const cleanEnv = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("MEDIADESK_EVAL_")));
  const run = spawnSync(process.execPath, ["scripts/dsh-model-eval.mjs"], { encoding: "utf8", env: cleanEnv });
  assert.equal(run.status, 2);
  const report = JSON.parse(run.stdout);
  assert.equal(report.schema, "mediadesk-dsh-model-eval/v1");
  assert.equal(report.status, "not-run");
  assert.equal(report.reason, "AUTHORIZATION_REQUIRED");
  assert.equal(report.evidenceSource, undefined);
});
