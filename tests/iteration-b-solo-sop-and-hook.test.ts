import assert from "node:assert/strict";
import test from "node:test";
import {
  createEmptyCreatorProfile,
  isCreatorProfileConfigured,
  mergeCreatorProfilePatch,
  renderCreatorProfileSection,
  type CreatorProfile,
  type CreatorStage,
} from "../packages/core/src/agent/creator-profile.ts";
import { buildHarnessSystemPrompt } from "../packages/core/src/agent/harness-prompt.ts";
import {
  CREATOR_PLAYBOOKS,
  findPlaybookById,
  getPlaybooksForTab,
} from "../packages/core/src/agent/playbooks.ts";
import { runMediaDeskCli } from "../packages/core/src/cli/index.ts";
import type { CliHost } from "../packages/core/src/cli/types.ts";
import { MemoryStorageDriver } from "../packages/core/src/storage/storage-driver.ts";
import type { MediaDeskRuntime } from "../packages/core/src/facade/media-desk-runtime.ts";
import {
  evaluateOpeningHook,
  HOOK_WINDOW_CHARS,
  runStyleCheck,
  type HookVerdict,
  type OpeningHookReport,
} from "../packages/core/src/studio/style-check.ts";

const FIXED_NOW = new Date("2026-06-15T10:00:00.000Z");

function makeHost(): CliHost {
  return {
    runtime: {} as MediaDeskRuntime,
    storage: new MemoryStorageDriver(),
    now: () => FIXED_NOW,
  };
}

function configuredProfile(patch: Parameters<typeof mergeCreatorProfilePatch>[1]): CreatorProfile {
  return mergeCreatorProfilePatch(
    createEmptyCreatorProfile(FIXED_NOW),
    { identity: { creatorName: "林深" }, ...patch },
    FIXED_NOW,
  );
}

test("profile stage: empty defaults are zero-to-one with blank mvp/opponents", () => {
  const empty = createEmptyCreatorProfile(FIXED_NOW);
  assert.equal(empty.creatorStage, "zero-to-one");
  assert.equal(empty.monetizationMvp, "");
  assert.deepEqual(empty.opponentBenchmarks, []);
});

test("profile stage: --stage/--mvp/--opponents persist and roundtrip; --section stage reads back", async () => {
  const host = makeHost();
  const set = await runMediaDeskCli(
    'profile set --stage one-to-n --mvp "1v1 咨询 ¥199" --opponents "账号A,账号B"',
    host,
  );
  assert.equal(set.ok, true, set.error?.message);
  const saved = (set.data as { profile: CreatorProfile }).profile;
  const stage: CreatorStage = saved.creatorStage;
  assert.equal(stage, "one-to-n");
  assert.equal(saved.monetizationMvp, "1v1 咨询 ¥199");
  assert.deepEqual(saved.opponentBenchmarks, ["账号A", "账号B"]);

  const got = await runMediaDeskCli("profile get", host);
  const roundtrip = (got.data as { profile: CreatorProfile }).profile;
  assert.equal(roundtrip.creatorStage, "one-to-n");
  assert.equal(roundtrip.monetizationMvp, "1v1 咨询 ¥199");
  assert.deepEqual(roundtrip.opponentBenchmarks, ["账号A", "账号B"]);

  const section = await runMediaDeskCli("profile get --section stage", host);
  assert.equal(section.ok, true);
  const value = (section.data as {
    value: { creatorStage: CreatorStage; monetizationMvp: string; opponentBenchmarks: string[] };
  }).value;
  assert.equal(value.creatorStage, "one-to-n");
  assert.equal(value.monetizationMvp, "1v1 咨询 ¥199");
  assert.deepEqual(value.opponentBenchmarks, ["账号A", "账号B"]);
});

test("profile stage: invalid --stage is rejected with INVALID_ARGS", async () => {
  const host = makeHost();
  const bad = await runMediaDeskCli("profile set --stage nope", host);
  assert.equal(bad.ok, false);
  assert.equal(bad.error?.code, "INVALID_ARGS");
});

test("profile stage: mvp/opponents configure the profile and render stage/mvp/opponents", () => {
  const profile = mergeCreatorProfilePatch(createEmptyCreatorProfile(FIXED_NOW), {
    monetizationMvp: "1v1 咨询 ¥199",
    opponentBenchmarks: ["账号A", "账号B"],
  }, FIXED_NOW);
  assert.equal(profile.creatorStage, "zero-to-one");
  assert.equal(isCreatorProfileConfigured(profile), true);

  const rendered = renderCreatorProfileSection(profile);
  assert.ok(rendered);
  assert.ok(rendered.includes("商业阶段：0→1 冷启动验证"));
  assert.ok(rendered.includes("变现 MVP：1v1 咨询 ¥199"));
  assert.ok(rendered.includes("对标对手：账号A / 账号B"));

  const oneToN = renderCreatorProfileSection(configuredProfile({ creatorStage: "one-to-n" }));
  assert.ok(oneToN);
  assert.ok(oneToN.includes("商业阶段：1→100 超级个体放大"));
});

test("harness prompt: stage gate switches zero-to-one vs one-to-n guardrail", () => {
  const zero = buildHarnessSystemPrompt({ creatorProfile: configuredProfile({ creatorStage: "zero-to-one" }) });
  assert.ok(zero.includes("阶段门禁（0→1）"));
  assert.ok(zero.includes("放弃低质铺量"));
  assert.ok(!zero.includes("阶段门禁（1→100）"));

  const one = buildHarnessSystemPrompt({ creatorProfile: configuredProfile({ creatorStage: "one-to-n" }) });
  assert.ok(one.includes("阶段门禁（1→100）"));
  assert.ok(one.includes("人 20% 核心判断 + AI 80% 结构化复制"));
  assert.ok(!one.includes("阶段门禁（0→1）"));
});

test("harness prompt: no stage gate without a creator profile", () => {
  const prompt = buildHarnessSystemPrompt({});
  assert.ok(!prompt.includes("Solo SOP 阶段门禁"));
  assert.ok(!prompt.includes("阶段门禁（0→1）"));
});

test("playbooks: 17 total with the 4 Solo SOP additions resolvable by id and tab", () => {
  assert.equal(CREATOR_PLAYBOOKS.length, 17);
  assert.equal(new Set(CREATOR_PLAYBOOKS.map((playbook) => playbook.id)).size, 17);

  const today = getPlaybooksForTab("today").map((playbook) => playbook.id);
  assert.ok(today.includes("opponent-scorecard"));
  assert.ok(today.includes("funnel-diagnosis"));

  const workshop = getPlaybooksForTab("workshop").map((playbook) => playbook.id);
  assert.ok(workshop.includes("polish-7day-10x"));
  assert.ok(workshop.includes("consult-poster"));

  for (const id of ["opponent-scorecard", "funnel-diagnosis", "polish-7day-10x", "consult-poster"]) {
    const playbook = findPlaybookById(id);
    assert.ok(playbook, `missing ${id}`);
    assert.ok(playbook.instruction.length > 60, `${id} instruction too short`);
  }
  assert.ok(findPlaybookById("consult-poster")?.instruction.includes("generate_card_images"));
  assert.ok(findPlaybookById("polish-7day-10x")?.instruction.includes("run_style_check"));
});

test("hook check: strong concrete opening scores strong", () => {
  const text = "年费 2988 的数据会员别再买了？我用开源本地工具 2.45 秒转写完 12 秒口播，直接省下 90% 成本。";
  const report: OpeningHookReport = evaluateOpeningHook(text);
  assert.ok(report.score >= 75, `score ${report.score}`);
  assert.equal(report.verdict, "strong");
  assert.equal(report.hasTensionSignal, true);
  assert.equal(report.hasGenericOpener, false);
  assert.ok(report.charCount > 0 && report.charCount <= HOOK_WINDOW_CHARS);
  assert.equal(report.preview.length, report.charCount);
  assert.ok(report.suggestions.length > 0);
});

test("hook check: weak AI-slop opening scores weak with heavy redundancy", () => {
  const text = "大家好，随着人工智能的快速发展，众所周知其实我们在一定程度上基本上可以说需要赋能内容闭环。";
  const report = evaluateOpeningHook(text);
  assert.ok(report.score < 45, `score ${report.score}`);
  const verdict: HookVerdict = report.verdict;
  assert.equal(verdict, "weak");
  assert.equal(report.hasGenericOpener, true);
  assert.equal(report.hasTensionSignal, false);
  assert.ok(report.redundancyCount >= 3, `redundancy ${report.redundancyCount}`);
  assert.ok(report.suggestedCutPct >= 20, `cut ${report.suggestedCutPct}`);
});

test("hook check: empty prose returns a zero weak report", () => {
  const report = evaluateOpeningHook("```\ncode only\n```");
  assert.equal(report.charCount, 0);
  assert.equal(report.score, 0);
  assert.equal(report.verdict, "weak");
  assert.equal(report.preview, "");
  assert.ok(report.suggestions.length > 0);
});

test("style check: hookSummary is populated and respects the 110-char window", () => {
  assert.equal(HOOK_WINDOW_CHARS, 110);
  const markdown = "年费 2988 的数据会员别再买了？我用开源本地工具 2.45 秒转写完 12 秒口播，直接省下 90% 成本。";
  const report = runStyleCheck(markdown);
  assert.ok(report.hookSummary);
  assert.equal(report.hookSummary?.verdict, "strong");
  assert.ok((report.hookSummary?.charCount ?? 0) <= HOOK_WINDOW_CHARS);
  assert.equal(report.hookSummary?.preview.length, report.hookSummary?.charCount);
  assert.ok(report.stats.characters > 0);
  assert.ok(Array.isArray(report.findings));

  const empty = runStyleCheck("```\nconst x = 1;\n```");
  assert.equal(empty.hookSummary, undefined);
});
