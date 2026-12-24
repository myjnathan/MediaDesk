import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { createBackgroundDelegateRunner } from "../apps/desktop/src/main/background-delegate-runner.ts";

test("未配置官方运行时明确拒绝后台生成，不进入旧模型回退或旧worker包装", async () => {
  const deps = new Proxy({}, { get() { throw new Error("legacy dependency must not be touched"); } });
  const runner = createBackgroundDelegateRunner(deps as never, null);
  assert.equal(runner.directExecution, true);
  assert.equal(runner.abortOnPause, true);
  for (const step of ["research", "draft"] as const) {
    await assert.rejects(runner({
      delegate: { id: "d", accountId: "account-A", draftId: "隔离委托", platform: "xiaohongshu", status: "active", candidateAlerts: false, createdAt: "2026-12-23T00:00:00.000Z", updatedAt: "2026-12-23T00:00:00.000Z" },
      step, signal: new AbortController().signal, prior: undefined,
    }), /官方DSH后台运行时尚未配置.*不回退旧模型/);
  }
});

test("后台runner源码不得重新引入旧模型摘要回退或漏掉防旧worker包装标记", () => {
  const source = readFileSync(new URL("../apps/desktop/src/main/background-delegate-runner.ts", import.meta.url), "utf8");
  assert.doesNotMatch(source, /createOpenAiCompatibleClient|readLlmSettings|CANDIDATE_SYSTEM_PROMPT|completeChat|\.complete\(/);
  assert.match(source, /if \(!officialDraft\)[\s\S]*directExecution: \{ value: true \}/);
  assert.match(source, /Object\.defineProperties\(runner, \{ abortOnPause: \{ value: true \}, directExecution: \{ value: true \} \}\)/);
});


test("生产壳不再向后台服务注入旧worker入口，官方direct runner是唯一生产接线", () => {
  const shell = readFileSync(new URL("../apps/desktop/src/main/electron-shell.ts", import.meta.url), "utf8");
  assert.doesNotMatch(shell, /resolveProductionWorkerEntry|background-delegate-worker/);
  assert.match(shell, /runner:createBackgroundDelegateRunner\(deps,officialDraft\)/);
});

test("构建和打包清单不再产出或携带旧后台worker，但保留官方DSH运行时资源", () => {
  const vite = readFileSync(new URL("../electron.vite.config.ts", import.meta.url), "utf8");
  const builder = readFileSync(new URL("../electron-builder.yml", import.meta.url), "utf8");
  assert.doesNotMatch(vite, /harness-production-worker/);
  assert.doesNotMatch(builder, /harness-production-worker/);
  assert.match(builder, /apps\/desktop\/resources\/dsh\/runtime/);
  assert.match(builder, /apps\/desktop\/resources\/dsh\/plugins/);
});

test("旧HarnessRuntime与桌面兼容执行模块已删除，服务不再含双执行分支", () => {
  for (const path of [
    "../apps/desktop/src/main/background-delegate-runtime.ts",
    "../apps/desktop/src/main/background-delegate-session.ts",
    "../apps/desktop/src/main/background-delegate-worker.ts",
    "../packages/core/src/harness/runtime.ts",
    "../packages/core/src/harness/worker.ts",
  ]) assert.equal(existsSync(new URL(path, import.meta.url)), false, path);
  const service = readFileSync(new URL("../apps/desktop/src/main/background-delegate.ts", import.meta.url), "utf8");
  assert.doesNotMatch(service, /DelegateHarnessJournal|runBackgroundDelegate|workerEntry|#journal/);
  assert.match(service, /runOfficialBackgroundDelegate/);
  assert.match(service, /observeOfficialDelegate/);
});

test("故事生成旧completeWithTools/research循环已删除，默认只能走官方严格故事路径", () => {
  const root = new URL("../apps/desktop/src/", import.meta.url);
  const engine = readFileSync(new URL("core/briefing-engine.ts", root), "utf8");
  const story = readFileSync(new URL("main/story-bilingual.ts", root), "utf8");
  const tools = readFileSync(new URL("main/story-tools.ts", root), "utf8");
  const shell = readFileSync(new URL("main/electron-shell.ts", root), "utf8");
  for (const source of [engine, story, tools, shell]) {
    assert.doesNotMatch(source, /completeWithTools|createOpenAiCompatibleClient|MEDIADESK_DSH_OFFICIAL_STORY/);
  }
  assert.doesNotMatch(story, /creatorResearch|RESEARCH_TOOL|runStage|research.*tool|tool\.function\.name/);
  assert.match(story, /runOfficialStoryChecked/);
  assert.match(story, /if \(!deps\.officialStory\) throw new Error\("官方 DSH 故事运行时未配置，不回退旧模型循环。"\)/);
  assert.doesNotMatch(tools, /forceOfficial/);
  assert.match(tools, /if \(!deps\.officialStory\)[\s\S]*resolveDshRuntimePaths[\s\S]*if \(!deps\.officialStory\)/);
});
