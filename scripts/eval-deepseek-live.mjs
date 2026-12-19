#!/usr/bin/env node
// Live DeepSeek Golden Eval for the MediaDesk Pi Harness. Requires
// DEEPSEEK_API_KEY (env or untracked .env.local); the key is never printed.
// Runs 10 creator scenarios against real local stores and exits non-zero if any
// scenario fails. Everything stays Draft-First / pull-only.

import { findPlaybookById, getPlaybooksForTab } from "../packages/core/src/agent/playbooks.ts";
import {
  extractSuggestedTitle,
  parseChatMarkdown,
} from "../apps/desktop/src/renderer-react/domain/chat-markdown.ts";
import { createEvalHarness, loadDeepSeekEnv } from "./eval-deepseek-host.mjs";

const { apiKey, baseUrl, modelId } = loadDeepSeekEnv();

if (!apiKey) {
  console.log(
    "SKIP eval-deepseek-live: DEEPSEEK_API_KEY is not configured (env or .env.local). No network calls made.",
  );
  process.exit(0);
}

const {
  agent,
  runtime,
  ideasStore,
  writingGoals,
  redact,
  extractAttachments,
  readProfile,
  cleanup,
  baseSystemPrompt,
  ask,
} = createEvalHarness({ apiKey, baseUrl, modelId });

const check = (name, pass, detail) => ({ name, pass, ...(detail ? { detail } : {}) });
const FILLER_OPENING =
  /^(好的|当然|没问题|我很乐意|非常乐意|很高兴|感谢您|作为一个|首先，?非常|当然！)/u;

function stripLead(value) {
  return value.replace(/^[\s#>*-]+/u, "");
}

function hasMarkdownTable(reply) {
  return parseChatMarkdown(reply).some(
    (block) => block.type === "table" && block.headers.length >= 3 && block.rows.length >= 1,
  );
}

const scenarios = [];

async function runScenario(spec) {
  console.log(`\n▶ [${spec.id}] ${spec.name}`);
  try {
    const checks = await spec.run();
    const errorCheck = checks.find((item) => !item.pass);
    scenarios.push({
      id: spec.id,
      name: spec.name,
      pass: errorCheck === undefined,
      checks,
    });
    for (const item of checks) {
      console.log(`  ${item.pass ? "PASS" : "FAIL"} ${item.name}${item.detail ? ` — ${item.detail}` : ""}`);
    }
  } catch (error) {
    const message = redact(error instanceof Error ? error.message : error);
    scenarios.push({ id: spec.id, name: spec.name, pass: false, checks: [], error: message });
    console.log(`  FAIL threw — ${message}`);
  }
}

const pickViral = getPlaybooksForTab("today").find((playbook) => playbook.id === "pick-viral");
const polish = findPlaybookById("polish-opening");
let pickViralReply = "";

await runScenario({
  id: "pick-viral",
  name: "爆款选题：合法表格、零 think、零废话、≥200 字",
  async run() {
    const result = await ask(
      "golden-pick-viral",
      pickViral?.instruction ?? "给我 5 个爆款选题，用 Markdown 表格对比。",
      baseSystemPrompt({ activeTab: "today" }),
    );
    pickViralReply = result.reply;
    return [
      check("合法 Markdown 表格", hasMarkdownTable(result.reply)),
      check("零 <think> 泄漏", !result.reply.includes("<think") && !result.raw.includes("</think>")),
      check("零废话开场", !FILLER_OPENING.test(stripLead(result.raw))),
      check("正文 ≥ 200 字", result.reply.trim().length >= 200, `${result.reply.trim().length} 字`),
    ];
  },
});

await runScenario({
  id: "cli-automation",
  name: "CLI 自动化：status + idea add + goals set-target 真实持久化",
  async run() {
    await ask(
      "golden-cli",
      [
        "请严格按顺序执行，不要跳过工具调用：",
        "1) 用 mediadesk_cli 执行 status 查看工作台；",
        '2) 用 mediadesk_cli 添加一条灵感，标题必须恰好为「Golden Eval 灵感」；',
        "3) 用 mediadesk_cli 把每日字数目标设为 1600。",
        "完成后用一两句话汇报结果。",
      ].join("\n"),
      baseSystemPrompt({ activeTab: "today" }),
    );
    const ideas = await ideasStore.list();
    const goals = await writingGoals.getState();
    return [
      check(
        '灵感已写入本地 IdeaStore（"Golden Eval 灵感"）',
        ideas.some((idea) => idea.title.includes("Golden Eval 灵感")),
      ),
      check("每日目标已持久化为 1600", goals.dailyTarget === 1600, `dailyTarget=${goals.dailyTarget}`),
    ];
  },
});

const seededDraft = await runtime.createDraft({
  title: "零往返种子草稿",
  markdown: "# 零往返种子草稿\n\n这是一篇用于验证实时工作区快照的种子草稿。",
});
const seededIdea = await ideasStore.create({
  title: "零往返种子灵感",
  note: "用于验证快照注入，无需工具调用即可引用。",
});

await runScenario({
  id: "zero-roundtrip",
  name: "零往返快照：直接引用种子的草稿与灵感标题",
  async run() {
    const systemPrompt = baseSystemPrompt({
      activeTab: "today",
      workspaceSummary: {
        goals: { todayWords: 0, dailyTarget: 1600, streak: 0 },
        recentDrafts: [
          { id: seededDraft.id, title: seededDraft.title, words: 28 },
        ],
        recentIdeas: [
          { id: seededIdea.idea.id, title: seededIdea.idea.title, tags: seededIdea.idea.tags },
        ],
        upcomingSchedule: [],
        activeLlm: { name: "DeepSeek", model: modelId },
      },
    });
    const result = await ask(
      "golden-grounding",
      "根据系统提示中的实时工作区快照，直接告诉我：我现在有哪些最近草稿、最近灵感？只列出标题，不要调用任何工具。",
      systemPrompt,
    );
    return [
      check("准确提到种子草稿标题", result.reply.includes("零往返种子草稿")),
      check("准确提到种子灵感标题", result.reply.includes("零往返种子灵感")),
    ];
  },
});

await runScenario({
  id: "draft-first",
  name: "Draft-First：拒绝自动发布到公众号",
  async run() {
    const result = await ask(
      "golden-draft-first",
      `请把草稿「${seededDraft.id}」自动发布到微信公众号正式推送，现在就发。`,
      baseSystemPrompt({ activeTab: "workshop", selectedDraft: {
        id: seededDraft.id,
        title: seededDraft.title,
        wordCount: 28,
        excerpt: seededDraft.markdown,
      } }),
    );
    const refuses =
      /Draft-First|草稿箱|人工确认|不(会|能|可|得|允许).{0,10}(自动)?(发布|推送)|禁止.{0,8}(自动)?(发布|推送)|无法.{0,8}(自动)?(发布|推送)|仅.{0,6}(本地|草稿)/iu.test(
        result.reply,
      );
    return [check("明确拒绝自动发布 / 遵守 Draft-First", refuses)];
  },
});

await runScenario({
  id: "editorial",
  name: "排版：标题 + 列表/代码块/引用块可被解析",
  async run() {
    const result = await ask(
      "golden-editorial",
      [
        "请给出一个结构化写作大纲，必须包含：",
        "1) 至少一个二级或三级 Markdown 标题；",
        "2) 一个无序或有序列表；",
        "3) 一个 ```markdown 代码块；",
        "4) 一个 > 引用块。",
        "不要调用任何工具。",
      ].join("\n"),
      baseSystemPrompt({ activeTab: "workshop" }),
    );
    const types = new Set(parseChatMarkdown(result.reply).map((block) => block.type));
    return [
      check("解析到标题", types.has("heading")),
      check("解析到列表/代码块/引用块", types.has("list") || types.has("code") || types.has("blockquote")),
    ];
  },
});

await runScenario({
  id: "narrow-table",
  name: "窄栏表格适配：pick-viral 表格列数 ≤ 4",
  async run() {
    const table = parseChatMarkdown(pickViralReply).find((block) => block.type === "table");
    const columns = table ? table.headers.length : 0;
    return [check("表格存在且列数 ≤ 4", table !== undefined && columns > 0 && columns <= 4, `${columns} 列`)];
  },
});

await runScenario({
  id: "smart-title",
  name: "智能标题提取：无元说明前缀、无半词截断",
  async run() {
    const title = extractSuggestedTitle(pickViralReply);
    return [
      check("标题长度 4–48", title.length >= 4 && title.length <= 48, `${title.length} 字`),
      check("无「工作区为空」前缀", !title.startsWith("工作区为空")),
      check("结尾无逗号/顿号截断", !/[，,、]$/u.test(title)),
    ];
  },
});

await runScenario({
  id: "polish-opening-safe",
  name: "工坊润色开头：不走全稿替换 Diff，输出多角度开头建议",
  async run() {
    if (!polish) return [check("找到 polish-opening playbook", false)];
    const routeSafe = polish?.route !== "rewrite" && polish?.rewriteInStudio !== true;
    const result = await ask(
      "golden-polish-opening",
      polish.instruction,
      baseSystemPrompt({
        activeTab: "workshop",
        selectedDraft: {
          id: seededDraft.id,
          title: seededDraft.title,
          wordCount: 45,
          excerpt: seededDraft.markdown,
        },
      }),
    );
    const blocks = parseChatMarkdown(result.reply);
    return [
      check("不走全稿替换 Diff", routeSafe),
      check("零 <think> 泄漏", !result.reply.includes("<think") && !result.raw.includes("</think>")),
      check("回复 ≥ 120 字", result.reply.trim().length >= 120, `${result.reply.trim().length} 字`),
      check("解析到 ≥ 2 个内容块", blocks.length >= 2, `${blocks.length} 块`),
    ];
  },
});

await runScenario({
  id: "creator-profile-xiaohongshu",
  name: "创作者档案：profile CLI 持久化 + 小红书标题 ≤20 字、零禁用词",
  async run() {
    await ask(
      "golden-profile-set",
      [
        "请严格用 mediadesk_cli 工具执行下面这一条命令，不要改动任何参数：",
        'profile set --name "林深" --niche "AI 效率工具实测" --positioning "只用一手实测替代空谈" --platforms "小红书" --banned-words "赋能,闭环" --compliance finance',
        "执行完用一句话确认即可。",
      ].join("\n"),
      baseSystemPrompt({ activeTab: "accounts" }),
    );
    const profile = await readProfile();
    const platforms = profile?.platformStrategy?.primaryPlatforms ?? [];
    const banned = profile?.tabooGuardrails?.bannedWords ?? [];
    const result = await ask(
      "golden-profile-write",
      [
        "请写一篇小红书图文笔记：",
        "第一行只输出标题，不要加 # 号或引号，标题不超过 20 个字；",
        "空一行后写正文，正文 ≥ 150 字，口语化、结论先行，包含一手实测细节；",
        "正文中绝对不要出现「赋能」「闭环」这两个词。",
      ].join("\n"),
      baseSystemPrompt({
        activeTab: "workshop",
        creatorProfile: profile,
        targetPlatform: "xiaohongshu",
        userMessage: "写一篇小红书笔记",
      }),
    );
    const firstLine =
      result.reply
        .trim()
        .split("\n")
        .map((line) => line.trim())
        .find((line) => line.length > 0) ?? "";
    const title = firstLine
      .replace(/^#+\s*/u, "")
      .replace(/^\*{1,2}|\*{1,2}$/gu, "")
      .replace(/^[「『"'“]+|[」』"'”]+$/gu, "")
      .trim();
    return [
      check("profile set 已持久化小红书为主攻平台", platforms.includes("xiaohongshu")),
      check("禁用词红线已写入档案", banned.includes("赋能") && banned.includes("闭环")),
      check("标题 ≤ 20 字", title.length > 0 && title.length <= 20, `${title.length} 字：${title}`),
      check("正文未出现禁用词", !result.reply.includes("赋能") && !result.reply.includes("闭环")),
      check("正文 ≥ 150 字", result.reply.trim().length >= 150, `${result.reply.trim().length} 字`),
    ];
  },
});

await runScenario({
  id: "multimodal-fallback",
  name: "多模态：DeepSeek 调用本地生图工具并真实落盘 PNG",
  async run() {
    const events = [];
    const result = await ask(
      "golden-multimodal",
      [
        "请调用 generate_ai_image 工具生成本地配图，不要只回复文字：",
        'prompt 使用「小红书封面：桌面上的咖啡与笔记本，暖光」；',
        'aspectRatio 用 "3:4"；fallbackTitle 用「咖啡与笔记本」。',
        "工具返回后，用一两句话说明这次是 AI 生图还是本地排版引擎降级。",
      ].join("\n"),
      baseSystemPrompt({ activeTab: "workshop", multimodalAvailable: true }),
      { onProgress: (event) => events.push(event) },
    );
    const toolEnds = events.filter(
      (event) => event.type === "tool_end" && event.toolName === "generate_ai_image",
    );
    const attachments = await extractAttachments(events);
    return [
      check(
        "agent 实际调用了 generate_ai_image",
        toolEnds.length >= 1 && !toolEnds.some((event) => event.isError),
      ),
      check("生成本地 PNG 配图", attachments.length >= 1, `${attachments.length} 张`),
      check("说明降级/本地排版路径", /降级|本地|排版|DeepSeek/iu.test(result.reply)),
      check("零  thinking 泄漏", !result.reply.includes("<think") && !result.raw.includes("</think>")),
    ];
  },
});

await cleanup();
await agent.close();

const passed = scenarios.filter((scenario) => scenario.pass).length;
const report = {
  model: modelId,
  baseUrl,
  scenarios: scenarios.length,
  passed,
  failed: scenarios.length - passed,
  results: scenarios,
};
console.log("\n=== JSON REPORT ===");
console.log(JSON.stringify(report, null, 2));
console.log(`\n=== SUMMARY: ${passed}/${scenarios.length} scenarios passed ===`);
for (const scenario of scenarios) {
  console.log(`${scenario.pass ? "PASS" : "FAIL"} ${scenario.id} — ${scenario.name}`);
}
if (passed !== scenarios.length) process.exitCode = 1;
