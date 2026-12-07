import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { SUPPORTED_PLATFORMS } from "../adapters/platforms.ts";
import type { PlatformId } from "../adapters/platforms.ts";
import { QuotaLedger } from "../billing/quota-ledger.ts";
import type { PlanTier } from "../billing/quota-ledger.ts";
import { ApiKeyStore } from "../api-server/api-key-store.ts";
import { LocalCredentialVault, VAULT_STORAGE_KEY } from "../vault/credential-vault.ts";
import { SnapshotStore } from "../core/snapshot-store.ts";
import { BriefingEngine } from "../core/briefing-engine.ts";
import type { LlmClient } from "../core/briefing-engine.ts";
import { createLlmWiring } from "./llm-wiring.ts";
import { buildChatMessages, buildChatPrompt, type ChatHistoryTurn } from "../core/chat-prompt.ts";
import {
  buildEditMessages,
  buildEditPrompt,
  buildStyleSection,
} from "../../../../packages/core/src/studio/edit-session.ts";
import { resolveDataDir } from "../../../../packages/core/src/storage/storage-driver.ts";
import { SqliteStorageDriver } from "../../../../packages/core/src/storage/sqlite-storage-driver.ts";
import { McpClientManager } from "../../../../packages/core/src/mcp-client/manager.ts";
import { ReviewStore } from "../../../../packages/core/src/review/index.ts";
import { WritingGoalsStore } from "../../../../packages/core/src/goals/index.ts";
import { AnalyticsStore } from "../../../../packages/core/src/analytics/index.ts";
import { MCP_SERVERS_FILE, protectConfigSecrets } from "../../../../packages/core/src/mcp-client/config.ts";
import { MediaDeskRuntime, MediaDeskRuntimeError } from "../../../../packages/core/src/facade/media-desk-runtime.ts";
import type { DraftRecord } from "../../../../packages/core/src/facade/media-desk-runtime.ts";
import { ChannelVariantStore } from "../../../../packages/core/src/studio/channel-variants.ts";
import { MediaLibrary } from "../../../../packages/core/src/media/media-library.ts";
import { createAssetResolvingUploader } from "../../../../packages/core/src/media/resolve-upload.ts";
import { createSessionMediaUploader } from "../adapters/media-upload.ts";
import { createLiveDraftTransport } from "../adapters/draft-push.ts";
import { resolveVaultPassphrase, type SafeStorageLike } from "./vault-bootstrap.ts";
import {
  createPageContextDraftTransport,
  createPageContextMediaUploader,
} from "./page-drivers.ts";
import { phase2FixtureEvaluation } from "./phase2-e2e-fixture.ts";
import { createScheduleServices } from "./schedule.ts";
import { EvergreenStore, FeedPlanStore } from "../../../../packages/core/src/schedule/index.ts";
import { verifyLicense } from "../../../license-server/src/server.ts";
import type { ScheduleNotification } from "../../../../packages/core/src/schedule/scheduler.ts";
import type { DraftPushTransport } from "../../../../packages/core/src/studio/draft-first.ts";
import type { SessionCaptureManager } from "./session-capture.ts";
import { readLocalMediaAsset } from "./studio-media.ts";
import { registerGuardrailSubagent } from "./studio-guardrail.ts";
import { mapLlmError, readLlmSettings, STUDIO_STYLE_KEY } from "./studio-support.ts";
import type { CardCaptureFn } from "./studio-support.ts";
import type { DesktopIpcDependencies, DesktopServices } from "./ipc-types.ts";
import { persistMcpConfigs, readMcpServerConfigs } from "./mcp-config-file.ts";
import { isRecord } from "./ipc-result.ts";
import { runDefaultSync } from "./sync-service.ts";
import { COMPANION_DEVICES_KEY, CompanionService } from "./companion-service.ts";
import type { PairingDeviceRecord } from "../../../../packages/server/src/index.ts";

export interface CreateDesktopServicesOptions {
  vaultPassphrase?: string;
  safeStorage?: SafeStorageLike | null;
  snapshotFilePath?: string;
  dataDir?: string;
  licenseSecret?: string;
  now?: () => Date;
  llmClient?: LlmClient;
  initialTier?: PlanTier;
  initialQuota?: number;
  draftTransport?: DraftPushTransport;
  captureCardHtml?: CardCaptureFn;
  rendererDir?: string;
  sessions?: SessionCaptureManager;
  scheduleNotify?: (notification: ScheduleNotification) => void | Promise<void>;
  scheduleIntervalMs?: number;
  scheduleOnError?: (error: unknown) => void;
}

function readCompanionDevices(storage: SqliteStorageDriver): PairingDeviceRecord[] {
  try {
    const stored = storage.readJsonSync<unknown>(COMPANION_DEVICES_KEY);
    return Array.isArray(stored) ? (stored as PairingDeviceRecord[]) : [];
  } catch (error) {
    console.warn("Companion device registry could not be loaded.", error);
    return [];
  }
}

function hydrateVaultFromDisk(vault: LocalCredentialVault, dataDir: string): void {
  const filePath = path.join(dataDir, VAULT_STORAGE_KEY);
  let raw: string;
  try {
    raw = fs.readFileSync(filePath, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
    throw error;
  }
  try {
    vault.loadFromSnapshot(JSON.parse(raw));
  } catch (error) {
    console.warn("Credential vault could not be loaded; starting with an empty store.", error);
  }
}

function hydrateVault(
  vault: LocalCredentialVault,
  storage: SqliteStorageDriver,
  dataDir: string,
): void {
  try {
    const snapshot = storage.readJsonSync(VAULT_STORAGE_KEY);
    if (snapshot !== null) {
      vault.loadFromSnapshot(snapshot);
      return;
    }
  } catch (error) {
    console.warn("Credential vault could not be loaded from SQLite; trying legacy file.", error);
  }
  hydrateVaultFromDisk(vault, dataDir);
}

export function createDesktopServices(options: CreateDesktopServicesOptions = {}): DesktopServices {
  const now = options.now ?? (() => new Date());
  const dataDir = options.dataDir ?? resolveDataDir();
  const passphrase = options.vaultPassphrase ?? resolveVaultPassphrase({ dataDir, safeStorage: options.safeStorage }).passphrase;
  const storage = new SqliteStorageDriver({ rootDir: dataDir });
  const vault = new LocalCredentialVault(passphrase, { driver: storage });
  hydrateVault(vault, storage, dataDir);
  const snapshotStore = new SnapshotStore({
    filePath: options.snapshotFilePath ?? path.join(process.cwd(), ".creatorhub", "snapshots.json"),
  });
  const { llmClient, probeLlm } = createLlmWiring(options.llmClient);
  const briefingEngine = new BriefingEngine(llmClient, now);
  const ledger = new QuotaLedger(options.initialTier ?? "free", options.initialQuota ?? 3);
  const apiKeyStore = new ApiKeyStore();
  const mediaLibrary = new MediaLibrary({ storage, rootDir: dataDir, now });
  const writingGoals = new WritingGoalsStore({ storage, now });

  const mcp = new McpClientManager({ vault, requestTimeoutMs: 30_000 });
  let migratedSecrets = false;
  for (const rawConfig of readMcpServerConfigs(path.join(dataDir, MCP_SERVERS_FILE))) {
    try {
      const { config, extracted } = protectConfigSecrets(rawConfig, vault);
      if (extracted.length > 0) migratedSecrets = true;
      mcp.upsertServer(config);
    } catch {
      console.warn(`Skipping invalid MCP server config: ${rawConfig.id}`);
    }
  }
  if (migratedSecrets) {
    // A legacy file stored raw secrets; scrub it and persist the vault before any other write.
    persistMcpConfigs(dataDir, mcp.listConfigs());
    void vault.flush().catch((error: unknown) => {
      console.warn("Unable to persist migrated MCP credentials.", error);
    });
  }
  const dependencies: DesktopIpcDependencies = {
    vault,
    snapshotStore,
    briefingEngine,
    ledger,
    apiKeyStore,
    now,
    llmClient,
    probeLlm,
    dataDir,
    mediaLibrary,
    writingGoals,
  };
  if (options.sessions) dependencies.sessions = options.sessions;
  const phase2Fixture = process.env.MEDIADESK_E2E_PHASE2_FIXTURE === "1";
  const pageDeps = options.sessions
    ? {
        evaluateInPage: (
          platform: PlatformId,
          url: string,
          script: string,
          evaluateOptions?: { keepOpen?: boolean; timeoutMs?: number },
        ) => {
          if (phase2Fixture) {
            const fixture = phase2FixtureEvaluation(platform, url, script);
            if (fixture.handled) return Promise.resolve(fixture.value);
          }
          return options.sessions!.evaluateInPage(platform, url, script, evaluateOptions);
        },
        readAsset: readLocalMediaAsset,
      }
    : null;
  const baseDraftTransport =
    options.draftTransport ??
    (options.sessions
      ? createLiveDraftTransport({
          getSession: (platform) => options.sessions!.getContext(platform),
        })
      : undefined);
  const draftTransport =
    pageDeps && baseDraftTransport
      ? createPageContextDraftTransport(pageDeps, baseDraftTransport)
      : baseDraftTransport;
  const recordedTransport: DraftPushTransport | undefined =
    draftTransport && process.env.MEDIADESK_E2E === "1"
      ? {
          pushToDraftBox: async (input) => {
            const result = await draftTransport!.pushToDraftBox(input);
            const globals = globalThis as Record<string, unknown>;
            const pushes = (globals.__mediadeskDraftPushes ??= []) as Array<Record<string, unknown>>;
            pushes.push({ platform: input.platform, title: input.title, markdown: input.markdown });
            return result;
          },
        }
      : draftTransport;
  const variantStore = new ChannelVariantStore({ storage, now });
  if (pageDeps) {
    const fallbackUploader = options.sessions
      ? createSessionMediaUploader({
          getSession: (platform) => options.sessions!.getContext(platform),
          readAsset: readLocalMediaAsset,
        })
      : undefined;
    const uploader = createPageContextMediaUploader(pageDeps, fallbackUploader);
    dependencies.mediaUploader = createAssetResolvingUploader({
      resolve: (id) => mediaLibrary.resolveAssetForUpload(id),
      uploader,
    });
  }
  const rewriteDraft = async (draft: DraftRecord, instruction: string): Promise<string> => {
    const settings = readLlmSettings(vault);
    if (!settings) throw new Error("LLM API key is not configured");
    if (settings.model.trim().length === 0) throw new Error("LLM model is not configured");
    let styleMarkdown = "";
    try {
      styleMarkdown = (await storage.readText(STUDIO_STYLE_KEY)) ?? "";
    } catch (error) {
      console.warn("STYLE.md could not be read for a remote rewrite.", error);
    }
    const config = {
      apiKey: settings.apiKey,
      model: settings.model,
      baseUrl: settings.baseUrl.length > 0 ? settings.baseUrl : undefined,
      temperature: settings.temperature,
    };
    const promptInput = {
      styleMarkdown: buildStyleSection(styleMarkdown),
      draftMarkdown: draft.markdown,
      message: instruction,
    };
    return llmClient.completeChat
      ? llmClient.completeChat(buildEditMessages(promptInput), config)
      : llmClient.complete(buildEditPrompt(promptInput), config);
  };
  const runtime = new MediaDeskRuntime({
    storage,
    vault,
    mcp,
    now,
    draftTransport: recordedTransport,
    rewriteDraft,
    variantStore,
    writingGoals,
    syncPlatforms: async (platforms) => {
      const ids = (
        platforms && platforms.length > 0
          ? platforms
          : SUPPORTED_PLATFORMS.map((p) => p.id)
      ) as PlatformId[];
      return runDefaultSync(dependencies, ids);
    },
  });
  runtime.subagents.register("chat-reply", async (input) => {
    const message = isRecord(input) && typeof input.message === "string" ? input.message.trim() : "";
    if (message.length === 0) {
      return { reply: "请输入你想咨询的内容。" };
    }
    const settings = readLlmSettings(vault);
    if (!settings || settings.model.trim().length === 0) {
      return { reply: "请先在「账号 → BYOK LLM 配置」填入 API Key 与模型" };
    }
    let styleMarkdown = "";
    try {
      styleMarkdown = (await storage.readText(STUDIO_STYLE_KEY)) ?? "";
    } catch {
      styleMarkdown = "";
    }
    const history: ChatHistoryTurn[] = [];
    if (isRecord(input) && Array.isArray(input.history)) {
      for (const turn of input.history) {
        if (
          isRecord(turn) &&
          (turn.role === "user" || turn.role === "assistant") &&
          typeof turn.content === "string" &&
          turn.content.trim().length > 0
        ) {
          history.push({ role: turn.role, content: turn.content });
        }
      }
    }
    const promptInput = {
      styleMarkdown,
      briefings: (await runtime.listBriefings()).map((item) => ({
        summary: item.summary,
        generatedAt: item.generatedAt,
      })),
      snapshots: (await runtime.listSnapshots()).map((item) => ({
        platform: item.platform,
        accountName: item.accountName ?? "",
        followers: item.followers ?? 0,
        viewsLast7d: item.viewsLast7d ?? 0,
      })),
      drafts: (await runtime.listDrafts()).map((item) => ({
        title: item.title,
        updatedAt: item.updatedAt,
      })),
      message,
    };
    const config = {
      apiKey: settings.apiKey,
      model: settings.model,
      baseUrl: settings.baseUrl.length > 0 ? settings.baseUrl : undefined,
      temperature: settings.temperature,
      maxTokens: 4096,
      timeoutMs: 60000,
    };
    try {
      const reply = llmClient.completeChat
        ? await llmClient.completeChat(buildChatMessages({ ...promptInput, history }), config)
        : await llmClient.complete(
            buildChatPrompt({
              ...promptInput,
              message:
                history.length > 0
                  ? `【对话历史】\n${history
                      .map((turn) => `${turn.role === "user" ? "用户" : "助手"}：${turn.content}`)
                      .join("\n")}\n\n${message}`
                  : message,
            }),
            config,
          );
      return { reply: reply.trim() };
    } catch (error) {
      const failure = mapLlmError(error);
      return {
        reply: `【${failure.code}】${failure.message ?? "LLM 请求失败，请检查 Base URL、模型与网络后重试。"}`,
      };
    }
  });
  registerGuardrailSubagent(runtime);
  const schedule = createScheduleServices({
    storage,
    notify: options.scheduleNotify ?? (async () => undefined),
    now,
    intervalMs: options.scheduleIntervalMs,
    onError: options.scheduleOnError,
  });
  dependencies.scheduleStore = schedule.store;
  dependencies.scheduleQueue = schedule.queue;
  dependencies.evergreenStore = new EvergreenStore({
    storage,
    scheduleStore: schedule.store,
    queueStore: schedule.queue,
    now,
    draftExists: (draftId) =>
      runtime.getDraft(draftId).then(() => true, (error) => {
        if (error instanceof MediaDeskRuntimeError && error.code === "draft_not_found") return false;
        throw error;
      }),
  });
  dependencies.feedPlanStore = new FeedPlanStore({ storage, assetExists: async (assetId) =>
    (await mediaLibrary.listAssets()).some((asset) => asset.id === assetId) });
  dependencies.reviewStore = new ReviewStore({ storage, now });
  dependencies.analyticsStore = new AnalyticsStore({ storage, schedule: schedule.store, queue: schedule.queue, now });
  const services: DesktopServices = { ...dependencies, storage, mcp, runtime, schedule };
  if (options.captureCardHtml) services.captureCardHtml = options.captureCardHtml;
  if (options.rendererDir) services.rendererDir = options.rendererDir;

  const rawCompanionPort = process.env.MEDIADESK_COMPANION_PORT;
  const companionPort =
    typeof rawCompanionPort === "string" && /^\d{1,5}$/.test(rawCompanionPort)
      ? Number(rawCompanionPort)
      : undefined;
  const localApiKey = process.env.MEDIADESK_LOCAL_API_KEY;
  services.companion = new CompanionService({
    runtime,
    now,
    pwaDir:
      process.env.MEDIADESK_PWA_DIR ??
      fileURLToPath(new URL("../../packages/server/pwa/", import.meta.url)),
    initialDevices: readCompanionDevices(storage),
    persistDevices: (devices) => storage.writeJson(COMPANION_DEVICES_KEY, devices),
    ...(companionPort !== undefined && companionPort <= 65_535
      ? { defaultPort: companionPort }
      : {}),
    ...(typeof localApiKey === "string" && localApiKey.length > 0
      ? { localApiKey }
      : {}),
  });

  const licenseSecret = options.licenseSecret ?? process.env.CREATORHUB_LICENSE_SECRET;
  if (typeof licenseSecret === "string" && licenseSecret.length > 0) {
    services.verifyLicenseToken = (token: string) => verifyLicense(token, licenseSecret, now());
  }
  return services;
}
