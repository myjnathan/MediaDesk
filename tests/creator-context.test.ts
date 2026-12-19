import assert from "node:assert/strict";
import test from "node:test";
import {
  CREATOR_PROFILE_KEY,
  CREATOR_PROFILE_SCHEMA_VERSION,
  createEmptyCreatorProfile,
  isCreatorProfileConfigured,
  mergeCreatorProfilePatch,
  normalizeCreatorProfile,
  readCreatorProfile,
  renderCreatorProfileSection,
  summarizeCreatorProfile,
  writeCreatorProfile,
  type CreatorProfile,
} from "../packages/core/src/agent/creator-profile.ts";
import {
  ANTI_AI_SLOP_BANNED_PHRASES,
  ANTI_AI_SLOP_RULES,
  EDITORIAL_PLATFORMS,
  PLATFORM_EDITORIAL_RULES,
  renderPlatformRulesPrompt,
  resolvePlatformIds,
  selectPlatformRulesForTurn,
} from "../packages/core/src/agent/platform-rules.ts";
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

const FIXED_NOW = new Date("2026-06-15T10:00:00.000Z");

function sampleProfile(now = FIXED_NOW): CreatorProfile {
  return mergeCreatorProfilePatch(createEmptyCreatorProfile(now), {
    identity: {
      creatorName: "林深",
      niche: "AI 效率工具实测",
      positioning: "只用一手实测替代空谈",
    },
    audience: {
      primaryPersona: "想用 AI 提效的产品经理",
      corePainPoints: ["工具太多不会选", "买了会员吃灰"],
      desiredOutcomes: ["每周省下 3 小时"],
      sophistication: "practitioner",
    },
    voice: {
      comparativeAnchors: ["少数派", "晚点 LatePost"],
      perspective: "first-person-singular",
      sentenceRhythm: "mixed-asymmetrical",
      colloquialLevel: 4,
    },
    tabooGuardrails: {
      bannedWords: ["赋能", "闭环"],
      bannedStructures: ["不仅……而且……"],
      complianceProfile: "finance",
      privateDomainPolicy: "禁止谐音导流私域",
    },
    platformStrategy: { primaryPlatforms: resolvePlatformIds(["小红书", "公众号"]) },
  }, now);
}

function makeHost(): CliHost {
  const storage = new MemoryStorageDriver();
  return {
    runtime: {} as MediaDeskRuntime,
    storage,
    now: () => FIXED_NOW,
  };
}

test("creator profile: empty defaults, configuration detection and digest", () => {
  const empty = createEmptyCreatorProfile(FIXED_NOW);
  assert.equal(empty.schemaVersion, CREATOR_PROFILE_SCHEMA_VERSION);
  assert.equal(empty.updatedAt, FIXED_NOW.toISOString());
  assert.equal(empty.voice.colloquialLevel, 3);
  assert.equal(empty.tabooGuardrails.requireAigcDisclosure, true);
  assert.equal(isCreatorProfileConfigured(empty), false);
  assert.equal(renderCreatorProfileSection(empty), null);
  const digest = summarizeCreatorProfile(empty);
  assert.deepEqual(digest, {
    configured: false,
    creatorName: "",
    niche: "",
    primaryPlatforms: [],
    pillarNames: [],
    bannedWordsCount: 0,
  });
});

test("creator profile: normalize clamps bad values and resolves platform aliases", () => {
  const normalized = normalizeCreatorProfile({
    identity: { creatorName: "  林深  ", niche: "AI", credibilityProofs: ["10 年一线"] },
    audience: { sophistication: "expert", corePainPoints: ["p1", "p1", "p2"] },
    voice: { colloquialLevel: 9, perspective: "editorial-third", sentenceRhythm: "nope" },
    tabooGuardrails: { complianceProfile: "crypto", requireAigcDisclosure: false },
    platformStrategy: { primaryPlatforms: ["小红书", "xhs", "未知平台", "公众号"] },
  });
  assert.equal(normalized.identity.creatorName, "林深");
  assert.equal(normalized.audience.sophistication, "mixed");
  assert.deepEqual(normalized.audience.corePainPoints, ["p1", "p2"]);
  assert.equal(normalized.voice.colloquialLevel, 5);
  assert.equal(normalized.voice.perspective, "editorial-third");
  assert.equal(normalized.voice.sentenceRhythm, "mixed-asymmetrical");
  assert.equal(normalized.tabooGuardrails.complianceProfile, "general");
  assert.equal(normalized.tabooGuardrails.requireAigcDisclosure, false);
  assert.deepEqual(normalized.platformStrategy.primaryPlatforms, ["xiaohongshu", "wechat-mp"]);
});

test("creator profile: write/read roundtrip honors custom storage keys", async () => {
  const storage = new MemoryStorageDriver();
  const profile = sampleProfile();
  await writeCreatorProfile(storage, profile);
  const restored = await readCreatorProfile(storage);
  assert.equal(restored?.identity.creatorName, "林深");
  assert.deepEqual(restored?.platformStrategy.primaryPlatforms, ["xiaohongshu", "wechat-mp"]);
  assert.deepEqual(restored?.tabooGuardrails.bannedWords, ["赋能", "闭环"]);
  assert.equal(await readCreatorProfile(storage, "alt/PROFILE.json"), null);

  await writeCreatorProfile(storage, profile, "alt/PROFILE.json");
  const alt = await readCreatorProfile(storage, "alt/PROFILE.json");
  assert.equal(alt?.identity.creatorName, "林深");
  assert.equal(await storage.exists(CREATOR_PROFILE_KEY), true);
});

test("creator profile: merge patch preserves untouched fields", () => {
  const base = sampleProfile();
  const merged = mergeCreatorProfilePatch(base, {
    identity: { creatorName: "新名字" },
    tabooGuardrails: { bannedWords: ["抓手"] },
  }, new Date("2026-06-16T00:00:00.000Z"));
  assert.equal(merged.identity.creatorName, "新名字");
  assert.equal(merged.identity.niche, base.identity.niche);
  assert.deepEqual(merged.tabooGuardrails.bannedWords, ["抓手"]);
  assert.equal(merged.tabooGuardrails.complianceProfile, "finance");
  assert.equal(merged.updatedAt, "2026-06-16T00:00:00.000Z");
});

test("creator profile: rendered section respects the char budget", () => {
  const full = renderCreatorProfileSection(sampleProfile(), 1200);
  assert.ok(full);
  assert.ok(full.includes("林深"));
  assert.ok(full.includes("AI 效率工具实测"));
  assert.ok(full.includes("目标读者"));
  assert.ok(full.includes("禁用词：赋能、闭环"));
  assert.ok(full.includes("金融财经"));
  assert.ok(full.length <= 1200);

  const tight = renderCreatorProfileSection(sampleProfile(), 40);
  assert.ok(tight);
  assert.ok(tight.length <= 40);
  assert.ok(tight.endsWith("…"));
});

test("platform rules: resolvePlatformIds handles Chinese and English aliases", () => {
  assert.deepEqual(resolvePlatformIds(["小红书", "xhs", "redbook"]), ["xiaohongshu"]);
  assert.deepEqual(resolvePlatformIds("公众号,wechat-mp,weixin"), ["wechat-mp"]);
  assert.deepEqual(resolvePlatformIds(["知乎", "zhihu"]), ["zhihu"]);
  assert.deepEqual(resolvePlatformIds(["抖音", "douyin"]), ["douyin"]);
  assert.deepEqual(resolvePlatformIds(["视频号", "shipinhao"]), ["wechat-channels"]);
  assert.deepEqual(resolvePlatformIds(["少数派", "sspai"]), ["sspai"]);
  assert.deepEqual(resolvePlatformIds(["x", "twitter"]), ["x"]);
  assert.deepEqual(resolvePlatformIds(["不存在"]), []);
  assert.deepEqual(
    resolvePlatformIds("小红书/公众号|抖音"),
    ["xiaohongshu", "wechat-mp", "douyin"],
  );
  assert.ok(PLATFORM_EDITORIAL_RULES.xiaohongshu.titleRange.includes("≤20"));
  for (const id of EDITORIAL_PLATFORMS) {
    assert.ok(PLATFORM_EDITORIAL_RULES[id].complianceRedlines.length > 0, `${id} has redlines`);
  }
});

test("platform rules: selectPlatformRulesForTurn orders by priority and caps", () => {
  const ordered = selectPlatformRulesForTurn({
    explicitPlatform: "小红书",
    promptText: "再给我一版抖音口播脚本",
    draftScheduledPlatforms: ["wechat-mp"],
    primaryPlatforms: ["zhihu"],
    maxPlatforms: 2,
  });
  assert.deepEqual(ordered.map((rule) => rule.id), ["xiaohongshu", "douyin"]);

  const capped = selectPlatformRulesForTurn({
    explicitPlatform: "小红书",
    promptText: "抖音",
    draftScheduledPlatforms: ["wechat-mp"],
    maxPlatforms: 99,
  });
  assert.deepEqual(capped.map((rule) => rule.id), ["xiaohongshu", "douyin", "wechat-mp"]);

  assert.deepEqual(selectPlatformRulesForTurn({}), []);
});

test("platform rules: rendered prompt respects maxChars and anti-slop lists exist", () => {
  const rules = selectPlatformRulesForTurn({ explicitPlatform: "xiaohongshu" });
  const full = renderPlatformRulesPrompt(rules, 1100);
  assert.ok(full.includes("## 目标平台编辑规范与合规红线"));
  assert.ok(full.includes("小红书"));
  const tight = renderPlatformRulesPrompt(rules, 50);
  assert.ok(tight.length <= 50);
  assert.ok(tight.endsWith("…"));

  assert.ok(ANTI_AI_SLOP_BANNED_PHRASES.includes("赋能"));
  assert.ok(ANTI_AI_SLOP_BANNED_PHRASES.includes("闭环"));
  assert.ok(ANTI_AI_SLOP_RULES.length >= 5);
  assert.ok(ANTI_AI_SLOP_RULES.some((rule) => rule.includes("三段式")));
});

test("harness prompt: 8 layers assemble in order with profile + platform scope", () => {
  const prompt = buildHarnessSystemPrompt({
    now: FIXED_NOW,
    activeTab: "workshop",
    selectedDraft: { id: "draft_9", title: "实测草稿", wordCount: 860, excerpt: "第一段实测结论。" },
    styleMarkdown: "语气克制，结论先行。",
    cliAvailable: true,
    multimodalAvailable: true,
    creatorProfile: sampleProfile(),
    targetPlatform: "xiaohongshu",
    userMessage: "帮我写一篇小红书笔记",
    workspaceSummary: {
      goals: { todayWords: 300, dailyTarget: 1200, streak: 3 },
      recentDrafts: [{ id: "draft_9", title: "实测草稿", words: 860 }],
      activeLlm: { name: "DeepSeek", model: "deepseek-chat" },
    },
  });
  const markers = [
    "## 输出质量与排版规范",
    "### 反 AI 腔写作铁律",
    "## 创作者档案与人设红线",
    "## 目标平台编辑规范与合规红线",
    "## 内置多模态视觉与短视频生成工具",
    "## 内置 `mediadesk_cli` 自动化能力",
    "## 当前工作区上下文",
    "## 实时工作区快照",
    "## 创作者个人文风指南",
    "## 交付前自检",
  ];
  let last = -1;
  for (const marker of markers) {
    const index = prompt.indexOf(marker);
    assert.ok(index > last, `expected ${marker} after previous layer`);
    last = index;
  }
  assert.ok(prompt.includes("林深"));
  assert.ok(prompt.includes("只用一手实测替代空谈"));
  assert.ok(prompt.includes("### 小红书（`xiaohongshu`）"));
  assert.ok(prompt.includes("### 抖音") === false);
  assert.ok(prompt.includes("draft_9"));
  assert.ok(prompt.includes("300/1200 字"));
  assert.ok(prompt.includes("DeepSeek · deepseek-chat"));
  assert.ok(prompt.includes("禁用词：赋能、闭环"));
});

test("harness prompt: analytics, media library and multimodal hints render live data", () => {
  const empty = buildHarnessSystemPrompt({
    workspaceSummary: { analytics: { totalRecords: 0, topPosts: [], bestBuckets: [] } },
  });
  assert.ok(empty.includes("尚无历史发布数据记录"));

  const rich = buildHarnessSystemPrompt({
    workspaceSummary: {
      activeLlm: null,
      analytics: {
        totalRecords: 12,
        topPosts: [{
          title: "爆款实测样本", platform: "xiaohongshu", engagementRatePct: 12.34,
          views: 10000, likes: 800, saves: 300, comments: 60,
        }],
        bestBuckets: [{
          platform: "xiaohongshu", slotLabel: "周三 21:00", medianEngagementRatePct: 9.5, sampleCount: 8,
        }],
      },
      mediaLibrary: {
        totalCount: 4,
        topFolders: [{ name: "封面", count: 3 }],
        topTags: ["配图", "小红书"],
        recentAssets: [{ fileName: "cover.png", dimensions: "1080x1440", ref: "asset-1", hasAlt: true }],
      },
      multimodalHints: {
        localCardsReady: true,
        localCoverReady: true,
        storyboardReady: false,
        aiImageReady: true,
        aiImageProviderLabel: "Gemini",
        activeLlmSupportsVision: true,
      },
    },
  });
  assert.ok(rich.includes("爆款实测样本"));
  assert.ok(rich.includes("12.3%"));
  assert.ok(rich.includes("周三 21:00(中位 9.5%)"));
  assert.ok(rich.includes("本地素材库：共 4 项"));
  assert.ok(rich.includes("封面(3)"));
  assert.ok(rich.includes("配图"));
  assert.ok(rich.includes("3:4卡片"));
  assert.ok(rich.includes("AI 生图就绪(Gemini)"));
  assert.ok(rich.includes("当前模型支持识图"));
  assert.ok(rich.includes("当前模型：尚未配置"));
});

test("harness prompt: profile tightens STYLE.md to 800 chars; legacy callers unchanged", () => {
  const longStyle = "风".repeat(2000);
  const withProfile = buildHarnessSystemPrompt({ styleMarkdown: longStyle, creatorProfile: sampleProfile() });
  assert.ok(withProfile.includes(`${"风".repeat(799)}…`));
  assert.ok(!withProfile.includes("风".repeat(800)));

  const legacy = buildHarnessSystemPrompt({ styleMarkdown: longStyle });
  assert.ok(legacy.includes(`${"风".repeat(1399)}…`));
  assert.ok(!legacy.includes("风".repeat(1400)));

  const minimal = buildHarnessSystemPrompt({});
  assert.ok(minimal.includes("## 交付前自检"));
  assert.ok(!minimal.includes("## 实时工作区快照"));
  assert.ok(!minimal.includes("## 创作者档案与人设红线"));
  assert.ok(!minimal.includes("## 内置多模态视觉与短视频生成工具"));
  assert.ok(!minimal.includes("## 当前工作区上下文"));
});

test("CLI profile: get on empty profile reports unconfigured", async () => {
  const host = makeHost();
  const result = await runMediaDeskCli("profile get", host);
  assert.equal(result.ok, true);
  const data = result.data as { configured: boolean; profile: CreatorProfile };
  assert.equal(data.configured, false);
  assert.equal(data.profile.identity.creatorName, "");
  assert.equal(result.message, undefined);
});

test("CLI profile: set persists identity, platforms, tone and banned words", async () => {
  const host = makeHost();
  const command = [
    "profile set",
    '--name "林深"',
    '--niche "AI 效率工具实测"',
    '--positioning "只用一手实测替代空谈"',
    '--audience "想用 AI 提效的产品经理"',
    '--pain-points "工具太多不会选，买了会员吃灰"',
    '--platforms "小红书,xhs,公众号"',
    '--tone "少数派,晚点 LatePost"',
    '--banned-words "赋能,闭环"',
    '--compliance finance',
    '--add-pillar "实测拆解:40:每期一个可复现步骤"',
  ].join(" ");
  const result = await runMediaDeskCli(command, host);
  assert.equal(result.ok, true, result.error?.message);
  assert.equal(result.mutated, true);
  const saved = (result.data as { profile: CreatorProfile }).profile;
  assert.equal(saved.identity.creatorName, "林深");
  assert.equal(saved.identity.positioning, "只用一手实测替代空谈");
  assert.deepEqual(saved.audience.corePainPoints, ["工具太多不会选", "买了会员吃灰"]);
  assert.deepEqual(saved.platformStrategy.primaryPlatforms, ["xiaohongshu", "wechat-mp"]);
  assert.deepEqual(saved.voice.comparativeAnchors, ["少数派", "晚点 LatePost"]);
  assert.deepEqual(saved.tabooGuardrails.bannedWords, ["赋能", "闭环"]);
  assert.equal(saved.tabooGuardrails.complianceProfile, "finance");
  assert.equal(saved.contentPillars.length, 1);
  assert.equal(saved.contentPillars[0]?.weightPct, 40);

  const fetched = await runMediaDeskCli("profile get --section identity", host);
  const identity = (fetched.data as { value: { creatorName: string } }).value;
  assert.equal(identity.creatorName, "林深");
  assert.equal((fetched.data as { configured: boolean }).configured, true);
});

test("CLI profile: --json accepts objects and rejects malformed input", async () => {
  const host = makeHost();
  const ok = await runMediaDeskCli(
    `profile set --json '{"identity":{"creatorName":"JSON 林"},"tabooGuardrails":{"complianceProfile":"finance"}}'`,
    host,
  );
  assert.equal(ok.ok, true, ok.error?.message);
  const saved = (ok.data as { profile: CreatorProfile }).profile;
  assert.equal(saved.identity.creatorName, "JSON 林");
  assert.equal(saved.tabooGuardrails.complianceProfile, "finance");

  const broken = await runMediaDeskCli('profile set --json "{oops"', host);
  assert.equal(broken.ok, false);
  assert.equal(broken.error?.code, "INVALID_ARGS");

  const empty = await runMediaDeskCli("profile set", host);
  assert.equal(empty.ok, false);
  assert.equal(empty.error?.code, "INVALID_ARGS");

  const unknown = await runMediaDeskCli("profile nope", host);
  assert.equal(unknown.ok, false);
  assert.equal(unknown.error?.code, "UNKNOWN_SUBCOMMAND");

  const badCompliance = await runMediaDeskCli("profile set --compliance crypto", host);
  assert.equal(badCompliance.ok, false);
  assert.equal(badCompliance.error?.code, "INVALID_ARGS");
});

test("CLI profile: reset clears the profile and Draft-First blocks publishing", async () => {
  const host = makeHost();
  await runMediaDeskCli('profile set --name "林深"', host);
  const reset = await runMediaDeskCli("profile reset", host);
  assert.equal(reset.ok, true);
  assert.equal((reset.data as { configured: boolean }).configured, false);
  assert.equal((reset.data as { profile: CreatorProfile }).profile.identity.creatorName, "");

  for (const command of ["publish", "auto-publish"]) {
    const refused = await runMediaDeskCli(`${command} now`, host);
    assert.equal(refused.ok, false);
    assert.equal(refused.error?.code, "DRAFT_FIRST_VIOLATION");
  }
});

test("CLI help advertises the profile command family", async () => {
  const host = makeHost();
  const help = await runMediaDeskCli("help", host);
  assert.equal(help.ok, true);
  assert.ok(typeof help.message === "string" && help.message.includes("mediadesk profile get | set | reset"));
});

test("playbooks: all 17 resolve by id and by tab", () => {
  assert.equal(CREATOR_PLAYBOOKS.length, 17);
  const ids = new Set(CREATOR_PLAYBOOKS.map((playbook) => playbook.id));
  assert.equal(ids.size, 17);
  for (const playbook of CREATOR_PLAYBOOKS) {
    assert.equal(findPlaybookById(playbook.id)?.id, playbook.id);
    assert.ok(playbook.label.length > 0);
    assert.ok(playbook.instruction.length > 60);
    assert.ok(getPlaybooksForTab(playbook.tab).some((item) => item.id === playbook.id));
  }
  assert.equal(getPlaybooksForTab("workshop").length, 8);
  assert.equal(getPlaybooksForTab("today").length, 5);
  assert.equal(getPlaybooksForTab("schedule").length, 2);
  assert.equal(getPlaybooksForTab("accounts").length, 2);
  assert.ok(findPlaybookById("repurpose-multiplatform"));
  assert.ok(findPlaybookById("make-visual-cards"));
  assert.ok(findPlaybookById("opponent-scorecard"));
  assert.ok(findPlaybookById("funnel-diagnosis"));
  assert.ok(findPlaybookById("polish-7day-10x"));
  assert.ok(findPlaybookById("consult-poster"));
  assert.equal(findPlaybookById("missing"), undefined);
});
