import {
  buildCoverPrompt,
  checkMonidBalance,
  collectViralTopics,
  createSampleViralDataset,
  createSampleViralTopics,
  defaultCoverSizeForFormat,
  generateViralCover,
  MonidError,
  synthesizeViralTopics,
  translateMonidError,
  VIRAL_COVER_SIZES,
} from "../../../../packages/core/src/viral-topics/index.ts";
import type {
  MonidOptions,
  ViralCoverSizeKey,
  ViralTopicSuggestion,
} from "../../../../packages/core/src/viral-topics/index.ts";
import type { ViralTopicsStateView } from "../shared/ipc-contract.ts";
import { fail, ok, readOptionalRecord } from "./ipc-result.ts";
import type { DesktopIpcDependencies, IpcHandlers } from "./ipc-types.ts";
import { mapLlmError, readLlmSettings } from "./studio-support.ts";
import {
  readViralForm,
  readViralState,
  writeViralState,
  type PersistedViralState,
} from "./viral-topics-state.ts";

const MONID_KEY_ID = "monid_api_key";
const MAX_KEY_LENGTH = 512;

type ViralHandlers = Pick<
  IpcHandlers,
  | "viral:get-state"
  | "viral:set-key"
  | "viral:check-balance"
  | "viral:load-demo"
  | "viral:collect"
  | "viral:synthesize"
  | "viral:generate-cover"
>;

export interface ViralTopicsHandlerOptions extends MonidOptions {}

function stateView(state: PersistedViralState, deps: DesktopIpcDependencies): ViralTopicsStateView {
  const preview = deps.vault.listPreviews().find((item) => item.keyId === MONID_KEY_ID);
  const totalCostUsd =
    Math.round(
      state.dataset.runs.reduce(
        (sum, run) => sum + (typeof run.costUsd === "number" ? run.costUsd : 0),
        0,
      ) * 1e8,
    ) / 1e8;
  return {
    form: state.form,
    dataset: state.dataset,
    topics: state.topics,
    runs: state.dataset.runs,
    totalCostUsd,
    balanceUsd: state.balanceUsd,
    keyConfigured: preview !== undefined,
    keyPreview: preview?.prefix ?? "",
    source: state.source,
    updatedAt: state.updatedAt,
  };
}

function failMonid(error: unknown) {
  const message =
    error instanceof Error
      ? translateMonidError(error.message)
      : "Monid 请求失败，请稍后重试。";
  return fail("SYNC_FAILED", message);
}

function readOptionalString(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  const text = value.trim();
  return text.length > max ? null : text;
}

function readCoverSize(value: unknown): ViralCoverSizeKey | null {
  return typeof value === "string" && value in VIRAL_COVER_SIZES
    ? (value as ViralCoverSizeKey)
    : null;
}

export function createViralTopicsHandlers(
  deps: DesktopIpcDependencies,
  options: ViralTopicsHandlerOptions = {},
): ViralHandlers {
  const monidOptions: MonidOptions = { ...options };
  const timestamp = (): string => (deps.now ? deps.now() : new Date()).toISOString();
  const load = (): Promise<PersistedViralState> => readViralState(deps.dataDir);
  const save = (state: PersistedViralState): Promise<void> =>
    writeViralState(deps.dataDir, state);
  const view = (state: PersistedViralState): ViralTopicsStateView => stateView(state, deps);

  return {
    "viral:get-state": async () => ok(view(await load())),

    "viral:set-key": async (payload) => {
      const record = readOptionalRecord(payload);
      if (!record) return fail("INVALID_PAYLOAD");
      const apiKey = readOptionalString(record.apiKey, MAX_KEY_LENGTH);
      if (apiKey === null || apiKey.length === 0) {
        return fail("INVALID_PAYLOAD", "Monid API Key 不能为空。");
      }
      const preview = deps.vault.setSecret(MONID_KEY_ID, apiKey);
      await deps.vault.flush();
      return ok({ keyConfigured: true, keyPreview: preview.prefix });
    },

    "viral:check-balance": async (payload) => {
      const record = readOptionalRecord(payload);
      if (!record) return fail("INVALID_PAYLOAD");
      const payloadKey = readOptionalString(record.apiKey, MAX_KEY_LENGTH) ?? "";
      const apiKey = payloadKey || deps.vault.getSecret(MONID_KEY_ID) || "";
      if (apiKey.length === 0) {
        return fail("MISSING_API_KEY", "请先配置 Monid API Key。");
      }
      try {
        const balanceUsd = await checkMonidBalance(apiKey, monidOptions);
        const state = await load();
        state.balanceUsd = balanceUsd;
        state.updatedAt = timestamp();
        await save(state);
        return ok({ balanceUsd });
      } catch (error) {
        return failMonid(error);
      }
    },

    "viral:load-demo": async () => {
      const state = await load();
      state.dataset = createSampleViralDataset();
      state.topics = createSampleViralTopics();
      state.source = "demo";
      state.updatedAt = timestamp();
      await save(state);
      return ok({ state: view(state) });
    },

    "viral:collect": async (payload) => {
      const record = readOptionalRecord(payload);
      if (!record) return fail("INVALID_PAYLOAD");
      const state = await load();
      const form = readViralForm(record.form, state.form);
      if (!form) return fail("INVALID_PAYLOAD", "采集表单格式不正确。");
      const apiKey = deps.vault.getSecret(MONID_KEY_ID);
      if (!apiKey) return fail("MISSING_API_KEY", "请先配置 Monid API Key。");
      try {
        const dataset = await collectViralTopics(apiKey, form, monidOptions);
        state.form = form;
        state.dataset = dataset;
        state.topics = [];
        state.source = "live";
        state.updatedAt = timestamp();
        await save(state);
        return ok({ state: view(state) });
      } catch (error) {
        return failMonid(error);
      }
    },

    "viral:synthesize": async (payload) => {
      const record = readOptionalRecord(payload);
      if (!record) return fail("INVALID_PAYLOAD");
      const state = await load();
      const payloadMe = record.me;
      let me = state.form.me;
      if (payloadMe !== undefined) {
        const parsed = readOptionalString(payloadMe, 200);
        if (parsed === null) return fail("INVALID_PAYLOAD", "创作者定位过长。");
        me = parsed;
      }
      const apiKey = deps.vault.getSecret(MONID_KEY_ID);
      const settings = readLlmSettings(deps.vault);
      const llm =
        deps.llmClient && settings && settings.apiKey.length > 0
          ? {
              client: deps.llmClient,
              config: {
                apiKey: settings.apiKey,
                model: settings.model,
                baseUrl: settings.baseUrl || undefined,
                temperature: settings.temperature,
              },
            }
          : undefined;
      if (!apiKey && !llm) {
        return fail("MISSING_API_KEY", "请配置 Monid API Key 或 BYOK 模型。");
      }
      try {
        const result = await synthesizeViralTopics(
          { me, dataset: state.dataset, youtubeChannel: state.form.youtubeChannel },
          { ...monidOptions, apiKey: apiKey ?? undefined, llm },
        );
        state.form.me = me;
        state.topics = result.topics;
        state.updatedAt = timestamp();
        await save(state);
        return ok({ state: view(state), provider: result.provider });
      } catch (error) {
        if (error instanceof MonidError) return failMonid(error);
        const mapped = mapLlmError(error);
        return fail(mapped.code, mapped.message);
      }
    },

    "viral:generate-cover": async (payload) => {
      const record = readOptionalRecord(payload);
      if (!record) return fail("INVALID_PAYLOAD");
      const index = record.topicIndex;
      if (typeof index !== "number" || !Number.isInteger(index) || index < 0) {
        return fail("INVALID_PAYLOAD", "选题序号不正确。");
      }
      const state = await load();
      const topic: ViralTopicSuggestion | undefined = state.topics[index];
      if (!topic) return fail("INVALID_PAYLOAD", "选题不存在。");
      const sizeKey = readCoverSize(record.size) ?? defaultCoverSizeForFormat(topic.format);
      const size = VIRAL_COVER_SIZES[sizeKey];
      const apiKey = deps.vault.getSecret(MONID_KEY_ID);
      if (!apiKey) return fail("MISSING_API_KEY", "请先配置 Monid API Key。");
      if (!deps.mediaLibrary) {
        return fail("EXPORT_FAILED", "本地媒体库不可用，无法保存封面。");
      }
      try {
        const result = await generateViralCover(
          { apiKey, prompt: buildCoverPrompt(topic, size), size },
          monidOptions,
        );
        const asset = await deps.mediaLibrary.importImage({
          bytes: result.bytes,
          fileName: `viral-cover-${Date.now()}.png`,
          folder: "viral-topics",
          tags: ["viral-topics", "cover"],
          alt: topic.title,
        });
        return ok({
          assetId: asset.id,
          fileUrl: asset.fileUrl,
          size: sizeKey,
          provider: result.provider,
        });
      } catch (error) {
        return failMonid(error);
      }
    },
  };
}
