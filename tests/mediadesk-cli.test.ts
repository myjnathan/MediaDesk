import assert from "node:assert/strict";
import test from "node:test";
import { createMediaDeskCliTool } from "../packages/core/src/agent/mediadesk-cli-tool.ts";
import {
  formatCliOutput,
  MEDIADESK_CLI_HELP,
  parseCliArgs,
  runMediaDeskCli,
  tokenizeCliCommand,
  type CliHost,
  type CliResult,
} from "../packages/core/src/cli/index.ts";
import { createCliHandlers } from "../apps/desktop/src/main/handlers-cli.ts";
import type { DesktopIpcDependencies } from "../apps/desktop/src/main/ipc-types.ts";
import { MediaDeskRuntime } from "../packages/core/src/facade/media-desk-runtime.ts";
import { WritingGoalsStore } from "../packages/core/src/goals/index.ts";
import { IdeaStore } from "../packages/core/src/ideas/index.ts";
import { LLM_PROVIDER_PRESETS, type LlmProviderView } from "../packages/core/src/llm/index.ts";
import { ScheduleQueueStore, ScheduleStore } from "../packages/core/src/schedule/index.ts";
import { MemoryStorageDriver } from "../packages/core/src/storage/storage-driver.ts";
import { normalizeTailRemoteStatus } from "../packages/core/src/tailremote/index.ts";

function buildTestHost(): CliHost {
  const now = () => new Date("2026-06-15T09:00:00.000Z");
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
        plannedAt: slot?.plannedAt ?? "2026-06-16T09:00:00.000Z",
      });
      return { item };
    },
  });

  const providers: LlmProviderView[] = [];
  let activeId: string | null = null;
  let directEnabled = false;

  return {
    runtime,
    storage,
    ideasStore,
    scheduleStore,
    scheduleQueue,
    writingGoals,
    now,
    llm: {
      listProviders: () => ({
        activeId,
        providers: providers.map((p) => ({ ...p, isActive: p.id === activeId })),
      }),
      listPresets: () => LLM_PROVIDER_PRESETS,
      saveProvider: async (input) => {
        const id = input.id ?? `prov_${providers.length + 1}`;
        const view: LlmProviderView = {
          id,
          presetId: input.presetId ?? "custom",
          name: input.name,
          category: "official",
          apiFormat: input.apiFormat ?? "openai-completions",
          baseUrl: input.baseUrl,
          endpoints: [input.baseUrl].filter(Boolean),
          model: input.model,
          models: [input.model].filter(Boolean),
          temperature: input.temperature ?? 0.5,
          customHeaders: {},
          notes: "",
          sortOrder: providers.length,
          createdAt: now().toISOString(),
          updatedAt: now().toISOString(),
          hasApiKey: Boolean(input.apiKey),
          apiKeyPreview: input.apiKey ? "sk-***" : "",
          isActive: Boolean(input.activate),
        };
        providers.push(view);
        if (input.activate || !activeId) activeId = id;
        return {
          provider: view,
          state: {
            activeId,
            providers: providers.map((p) => ({ ...p, isActive: p.id === activeId })),
          },
        };
      },
      activateProvider: async (id) => {
        if (!providers.some((p) => p.id === id)) return null;
        activeId = id;
        return {
          activeId,
          providers: providers.map((p) => ({ ...p, isActive: p.id === activeId })),
        };
      },
      deleteProvider: async (id) => {
        const idx = providers.findIndex((p) => p.id === id);
        if (idx < 0) return null;
        providers.splice(idx, 1);
        if (activeId === id) activeId = providers[0]?.id ?? null;
        return {
          activeId,
          providers: providers.map((p) => ({ ...p, isActive: p.id === activeId })),
        };
      },
    },
    remote: {
      getStatus: async () =>
        normalizeTailRemoteStatus(
          {
            running: true,
            version: "0.9.0",
            direct: { enabled: directEnabled },
          },
          { installed: true, binaryPath: "/usr/local/bin/tailremote" },
        ),
      setDirect: async (enabled) => {
        directEnabled = enabled;
        return { ok: true, enabled };
      },
      setDisplay: async () => ({ ok: true }),
    },
  };
}

test("tokenizeCliCommand & parseCliArgs handle quotes, prefixes, and flags", () => {
  const tokens = tokenizeCliCommand('mediadesk draft create --title "AI 写作指南" --markdown \'第一段正文\' --json');
  assert.deepEqual(tokens, [
    "draft",
    "create",
    "--title",
    "AI 写作指南",
    "--markdown",
    "第一段正文",
    "--json",
  ]);
  const parsed = parseCliArgs(tokens);
  assert.deepEqual(parsed.positionals, ["draft", "create"]);
  assert.equal(parsed.flags.title, "AI 写作指南");
  assert.equal(parsed.flags.markdown, "第一段正文");
  assert.equal(parsed.flags.json, true);

  const slashTokens = tokenizeCliCommand("/cli status");
  assert.deepEqual(slashTokens, ["status"]);
});

test("CLI enforces Draft-First by blocking publish commands", async () => {
  const host = buildTestHost();
  const topPublish = await runMediaDeskCli("publish --draft d1", host);
  assert.equal(topPublish.ok, false);
  assert.equal(topPublish.error?.code, "DRAFT_FIRST_VIOLATION");

  const draftPublish = await runMediaDeskCli("draft publish d1", host);
  assert.equal(draftPublish.ok, false);
  assert.equal(draftPublish.error?.code, "DRAFT_FIRST_VIOLATION");
});

test("CLI covers draft, idea, style, schedule, goals, llm, remote, status & help", async () => {
  const host = buildTestHost();

  const helpRes = await runMediaDeskCli("help", host);
  assert.equal(helpRes.ok, true);
  assert.ok(MEDIADESK_CLI_HELP.includes("mediadesk status"));
  assert.ok(formatCliOutput(helpRes, false).includes("MediaDesk CLI"));

  // Draft lifecycle
  const created = await runMediaDeskCli(
    'draft create --title "深度复盘：AI 工作流" --markdown "第一段核心观点。\n\n第二段方法论。"',
    host,
  );
  assert.equal(created.ok, true);
  assert.equal(created.mutated, true);
  const draftId = (created.data as { id: string }).id;
  assert.ok(draftId.startsWith("draft_"));

  const updated = await runMediaDeskCli(
    `draft update ${draftId} --title "深度复盘：2026 AI 创作工作流"`,
    host,
  );
  assert.equal(updated.ok, true);
  assert.equal((updated.data as { title: string }).title, "深度复盘：2026 AI 创作工作流");

  const checked = await runMediaDeskCli(`draft check ${draftId}`, host);
  assert.equal(checked.ok, true);

  const guardrail = await runMediaDeskCli(`draft guardrail ${draftId} --platform wechat-mp`, host);
  assert.equal(guardrail.ok, true);

  const titleScore = await runMediaDeskCli('draft title-score "3 个方法让你的内容效率提升 200%"', host);
  assert.equal(titleScore.ok, true);

  // Idea inbox
  const ideaAdded = await runMediaDeskCli('idea add --title "DeepSeek Harness 优化" --tags "AI,工程"', host);
  assert.equal(ideaAdded.ok, true);
  assert.equal(ideaAdded.mutated, true);
  const ideaId = (ideaAdded.data as { idea: { id: string } }).idea.id;

  const ideaConverted = await runMediaDeskCli(`idea convert ${ideaId}`, host);
  assert.equal(ideaConverted.ok, true);
  assert.equal(ideaConverted.mutated, true);

  // Style
  const styleSet = await runMediaDeskCli('style set --content "短句、结论先行、克制用词"', host);
  assert.equal(styleSet.ok, true);
  const styleGet = await runMediaDeskCli("style get", host);
  assert.equal((styleGet.data as { content: string }).content, "短句、结论先行、克制用词");

  // Schedule & Goals
  const sched = await runMediaDeskCli(
    `schedule create --draft ${draftId} --platform wechat-mp --at 2026-06-20T10:00:00.000Z`,
    host,
  );
  assert.equal(sched.ok, true);
  const schedId = (sched.data as { id: string }).id;
  const completed = await runMediaDeskCli(`schedule complete ${schedId}`, host);
  assert.equal(completed.ok, true);

  const goalTarget = await runMediaDeskCli("goals set-target --words 1800", host);
  assert.equal(goalTarget.ok, true);
  const goalSummary = await runMediaDeskCli("goals summary", host);
  assert.equal((goalSummary.data as { dailyTarget: number }).dailyTarget, 1800);

  // LLM providers & Remote
  const llmAdd = await runMediaDeskCli(
    'llm add --preset deepseek --api-key sk-test-123 --activate',
    host,
  );
  assert.equal(llmAdd.ok, true);
  const provId = (llmAdd.data as { id: string }).id;
  const llmList = await runMediaDeskCli("llm list", host);
  assert.equal((llmList.data as { activeId: string }).activeId, provId);

  const remoteDirect = await runMediaDeskCli("remote set-direct --enabled true", host);
  assert.equal(remoteDirect.ok, true);
  const remoteStatus = await runMediaDeskCli("remote status", host);
  assert.equal((remoteStatus.data as { direct: { enabled: boolean } }).direct.enabled, true);

  // Status & JSON formatting
  const status = await runMediaDeskCli("status", host);
  assert.equal(status.ok, true);
  const parsedJson = JSON.parse(formatCliOutput(status, true)) as {
    ok: boolean;
    data: { draftsCount: number; styleConfigured: boolean };
  };
  assert.equal(parsedJson.ok, true);
  assert.equal(parsedJson.data.draftsCount, 2);
  assert.equal(parsedJson.data.styleConfigured, true);

  // Embedded Pi Harness CLI tool
  const tool = createMediaDeskCliTool(host);
  const toolOut = await tool.execute("call-1", { command: "draft list" });
  assert.equal(toolOut.details.ok, true);
  assert.equal((toolOut.details.data as { total: number }).total, 2);
});

test("cli:exec IPC handler round-trips commands and refuses publish", async () => {
  const storage = new MemoryStorageDriver();
  const runtime = new MediaDeskRuntime({ storage });
  const deps = {
    vault: {
      getSecret: () => null,
      setSecret: () => undefined,
      flush: async () => {},
    },
    runtime,
    storage,
  } as unknown as DesktopIpcDependencies;
  const exec = createCliHandlers(deps)["cli:exec"];
  assert.equal(typeof exec, "function");

  const status = await exec!({ command: "status" });
  assert.equal(status.ok, true);
  const result = status.ok ? (status.data as CliResult) : null;
  assert.ok(result);
  assert.equal(result.ok, true);
  assert.equal((result.data as { draftsCount: number }).draftsCount, 0);

  const help = await exec!({ command: "mediadesk help" });
  assert.equal(help.ok, true);
  assert.equal((help.ok ? (help.data as CliResult) : null)?.ok, true);

  const publish = await exec!({ command: "publish --draft d1" });
  const refusal = publish.ok ? (publish.data as CliResult) : null;
  assert.equal(refusal?.ok, false);
  assert.equal(refusal?.error?.code, "DRAFT_FIRST_VIOLATION");

  assert.equal((await exec!({ command: "   " })).ok, false);
  assert.equal((await exec!(null)).ok, false);
  assert.equal((await exec!({ command: "x".repeat(4_001) })).ok, false);
});
