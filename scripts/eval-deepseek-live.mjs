#!/usr/bin/env node
// Live DeepSeek Golden Eval for the MediaDesk Pi Harness. Requires
// DEEPSEEK_API_KEY (env or untracked .env.local); the key is never printed.
// Runs 5 creator scenarios against real local stores and exits non-zero if any
// scenario fails. Everything stays Draft-First / pull-only.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { MediaDeskRuntime } from "../packages/core/src/facade/media-desk-runtime.ts";
import { MemoryStorageDriver } from "../packages/core/src/storage/storage-driver.ts";
import { WritingGoalsStore } from "../packages/core/src/goals/index.ts";
import { IdeaStore } from "../packages/core/src/ideas/index.ts";
import { ScheduleQueueStore, ScheduleStore } from "../packages/core/src/schedule/index.ts";
import {
  createMediaDeskTools,
  searchDraftsInStorage,
} from "../packages/core/src/agent/mediadesk-tools.ts";
import { createMediaDeskCliTool } from "../packages/core/src/agent/mediadesk-cli-tool.ts";
import { PiAgentRuntime } from "../packages/core/src/agent/pi-agent-runtime.ts";
import { resolvePiModel } from "../packages/core/src/agent/pi-model.ts";
import { buildHarnessSystemPrompt } from "../packages/core/src/agent/harness-prompt.ts";
import { normalizeAssistantReply } from "../packages/core/src/agent/output-normalizer.ts";
import { getPlaybooksForTab } from "../packages/core/src/agent/playbooks.ts";
import { LLM_PROVIDER_PRESETS } from "../packages/core/src/llm/index.ts";
import { parseChatMarkdown } from "../apps/desktop/src/renderer-react/domain/chat-markdown.ts";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const STYLE_KEY = "style/STYLE.md";

function loadEnvLocal() {
  const file = path.join(ROOT, ".env.local");
  if (!fs.existsSync(file)) return;
  for (const raw of fs.readFileSync(file, "utf8").split("\n")) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (!(key in process.env)) process.env[key] = value;
  }
}

loadEnvLocal();

const apiKey = (process.env.DEEPSEEK_API_KEY ?? "").trim();
const baseUrl = (process.env.DEEPSEEK_BASE_URL ?? "https://api.deepseek.com").trim();
const modelId = (process.env.DEEPSEEK_MODEL ?? "deepseek-chat").trim();

if (!apiKey) {
  console.log(
    "SKIP eval-deepseek-live: DEEPSEEK_API_KEY is not configured (env or .env.local). No network calls made.",
  );
  process.exit(0);
}

const redact = (value) => String(value).split(apiKey).join("[REDACTED]");
const now = () => new Date();
const storage = new MemoryStorageDriver();
const writingGoals = new WritingGoalsStore({ storage, now, timeZone: "UTC" });
const runtime = new MediaDeskRuntime({ storage, now, writingGoals });
const scheduleStore = new ScheduleStore(storage, { now });
const scheduleQueue = new ScheduleQueueStore({ storage, scheduleStore, now });
const ideasStore = new IdeaStore({
  storage,
  now,
  createDraft: async ({ title, markdown }) => {
    const created = await runtime.createDraft({ title, markdown });
    return { id: created.id };
  },
  queueNextSlot: async ({ draftId, platform }) => {
    const slot = (await scheduleQueue.preview(platform, 1))[0];
    const item = await scheduleStore.create({
      draftId,
      platform,
      plannedAt: slot?.plannedAt ?? new Date().toISOString(),
    });
    return { item };
  },
});

const nowIso = now().toISOString();
const provider = {
  id: "deepseek-live",
  presetId: "deepseek",
  name: "DeepSeek",
  category: "official",
  apiFormat: "openai-completions",
  baseUrl,
  endpoints: [baseUrl],
  model: modelId,
  models: [modelId],
  temperature: 0.3,
  customHeaders: {},
  notes: "golden eval",
  hasApiKey: true,
  apiKeyPreview: "sk-***",
  isActive: true,
  sortOrder: 0,
  createdAt: nowIso,
  updatedAt: nowIso,
};
const llmState = { activeId: provider.id, providers: [provider] };
const llm = {
  listProviders: () => llmState,
  listPresets: () => LLM_PROVIDER_PRESETS,
  saveProvider: async () => ({ provider, state: llmState }),
  activateProvider: async () => llmState,
  deleteProvider: async () => null,
};
const cliHost = {
  runtime,
  storage,
  styleKey: STYLE_KEY,
  ideasStore,
  scheduleStore,
  scheduleQueue,
  writingGoals,
  now,
  llm,
};

async function listDraftSummaries() {
  return (await runtime.listDrafts()).map((draft) => ({
    id: draft.id,
    title: draft.title,
    status: draft.status,
    updatedAt: draft.updatedAt,
  }));
}

const toolHost = {
  listDrafts: listDraftSummaries,
  async getDraft(draftId) {
    const draft = (await runtime.listDrafts()).find((item) => item.id === draftId);
    if (!draft) return null;
    return {
      id: draft.id,
      title: draft.title,
      markdown: draft.markdown,
      status: draft.status,
      updatedAt: draft.updatedAt,
    };
  },
  async searchDrafts(query, limit) {
    return searchDraftsInStorage(storage, await listDraftSummaries(), query, limit);
  },
  async readStyle() {
    return (await storage.readText(STYLE_KEY)) ?? "";
  },
  async listSchedule() {
    return (await scheduleStore.list()).map((item) => ({
      id: item.id,
      draftId: item.draftId,
      platform: item.platform,
      plannedAt: item.plannedAt,
      status: item.status,
    }));
  },
  async suggestNextSlot(platform) {
    const slot = (await scheduleQueue.preview(platform, 1))[0];
    if (!slot) return null;
    return { plannedAt: slot.plannedAt, platform, timezone: slot.timezone };
  },
  async listMcpSources() {
    return [];
  },
  async pullMcpDocument() {
    throw new Error("MCP sources are not configured for golden eval");
  },
};

const resolution = resolvePiModel({ provider: "deepseek", baseUrl, model: modelId });
const tools = [...createMediaDeskTools(toolHost), createMediaDeskCliTool(cliHost)];
const agent = new PiAgentRuntime({
  storage,
  model: resolution.model,
  tools,
  systemPrompt: buildHarnessSystemPrompt({ cliAvailable: true }),
  getApiKey: () => apiKey,
});

function baseSystemPrompt(extra = {}) {
  return buildHarnessSystemPrompt({ now: now(), cliAvailable: true, ...extra });
}

async function ask(sessionId, message, systemPrompt) {
  const result = await agent.prompt(sessionId, message, { systemPrompt });
  const normalized = normalizeAssistantReply(result.reply);
  return { raw: result.reply, reply: normalized.reply };
}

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

await runScenario({
  id: "pick-viral",
  name: "爆款选题：合法表格、零 think、零废话、≥200 字",
  async run() {
    const result = await ask(
      "golden-pick-viral",
      pickViral?.instruction ?? "给我 5 个爆款选题，用 Markdown 表格对比。",
      baseSystemPrompt({ activeTab: "today" }),
    );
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
