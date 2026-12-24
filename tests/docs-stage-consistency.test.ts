import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import test from "node:test";

function read(relativePath: string): string {
  return readFileSync(resolve(relativePath), "utf8");
}

test("active phase copy follows the concise PROJECT_STATE Build baseline and active v0.2 design goal", () => {
  const state = read("PROJECT_STATE.md");
  assert.match(state, /^phase: build$/m);
  assert.match(state, /^acceptance_level: local_artifact$/m);
  assert.match(state, /goal-2c769767-ac12-4d5c-b8b7-07d9d9e05e2e/);
  assert.match(state, /MediaDesk v0\.2/);
  assert.match(state, /唯一当前事实入口/);
  assert.match(state, /历史证据见\[2026-12-23 归档\]\(docs\/factory\/runs\/project-state-evidence-archive-20261223\.md\)/);
  assert.match(state, /## 已确认证据[\s\S]*HostGrantLedger[\s\S]*## 未验证与缺口/);
  assert.match(state, /外部验证\*\*：真实供应商质量/);
  assert.match(state, /## 下一步[\s\S]*v02-candidate-completion[\s\S]*(?:结构化候选|结构化输出)/);
  assert.ok(state.split("\n").length < 140, "state stays concise; history belongs in the linked archive");
  assert.doesNotMatch(state, /README 与 `docs\/factory\/README\.md` 中“Validate”仍是未同步/);
  assert.doesNotMatch(state, /文档处的 `Validate` 旧文案/);
  assert.doesNotMatch(state, /下一步收敛 README\/WBS 等阶段旧文案/);

  const readme = read("README.md");
  assert.match(readme, /当前阶段.*`Build`/);
  assert.doesNotMatch(readme, /当前阶段.*`Validate`/);
  assert.match(readme, /验收等级保持 `local_artifact`/);
  assert.match(readme, /真实模型、平台账号与真人采用仍待外部证据/);
  assert.doesNotMatch(readme, /验收等级.*`product`/);

  const factory = read("docs/factory/README.md");
  assert.match(factory, /当前阶段：`Build`/);
  assert.doesNotMatch(factory, /当前阶段：`Validate`/);
  assert.doesNotMatch(factory, /3666047/);
  assert.match(factory, /本地基线 `main@a9fc20e`/);
  assert.match(factory, /验收等级 `local_artifact`/);
  assert.match(factory, /PROJECT_STATE\.md/);
  assert.doesNotMatch(factory, /验收等级.*`product`/);

  const wbs = read("docs/factory/wbs.md");
  assert.match(wbs, /当前阶段为 Build/);
  assert.doesNotMatch(wbs, /本版范围为 Validate/);
  assert.match(wbs, /当前事实与验收等级见 \[PROJECT_STATE\.md\]/);
  assert.doesNotMatch(wbs, /验收等级.*`product`/);

  const docsMap = read("docs/README.md");
  assert.match(docsMap, /当前阶段：Build/);
  assert.match(docsMap, /验收等级 `local_artifact`/);
  assert.match(docsMap, /PROJECT_STATE\.md/);
  assert.doesNotMatch(docsMap, /审核稿 · 当前只核对规格与证据|未随文档进入主线/);
  assert.doesNotMatch(docsMap, /验收等级.*`product`/);

  const spec = read("docs/factory/spec.md");
  assert.match(spec, /^# MediaDesk 首版行为规格$/m);
  assert.doesNotMatch(spec, /首版行为规格 · 审核稿/);
  const prdMap = read("docs/prd/README.md");
  assert.match(prdMap, /\[首版行为规格\]/);
  assert.doesNotMatch(prdMap, /首版行为规格草案/);
  const product = read("docs/product.md");
  assert.match(product, /\[首版行为规格\]\(factory\/spec\.md\)/);
  assert.doesNotMatch(product, /首版行为规格草案/);

  const loop = read("docs/factory/runs/acceptance-loop.md");
  assert.match(loop, /阶段文案收敛.*完成本地验收并归档/);
  assert.doesNotMatch(loop, /README\/WBS 等阶段旧文案收敛/);
  assert.match(loop, /\| 5 \| F20[\s\S]*完成本地验收并归档/);
  assert.match(loop, /\| 6 \| 故事生成 Harness[\s\S]*完成本地验收并归档/);
  assert.match(loop, /\| 7 \| F23[\s\S]*完成本地验收并归档/);
  assert.match(loop, /\| 8 \| F23 遮挡[\s\S]*完成本地验收并归档/);
  assert.match(loop, /\| 9 \| Harness 跨层恢复[\s\S]*完成本地验收并归档/);
  assert.match(loop, /\| 10 \| 故事未知结果[\s\S]*完成本地验收并归档/);
  assert.match(loop, /\| 11 \| 真实模型质量[\s\S]*外部待验/);
  assert.equal(existsSync(resolve("pai/specs/project-baseline/spec.md")), true);
  assert.equal(existsSync(resolve("pai/specs/creator-search-relevance/spec.md")), true);
  assert.equal(existsSync(resolve("pai/specs/story-harness-recovery/spec.md")), true);
  assert.equal(existsSync(resolve("pai/specs/model-hydration-narrow-layout/spec.md")), true);
  assert.equal(existsSync(resolve("pai/specs/model-hydration-occlusion-guard/spec.md")), true);
  assert.equal(existsSync(resolve("pai/specs/harness-recovery-consistency/spec.md")), true);
  assert.equal(existsSync(resolve("pai/specs/story-confirm-retry-entry/spec.md")), true);
  assert.equal(existsSync(resolve("pai/specs/story-retry-ref-scope/spec.md")), true);
  assert.equal(existsSync(resolve("pai/specs/story-retry-revoked-refs/spec.md")), true);
  assert.equal(existsSync(resolve("pai/specs/attached-ref-provenance-builders/spec.md")), true);
  assert.equal(existsSync(resolve("pai/specs/story-revoke-clear-message/spec.md")), true);
  assert.equal(existsSync(resolve("pai/specs/wiki-revoke-ui-evidence/spec.md")), true);
  assert.equal(existsSync(resolve("pai/specs/story-revocation-scope/spec.md")), true);
  assert.equal(existsSync(resolve("pai/specs/pending-revoke-ui-evidence/spec.md")), true);
  assert.equal(existsSync(resolve("pai/specs/final-save-source-authorization/spec.md")), true);
  assert.equal(existsSync(resolve("pai/specs/delegate-recovery-reused-checkpoint/spec.md")), true);
  assert.equal(existsSync(resolve("pai/specs/delegate-draft-projection-recovery/spec.md")), true);
  assert.equal(existsSync(resolve("pai/specs/delegate-alert-outbox/spec.md")), true);
  assert.equal(existsSync(resolve("pai/specs/alert-id-post-show/spec.md")), true);
  assert.equal(existsSync(resolve("pai/specs/delegate-completion-rollback/spec.md")), true);
  assert.equal(existsSync(resolve("pai/specs/delegate-runtime-orchestration/spec.md")), true);
  assert.equal(existsSync(resolve("pai/specs/delegate-runtime-control/spec.md")), true);
  assert.equal(existsSync(resolve("pai/specs/story-runtime-orchestration/spec.md")), true);
  assert.equal(existsSync(resolve("pai/specs/harness-host-capability-bridge/spec.md")), true);
  assert.equal(existsSync(resolve("pai/specs/delegate-production-worker/spec.md")), true);
  assert.equal(existsSync(resolve("pai/specs/harness-observable-status/spec.md")), true);
  assert.equal(existsSync(resolve("pai/specs/revoke-harness-terminal/spec.md")), true);
  assert.equal(existsSync(resolve("pai/specs/story-observable-status/spec.md")), true);
  for (const name of [
    "assistant-chat-routing", "assistant-works-list", "assistant-delegates-list", "assistant-tasks-list",
    "assistant-router-checkpoint", "assistant-router-cancel", "assistant-stop-control", "assistant-library-recall",
    "delegate-native-pause", "delegate-pause-feedback", "assistant-delegate-control", "assistant-delegate-revoke-confirm",
    "assistant-delegate-create-confirm",
    "assistant-native-tool-agent",
  ]) assert.equal(existsSync(resolve(`pai/specs/${name}/spec.md`)), true, name);
  assert.match(loop, /\| 35 \| AI 授权资料召回[\s\S]*完成本地验收并归档/);
  assert.match(loop, /\| 37 \| AI 可逆委托控制[\s\S]*完成本地验收并归档/);
  assert.match(loop, /\| 38 \| AI 撤权原句确认[\s\S]*完成本地验收并归档/);
  assert.match(loop, /\| 39 \| AI 创建付费后台委托原句确认[\s\S]*完成本地验收并归档/);
  assert.match(loop, /\| 40 \| 左栏原生工具调用多轮 Agent[\s\S]*完成本地验收并归档/);
});

test("historical verification handoff stays clearly historical and linked", () => {
  const handoff = read("docs/factory/runs/r0-handoff.md");
  assert.match(handoff, /本次记录只描述一次本地实验/);
  assert.match(handoff, /历史测试数仅作追溯/);
  const factory = read("docs/factory/README.md");
  assert.match(factory, /runs\/r0-handoff\.md/);
});
