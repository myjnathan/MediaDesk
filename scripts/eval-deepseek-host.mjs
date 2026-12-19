// Local in-memory MediaDesk harness setup for scripts/eval-deepseek-live.mjs.
// Loads DEEPSEEK_* from env or gitignored .env.local without ever printing keys.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { MediaDeskRuntime } from "../packages/core/src/facade/media-desk-runtime.ts";
import { readCreatorProfile } from "../packages/core/src/agent/creator-profile.ts";
import { createMediaDeskMultimodalTools } from "../packages/core/src/agent/multimodal-tools.ts";
import {
  createAgentMultimodalHost,
  extractAgentAttachments,
} from "../apps/desktop/src/main/agent-multimodal-host.ts";
import { saveLlmProvider } from "../apps/desktop/src/main/llm-provider-store.ts";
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
import { LLM_PROVIDER_PRESETS } from "../packages/core/src/llm/index.ts";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const STYLE_KEY = "style/STYLE.md";

export function loadDeepSeekEnv() {
  const file = path.join(ROOT, ".env.local");
  if (fs.existsSync(file)) {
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
  return {
    apiKey: (process.env.DEEPSEEK_API_KEY ?? "").trim(),
    baseUrl: (process.env.DEEPSEEK_BASE_URL ?? "https://api.deepseek.com").trim(),
    modelId: (process.env.DEEPSEEK_MODEL ?? "deepseek-chat").trim(),
  };
}

export function createEvalHarness({ apiKey, baseUrl, modelId }) {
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

  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "mediadesk-eval-"));
  const vault = {
    secrets: new Map(),
    getSecret(key) {
      return this.secrets.get(key) ?? null;
    },
    setSecret(key, value) {
      this.secrets.set(key, value);
    },
    async flush() {},
  };
  saveLlmProvider(vault, {
    presetId: "deepseek",
    name: "DeepSeek",
    baseUrl,
    model: modelId,
    apiKey: "sk-test-deepseek",
    activate: true,
  }).catch((error) => console.warn("Failed to seed eval multimodal provider.", error));
  const multimodalHost = createAgentMultimodalHost({ vault, dataDir });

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
  const cliHost = {
    runtime,
    storage,
    styleKey: STYLE_KEY,
    ideasStore,
    scheduleStore,
    scheduleQueue,
    writingGoals,
    now,
    llm: {
      listProviders: () => llmState,
      listPresets: () => LLM_PROVIDER_PRESETS,
      saveProvider: async () => ({ provider, state: llmState }),
      activateProvider: async () => llmState,
      deleteProvider: async () => null,
    },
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
  const tools = [
    ...createMediaDeskTools(toolHost),
    createMediaDeskCliTool(cliHost),
    ...createMediaDeskMultimodalTools(multimodalHost),
  ];
  const agent = new PiAgentRuntime({
    storage,
    model: resolution.model,
    tools,
    systemPrompt: buildHarnessSystemPrompt({ cliAvailable: true }),
    getApiKey: () => apiKey,
  });

  return {
    agent,
    runtime,
    ideasStore,
    writingGoals,
    redact,
    multimodalHost,
    extractAttachments: (events) => extractAgentAttachments(events, dataDir),
    readProfile: () => readCreatorProfile(storage),
    cleanup: () => {
      try {
        fs.rmSync(dataDir, { recursive: true, force: true });
      } catch (error) {
        console.warn("Failed to clean eval multimodal cache.", error);
      }
    },
    baseSystemPrompt: (extra = {}) =>
      buildHarnessSystemPrompt({ now: now(), cliAvailable: true, ...extra }),
    ask: async (sessionId, message, systemPrompt, options = {}) => {
      const result = await agent.prompt(sessionId, message, {
        systemPrompt,
        ...(options.onProgress ? { onProgress: options.onProgress } : {}),
      });
      const normalized = normalizeAssistantReply(result.reply);
      return { raw: result.reply, reply: normalized.reply, reasoning: normalized.reasoning };
    },
  };
}
