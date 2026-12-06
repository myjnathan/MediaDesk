import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { AccountMetricSnapshot, PlatformId } from "../adapters/platforms.ts";
import { SUPPORTED_PLATFORMS } from "../adapters/platforms.ts";
import { getPlatformAdapter } from "../adapters/index.ts";
import { QuotaExceededError, QuotaLedger } from "../billing/quota-ledger.ts";
import { ApiKeyStore, createLocalApiServer } from "../api-server/local-api.ts";
import { LocalCredentialVault, VAULT_STORAGE_KEY } from "../vault/credential-vault.ts";
import { SnapshotStore } from "../core/snapshot-store.ts";
import {
  FileStorageDriver,
  resolveDataDir,
} from "../../../../packages/core/src/storage/storage-driver.ts";
import type { StorageDriver } from "../../../../packages/core/src/storage/storage-driver.ts";
import { McpClientManager } from "../../../../packages/core/src/mcp-client/manager.ts";
import {
  MCP_SERVERS_FILE,
  parseMcpServersDocument,
  protectConfigSecrets,
  serializeMcpServers,
} from "../../../../packages/core/src/mcp-client/config.ts";
import { McpClientError } from "../../../../packages/core/src/mcp-client/errors.ts";
import { listServerPresets } from "../../../../packages/core/src/mcp-client/server-presets.ts";
import type {
  McpServerConfig,
  McpServerSummary,
  McpToolDescriptor,
} from "../../../../packages/core/src/mcp-client/types.ts";
import {
  MediaDeskRuntime,
  MediaDeskRuntimeError,
} from "../../../../packages/core/src/facade/media-desk-runtime.ts";
import { SubagentError } from "../../../../packages/core/src/subagents/subagent-coordinator.ts";
import type {
  RemoteBriefing,
  RemotePlatformSnapshot,
  RemoteSubagent,
} from "../../../../packages/core/src/contracts/remote-api.ts";
import {
  BriefingConfigError,
  BriefingEngine,
  MissingApiKeyError,
  createOpenAiCompatibleClient,
} from "../core/briefing-engine.ts";
import type { LlmClient } from "../core/briefing-engine.ts";
import type { PlanTier } from "../billing/quota-ledger.ts";
import type { MaskedApiKey } from "../api-server/local-api.ts";
import type { DailyBriefing } from "../core/briefing-engine.ts";
import type { StoredSecretPreview } from "../vault/credential-vault.ts";
import { verifyLicense } from "../../../license-server/src/server.ts";
import type { LicenseClaims } from "../../../license-server/src/server.ts";
import {
  createStudioIpcHandlers,
  registerGuardrailSubagent,
  readLlmSettings,
  readLocalMediaAsset,
  STUDIO_STYLE_KEY,
  LLM_API_KEY_ID,
  LLM_CONFIG_ID,
  type CardCaptureFn,
} from "./studio.ts";
import { buildChatPrompt } from "../core/chat-prompt.ts";
import { probeLlmConnection } from "../core/llm-connection.ts";
import type { LlmProbeConfig, LlmProbeResult } from "../core/llm-connection.ts";
import { createSessionMediaUploader, type MediaAsset } from "../adapters/media-upload.ts";
import { ScheduleStore } from "../../../../packages/core/src/schedule/schedule-store.ts";
import { ScheduleError } from "../../../../packages/core/src/schedule/schedule-store.ts";
import type { ScheduleNotification } from "../../../../packages/core/src/schedule/scheduler.ts";
import { isDraftTarget } from "../../../../packages/core/src/studio/draft-first.ts";
import {
  createElectronNotifier,
  createScheduleServices,
  type ScheduleServices,
} from "./schedule.ts";
import type { DraftPushTransport } from "../../../../packages/core/src/studio/draft-first.ts";
import {
  createElectronCardCapture,
  type ElectronCaptureModule,
} from "./card-capture.ts";
import {
  createElectronSessionCapture,
  type SessionCaptureManager,
} from "./session-capture.ts";
import {
  HumanActionRequiredError,
  SessionExpiredError,
  SessionNotReadyError,
  detectChallenge,
  type SessionContext,
} from "../adapters/session-protocol.ts";
import {
  resolveVaultPassphrase,
  type SafeStorageLike,
} from "./vault-bootstrap.ts";
import { AdapterHttpError } from "../adapters/base-adapter.ts";
import {
  buildMetricsRequest,
  isLiveMetricsPlatform,
  parseLiveMetrics,
  type LiveMetricsPlatform,
} from "../adapters/live-metrics.ts";
import { recordFixture } from "../adapters/fixture-recorder.ts";
import { createLiveDraftTransport } from "../adapters/draft-push.ts";
import {
  createPageContextDraftTransport,
  createPageContextMediaUploader,
  fetchPageContextSnapshot,
  isPageDriverPlatform,
} from "./page-drivers.ts";
import type { MediaUploader } from "../../../../packages/core/src/studio/media-rewrite.ts";
import { runSerial } from "../../../../packages/core/src/sync/serial-queue.ts";
import { IPC_CHANNELS } from "../shared/ipc-contract.ts";
import {
  buildCompliantTweet,
  buildComposerUrl,
} from "../../../../packages/core/src/studio/tweet.ts";
import type {
  BillingActivateResponse,
  BillingStatus,
  BriefingResponse,
  DraftCreateResponse,
  IpcChannel,
  IpcErrorCode,
  IpcResult,
  IssuedApiKeyView,
  LlmConfigView,
  OpenComposerResponse,
  PlatformsSyncBatchResponse,
  PlatformsSyncBatchResult,
  PlatformsSyncResponse,
  StyleSaveResponse,
  SubagentCancelResponse,
  SyncBatchStatus,
  WorkspaceDraft,
  WorkspaceSnapshot,
  WorkspaceStyleView,
  WorkspaceTodayView,
} from "../shared/ipc-contract.ts";

const DEFAULT_TEMPERATURE = 0.2;
const STYLE_KEY = "style/STYLE.md";
const MAX_STYLE_CONTENT = 20000;
const MAX_SUBAGENT_TYPE = 64;
const MAX_SUBAGENT_INPUT = 16384;
const MAX_MCP_ID_LENGTH = 256;

const ERROR_MESSAGES: Record<IpcErrorCode, string> = {
  UNKNOWN_CHANNEL: "Unknown channel",
  INVALID_PAYLOAD: "Invalid payload",
  INTERNAL_ERROR: "Internal error",
  QUOTA_EXCEEDED: "Quota exceeded",
  REQUEST_CONFLICT: "Request conflict",
  SYNC_FAILED: "Platform sync failed",
  VAULT_MISSING_COOKIE: "Platform credentials are missing",
  MISSING_API_KEY: "LLM API key is not configured",
  INVALID_LLM_CONFIG: "Invalid LLM configuration",
  BRIEFING_FAILED: "Briefing generation failed",
  INVALID_LICENSE: "Invalid license",
  LICENSE_NOT_CONFIGURED: "License verification is not configured",
  UNKNOWN_SUBAGENT: "Unknown subagent type",
  MCP_NOT_CONFIGURED: "MCP import is not configured",
  MCP_IMPORT_FAILED: "MCP import failed",
  DRAFT_NOT_FOUND: "Draft not found",
  PUSH_NOT_CONFIGURED: "Draft push is not configured",
  RENDER_FAILED: "Card render failed",
  EDIT_FAILED: "Edit failed",
  GUARDRAIL_BLOCKED: "Guardrail blocked the draft",
  SESSION_NOT_READY: "Platform session is not ready",
  SESSION_EXPIRED: "Platform session expired",
  HUMAN_ACTION_REQUIRED: "Human verification is required",
  DRAFT_UNSUPPORTED: "Draft push is not supported for this platform",
  MCP_INVALID_JSON: "MCP configuration is not valid JSON",
  MCP_UNKNOWN_SERVER: "Unknown MCP server",
  MCP_SECRET_MISSING: "MCP secret is missing from the vault",
  CLIPBOARD_UNAVAILABLE: "Clipboard is not available",
  EXPORT_FAILED: "Card export failed",
  PATH_NOT_ALLOWED: "Path is not part of this export",
  SCHEDULE_NOT_FOUND: "Schedule item not found",
  SCHEDULE_INVALID: "Schedule request is not valid",
  TWEET_EMPTY: "There is no tweet text to copy",
  COMPOSER_UNAVAILABLE: "The X composer is not available",
};

class MissingCookieError extends Error {
  constructor() {
    super("Missing platform cookie");
    this.name = "MissingCookieError";
  }
}

function ok<T>(data: T): IpcResult<T> {
  return { ok: true, data };
}

function fail(code: IpcErrorCode): IpcResult<never> {
  return { ok: false, error: { code, message: ERROR_MESSAGES[code] } };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readOptionalRecord(payload: unknown): Record<string, unknown> | null {
  if (payload === undefined || payload === null) return {};
  return isRecord(payload) ? payload : null;
}

function nonEmptyString(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? value : null;
}

const PLATFORM_IDS: ReadonlySet<string> = new Set(SUPPORTED_PLATFORMS.map((p) => p.id));

function parsePlatforms(value: unknown): PlatformId[] | null {
  const all = SUPPORTED_PLATFORMS.map((p) => p.id);
  if (value === undefined) return all;
  if (!Array.isArray(value)) return null;
  if (value.length === 0) return all;
  const seen = new Set<PlatformId>();
  const platforms: PlatformId[] = [];
  for (const item of value) {
    if (typeof item !== "string" || !PLATFORM_IDS.has(item)) return null;
    const platform = item as PlatformId;
    if (seen.has(platform)) continue;
    seen.add(platform);
    platforms.push(platform);
  }
  return platforms;
}

function resolveRequestId(value: unknown): string | null {
  if (value === undefined || value === null) return crypto.randomUUID();
  if (typeof value !== "string" || value.length < 1 || value.length > 128) return null;
  return value;
}

export interface DesktopIpcDependencies {
  vault: LocalCredentialVault;
  snapshotStore: SnapshotStore;
  briefingEngine: BriefingEngine;
  ledger: QuotaLedger;
  apiKeyStore: ApiKeyStore;
  getSnapshots?: () => Promise<AccountMetricSnapshot[]>;
  syncPlatforms?: (platforms: PlatformId[]) => Promise<AccountMetricSnapshot[]>;
  verifyLicenseToken?: (token: string) => LicenseClaims | null;
  runtime?: MediaDeskRuntime;
  storage?: StorageDriver;
  mcp?: McpClientManager;
  dataDir?: string;
  clipboard?: {
    write(data: { text: string; html?: string }): void;
    writeText?(text: string): void;
  };
  openExternal?: (url: string) => void | Promise<void>;
  chooseDirectory?: () => Promise<string | null>;
  writeFile?: (path: string, data: Uint8Array) => Promise<void>;
  revealPath?: (path: string) => void;
  openApi?: { host: "127.0.0.1"; port: number };
  now?: () => Date;
  llmClient?: LlmClient;
  probeLlm?: (
    config: LlmProbeConfig,
    options?: Parameters<typeof probeLlmConnection>[1],
  ) => Promise<LlmProbeResult>;
  draftTransport?: DraftPushTransport;
  mediaUploader?: MediaUploader;
  captureCardHtml?: CardCaptureFn;
  rendererDir?: string;
  sessions?: SessionCaptureManager;
  sleep?: (ms: number) => Promise<void>;
  random?: () => number;
  readMediaAsset?: (src: string) => Promise<MediaAsset | null>;
  scheduleStore?: ScheduleStore;
}

export interface DesktopServices extends DesktopIpcDependencies {
  storage: StorageDriver;
  mcp: McpClientManager;
  runtime: MediaDeskRuntime;
  schedule?: ScheduleServices;
}

export type IpcHandlers = {
  [C in IpcChannel]: (payload: unknown) => Promise<IpcResult<unknown>>;
};

function readSessionPlatform(payload: unknown): PlatformId | null {
  const record = readOptionalRecord(payload);
  if (!record) return null;
  const platform = record.platform;
  if (typeof platform !== "string" || !PLATFORM_IDS.has(platform)) return null;
  return platform as PlatformId;
}

function mapSessionError(error: unknown): IpcErrorCode | null {
  if (error instanceof HumanActionRequiredError) return "HUMAN_ACTION_REQUIRED";
  if (error instanceof SessionExpiredError) return "SESSION_EXPIRED";
  if (error instanceof SessionNotReadyError) return "SESSION_NOT_READY";
  return null;
}

function batchSyncStatus(code: IpcErrorCode): SyncBatchStatus {
  switch (code) {
    case "SESSION_EXPIRED":
      return "session_expired";
    case "HUMAN_ACTION_REQUIRED":
      return "human_action_required";
    case "SESSION_NOT_READY":
      return "session_not_ready";
    case "VAULT_MISSING_COOKIE":
      return "missing_cookie";
    default:
      return "failed";
  }
}

function mapScheduleError(error: unknown): IpcErrorCode {
  return error instanceof ScheduleError && error.code === "not_found"
    ? "SCHEDULE_NOT_FOUND"
    : "SCHEDULE_INVALID";
}

function sessionHeaders(platform: PlatformId, context: SessionContext): Record<string, string> {
  const headers: Record<string, string> = {};
  if (platform === "x") {
    if (context.csrfToken) headers["X-CSRF-Token"] = context.csrfToken;
    if (context.bearerToken) headers.Authorization = `Bearer ${context.bearerToken}`;
  }
  return headers;
}

async function sessionContextOrNull(
  deps: DesktopIpcDependencies,
  platform: PlatformId,
): Promise<SessionContext | null> {
  if (!deps.sessions) return null;
  if (deps.sessions.status(platform).state !== "authenticated") return null;
  return deps.sessions.getContext(platform);
}

// A session that exists but is not authenticated blocks sync without reserving quota;
// an idle/closed/absent session falls back to the vault path.
function precheckSessions(
  deps: DesktopIpcDependencies,
  platforms: PlatformId[],
): IpcErrorCode | null {
  if (!deps.sessions) return null;
  for (const platform of platforms) {
    const view = deps.sessions.status(platform);
    if (view.state === "human_action_required") return "HUMAN_ACTION_REQUIRED";
    if (view.state === "expired") return "SESSION_EXPIRED";
    if (view.state === "opening" || view.state === "awaiting_user" || view.state === "error") {
      return "SESSION_NOT_READY";
    }
  }
  return null;
}

async function fetchLiveMetrics(
  deps: DesktopIpcDependencies,
  platform: LiveMetricsPlatform,
  context: SessionContext,
): Promise<AccountMetricSnapshot> {
  const request = buildMetricsRequest(platform, context);
  const response = await fetch(request.url, request.init);
  if (response.status === 401 || response.status === 403) {
    throw new SessionExpiredError(platform);
  }
  if (!response.ok) throw new AdapterHttpError(platform, response.status);

  const text = await response.text();
  const challenge = detectChallenge({
    platform,
    url: response.url || request.url,
    title: "",
    bodyText: text,
  });
  if (challenge) throw new HumanActionRequiredError(platform, challenge.kind);

  const contentType = response.headers.get("content-type") ?? "";
  if (process.env.MEDIADESK_RECORD_FIXTURES === "1" && !/html/i.test(contentType)) {
    const outputDir =
      process.env.MEDIADESK_FIXTURES_DIR ?? path.join(os.tmpdir(), "mediadesk-fixtures");
    await recordFixture({
      platform,
      raw: text,
      capturedAt: context.capturedAt,
      outputDir,
      enabled: true,
      now: deps.now,
    });
  }
  return parseLiveMetrics(platform, text, contentType, context.capturedAt);
}

async function runDefaultSync(
  deps: DesktopIpcDependencies,
  platforms: PlatformId[],
): Promise<AccountMetricSnapshot[]> {
  const pageSessions =
    deps.sessions && typeof deps.sessions.evaluateInPage === "function" ? deps.sessions : null;
  const snapshots: AccountMetricSnapshot[] = [];
  for (const platform of platforms) {
    const context = await sessionContextOrNull(deps, platform);
    let snapshot: AccountMetricSnapshot;
    if (context && pageSessions && isPageDriverPlatform(platform)) {
      const pageSnapshot = await fetchPageContextSnapshot(
        {
          evaluateInPage: (target, url, script, options) =>
            pageSessions.evaluateInPage(target, url, script, options),
        },
        platform,
      );
      snapshot = pageSnapshot ?? (await fetchLiveMetrics(deps, platform, context));
    } else if (context && isLiveMetricsPlatform(platform)) {
      snapshot = await fetchLiveMetrics(deps, platform, context);
    } else if (context) {
      snapshot = await getPlatformAdapter(platform).fetchMetrics(context.cookieHeader, {
        userAgent: context.userAgent,
        headers: sessionHeaders(platform, context),
      });
    } else {
      const cookie = deps.vault.getSecret(`platform:${platform}:cookie`);
      if (!cookie) throw new MissingCookieError();
      snapshot = await getPlatformAdapter(platform).fetchMetrics(cookie);
    }
    await deps.snapshotStore.save(snapshot);
    snapshots.push(snapshot);
  }
  return snapshots;
}

export function createIpcHandlers(deps: DesktopIpcDependencies): IpcHandlers {
  let activeLicense: LicenseClaims | null = null;
  const studioHandlers = deps.runtime
    ? createStudioIpcHandlers({
        runtime: deps.runtime,
        vault: deps.vault,
        llmClient: deps.llmClient ?? createOpenAiCompatibleClient(),
        storage: deps.storage,
        captureCardHtml: deps.captureCardHtml,
        clipboard: deps.clipboard,
        chooseDirectory: deps.chooseDirectory,
        writeFile: deps.writeFile,
        revealPath: deps.revealPath,
        rendererDir: deps.rendererDir,
        sessions: deps.sessions,
        readMediaAsset: deps.readMediaAsset,
        mediaUploader: deps.mediaUploader,
        scheduleStore: deps.scheduleStore,
        sleep: deps.sleep,
        random: deps.random,
      })
    : null;
  const unavailable = async () => fail("INTERNAL_ERROR");

  const readLlmConfig = (): LlmConfigView => {
    const apiKey = deps.vault.getSecret(LLM_API_KEY_ID);
    if (!apiKey) {
      return {
        configured: false,
        model: "",
        baseUrl: "",
        temperature: DEFAULT_TEMPERATURE,
        apiKeyPreview: "",
      };
    }
    let model = "";
    let baseUrl = "";
    let temperature = DEFAULT_TEMPERATURE;
    const raw = deps.vault.getSecret(LLM_CONFIG_ID);
    if (raw) {
      try {
        const parsed: unknown = JSON.parse(raw);
        if (isRecord(parsed)) {
          if (typeof parsed.model === "string") model = parsed.model;
          if (typeof parsed.baseUrl === "string") baseUrl = parsed.baseUrl;
          if (typeof parsed.temperature === "number" && Number.isFinite(parsed.temperature)) {
            temperature = parsed.temperature;
          }
        }
      } catch {
        // Corrupt config falls back to defaults; the key itself is still usable.
      }
    }
    return {
      configured: true,
      model,
      baseUrl,
      temperature,
      apiKeyPreview: `${apiKey.slice(0, 4)}****`,
    };
  };

  const table: Record<IpcChannel, (payload: unknown) => Promise<IpcResult<unknown>>> = {
    "platforms:list": async () => ok([...SUPPORTED_PLATFORMS]),

    "platforms:qr-login": async (payload) => {
      const record = readOptionalRecord(payload);
      if (!record) return fail("INVALID_PAYLOAD");
      const platform = record.platform;
      if (typeof platform !== "string" || !PLATFORM_IDS.has(platform)) {
        return fail("INVALID_PAYLOAD");
      }
      try {
        return ok(getPlatformAdapter(platform as PlatformId).getLoginWindowMetadata());
      } catch {
        return fail("INTERNAL_ERROR");
      }
    },

    "platforms:session-start": async (payload) => {
      const platform = readSessionPlatform(payload);
      if (!platform) return fail("INVALID_PAYLOAD");
      if (!deps.sessions) return fail("SESSION_NOT_READY");
      try {
        return ok(await deps.sessions.start(platform, { force: true }));
      } catch (error) {
        return fail(mapSessionError(error) ?? "SESSION_NOT_READY");
      }
    },

    "platforms:session-status": async (payload) => {
      const platform = readSessionPlatform(payload);
      if (!platform) return fail("INVALID_PAYLOAD");
      if (!deps.sessions) return fail("SESSION_NOT_READY");
      return ok(deps.sessions.status(platform));
    },

    "platforms:session-close": async (payload) => {
      const platform = readSessionPlatform(payload);
      if (!platform) return fail("INVALID_PAYLOAD");
      if (!deps.sessions) return fail("SESSION_NOT_READY");
      await deps.sessions.close(platform);
      return ok({ platform, state: "closed" as const });
    },

    "platforms:sync": async (payload) => {
      const record = readOptionalRecord(payload);
      if (!record) return fail("INVALID_PAYLOAD");
      const platforms = parsePlatforms(record.platforms);
      if (!platforms) return fail("INVALID_PAYLOAD");
      const requestId = resolveRequestId(record.requestId);
      if (!requestId) return fail("INVALID_PAYLOAD");

      if (deps.ledger.getReservationState(requestId) === "rolled_back") {
        return fail("REQUEST_CONFLICT");
      }
      const sessionCode = precheckSessions(deps, platforms);
      if (sessionCode) return fail(sessionCode);
      try {
        deps.ledger.reserve(requestId, platforms.length);
      } catch (error) {
        return fail(error instanceof QuotaExceededError ? "QUOTA_EXCEEDED" : "REQUEST_CONFLICT");
      }

      try {
        const snapshots = deps.syncPlatforms
          ? await deps.syncPlatforms(platforms)
          : await runDefaultSync(deps, platforms);
        deps.ledger.commit(requestId);
        return ok<PlatformsSyncResponse>({ snapshots, remainingQuota: deps.ledger.remaining });
      } catch (error) {
        deps.ledger.rollback(requestId);
        const mapped = mapSessionError(error);
        if (mapped) return fail(mapped);
        if (error instanceof MissingCookieError) return fail("VAULT_MISSING_COOKIE");
        return fail("SYNC_FAILED");
      }
    },

    "platforms:sync-batch": async (payload) => {
      const record = readOptionalRecord(payload);
      if (!record) return fail("INVALID_PAYLOAD");
      const platforms = parsePlatforms(record.platforms);
      if (!platforms) return fail("INVALID_PAYLOAD");
      const requestId = resolveRequestId(record.requestId);
      if (!requestId) return fail("INVALID_PAYLOAD");

      const run = await runSerial(
        platforms,
        async (platform): Promise<PlatformsSyncBatchResult> => {
          const platformRequestId = `${requestId}:${platform}`;
          const sessionCode = precheckSessions(deps, [platform]);
          if (sessionCode) {
            return { platform, status: batchSyncStatus(sessionCode), errorCode: sessionCode };
          }
          try {
            deps.ledger.reserve(platformRequestId, 1);
          } catch (error) {
            const code: IpcErrorCode =
              error instanceof QuotaExceededError ? "QUOTA_EXCEEDED" : "REQUEST_CONFLICT";
            return { platform, status: "failed", errorCode: code };
          }
          try {
            const snapshots = deps.syncPlatforms
              ? await deps.syncPlatforms([platform])
              : await runDefaultSync(deps, [platform]);
            const snapshot = snapshots[0];
            if (!snapshot) throw new Error("sync returned no snapshot");
            if (deps.syncPlatforms) await deps.snapshotStore.save(snapshot);
            deps.ledger.commit(platformRequestId);
            return { platform, status: "succeeded", snapshot };
          } catch (error) {
            deps.ledger.rollback(platformRequestId);
            const mapped = mapSessionError(error);
            if (mapped) {
              return { platform, status: batchSyncStatus(mapped), errorCode: mapped };
            }
            if (error instanceof MissingCookieError) {
              return { platform, status: "missing_cookie", errorCode: "VAULT_MISSING_COOKIE" };
            }
            return { platform, status: "failed", errorCode: "SYNC_FAILED" };
          }
        },
        { sleep: deps.sleep, random: deps.random },
      );

      const results = run.results.map((entry) => entry.result.value!);
      return ok<PlatformsSyncBatchResponse>({
        results,
        remainingQuota: deps.ledger.remaining,
      });
    },

    "schedule:list": async () => {
      if (!deps.scheduleStore) return fail("INTERNAL_ERROR");
      try {
        const items = await deps.scheduleStore.list();
        const scan = await deps.scheduleStore.scan();
        return ok({
          items,
          scan: {
            dueCount: scan.summary.dueCount,
            catchUpCount: scan.summary.catchUpCount,
            staleCount: scan.summary.staleCount,
            message: scan.summary.message,
          },
        });
      } catch {
        return fail("INTERNAL_ERROR");
      }
    },

    "schedule:create": async (payload) => {
      if (!isRecord(payload)) return fail("INVALID_PAYLOAD");
      const draftId = nonEmptyString(payload.draftId);
      if (!draftId || !isDraftTarget(payload.platform)) return fail("INVALID_PAYLOAD");
      if (
        payload.plannedAt !== undefined &&
        payload.plannedAt !== null &&
        typeof payload.plannedAt !== "string"
      ) {
        return fail("INVALID_PAYLOAD");
      }
      if (payload.guardrailPassed !== undefined && typeof payload.guardrailPassed !== "boolean") {
        return fail("INVALID_PAYLOAD");
      }
      if (!deps.scheduleStore) return fail("INTERNAL_ERROR");
      try {
        const item = await deps.scheduleStore.create({
          draftId,
          platform: payload.platform,
          plannedAt:
            typeof payload.plannedAt === "string" ? payload.plannedAt : (payload.plannedAt ?? null),
          guardrailPassed:
            typeof payload.guardrailPassed === "boolean" ? payload.guardrailPassed : undefined,
        });
        return ok({ item });
      } catch (error) {
        return fail(mapScheduleError(error));
      }
    },

    "schedule:reschedule": async (payload) => {
      if (!isRecord(payload)) return fail("INVALID_PAYLOAD");
      const id = nonEmptyString(payload.id);
      if (!id || typeof payload.plannedAt !== "string") return fail("INVALID_PAYLOAD");
      if (!deps.scheduleStore) return fail("INTERNAL_ERROR");
      try {
        const item = await deps.scheduleStore.reschedule(id, payload.plannedAt);
        return ok({ item });
      } catch (error) {
        return fail(mapScheduleError(error));
      }
    },

    "schedule:complete": async (payload) => {
      if (!isRecord(payload)) return fail("INVALID_PAYLOAD");
      const id = nonEmptyString(payload.id);
      if (!id) return fail("INVALID_PAYLOAD");
      if (!deps.scheduleStore) return fail("INTERNAL_ERROR");
      try {
        const item = await deps.scheduleStore.complete(id);
        return ok({ item });
      } catch (error) {
        return fail(mapScheduleError(error));
      }
    },

    "vault:list": async () => ok(deps.vault.listPreviews()),

    "vault:set": async (payload) => {
      if (!isRecord(payload)) return fail("INVALID_PAYLOAD");
      const keyId = nonEmptyString(payload.keyId);
      const secret = nonEmptyString(payload.secret);
      if (!keyId || !secret) return fail("INVALID_PAYLOAD");
      try {
        const preview: StoredSecretPreview = deps.vault.setSecret(keyId, secret);
        await deps.vault.flush();
        return ok(preview);
      } catch {
        return fail("INTERNAL_ERROR");
      }
    },

    "llm:get-config": async () => ok(readLlmConfig()),

    "llm:set-config": async (payload) => {
      if (!isRecord(payload)) return fail("INVALID_PAYLOAD");
      const apiKey = nonEmptyString(payload.apiKey);
      const model = nonEmptyString(payload.model);
      if (!apiKey || !model) return fail("INVALID_PAYLOAD");
      if (payload.baseUrl !== undefined && typeof payload.baseUrl !== "string") {
        return fail("INVALID_PAYLOAD");
      }
      if (
        payload.temperature !== undefined &&
        (typeof payload.temperature !== "number" || !Number.isFinite(payload.temperature))
      ) {
        return fail("INVALID_PAYLOAD");
      }
      const config = {
        model: payload.model,
        baseUrl: typeof payload.baseUrl === "string" ? payload.baseUrl : "",
        temperature:
          typeof payload.temperature === "number" ? payload.temperature : DEFAULT_TEMPERATURE,
      };
      try {
        deps.vault.setSecret(LLM_API_KEY_ID, apiKey);
        deps.vault.setSecret(LLM_CONFIG_ID, JSON.stringify(config));
        await deps.vault.flush();
        return ok(readLlmConfig());
      } catch {
        return fail("INTERNAL_ERROR");
      }
    },

    "llm:test-connection": async (payload) => {
      const record = readOptionalRecord(payload);
      if (!record) return fail("INVALID_PAYLOAD");
      if (record.apiKey !== undefined && typeof record.apiKey !== "string") {
        return fail("INVALID_PAYLOAD");
      }
      if (record.model !== undefined && typeof record.model !== "string") {
        return fail("INVALID_PAYLOAD");
      }
      if (record.baseUrl !== undefined && typeof record.baseUrl !== "string") {
        return fail("INVALID_PAYLOAD");
      }

      const settings = readLlmSettings(deps.vault);
      const apiKey = nonEmptyString(record.apiKey) ?? settings?.apiKey ?? "";
      const model = nonEmptyString(record.model) ?? settings?.model ?? "";
      if (apiKey.trim().length === 0) return fail("MISSING_API_KEY");
      if (model.trim().length === 0) return fail("INVALID_LLM_CONFIG");
      const requestedBaseUrl = typeof record.baseUrl === "string" ? record.baseUrl.trim() : "";
      const baseUrl =
        requestedBaseUrl.length > 0 ? requestedBaseUrl : (settings?.baseUrl ?? "");

      try {
        const probe = deps.probeLlm ?? probeLlmConnection;
        const result = await probe({
          apiKey,
          model,
          baseUrl: baseUrl.length > 0 ? baseUrl : undefined,
        });
        return ok(result);
      } catch (error) {
        if (error instanceof MissingApiKeyError) return fail("MISSING_API_KEY");
        if (error instanceof BriefingConfigError) return fail("INVALID_LLM_CONFIG");
        return fail("INTERNAL_ERROR");
      }
    },

    "briefing:generate": async (payload) => {
      const record = readOptionalRecord(payload);
      if (!record) return fail("INVALID_PAYLOAD");

      const apiKey = deps.vault.getSecret(LLM_API_KEY_ID);
      if (!apiKey) return fail("MISSING_API_KEY");
      const config = readLlmConfig();

      try {
        const snapshots = deps.getSnapshots
          ? await deps.getSnapshots()
          : await deps.snapshotStore.list();
        const briefing: DailyBriefing = await deps.briefingEngine.generate(snapshots, {
          apiKey,
          model: config.model,
          baseUrl: config.baseUrl.length > 0 ? config.baseUrl : undefined,
          temperature: config.temperature,
        });
        let id: string | undefined;
        if (deps.runtime) {
          try {
            id = (await deps.runtime.saveBriefing(briefing)).id;
          } catch (error) {
            console.warn("Unable to persist the generated briefing.", error);
          }
        }
        const response: BriefingResponse = { ...briefing, remainingQuota: deps.ledger.remaining };
        if (id !== undefined) response.id = id;
        return ok<BriefingResponse>(response);
      } catch (error) {
        if (error instanceof MissingApiKeyError) return fail("MISSING_API_KEY");
        if (error instanceof BriefingConfigError) return fail("INVALID_LLM_CONFIG");
        return fail("BRIEFING_FAILED");
      }
    },

    "billing:status": async () =>
      ok<BillingStatus>({
        tier: deps.ledger.tier,
        remaining: deps.ledger.remaining,
        license: activeLicense,
      }),

    "billing:activate": async (payload) => {
      if (!isRecord(payload)) return fail("INVALID_PAYLOAD");
      const token = nonEmptyString(payload.token);
      if (!token) return fail("INVALID_PAYLOAD");
      const verifier = deps.verifyLicenseToken;
      if (!verifier) return fail("LICENSE_NOT_CONFIGURED");

      let claims: LicenseClaims | null;
      try {
        claims = verifier(token);
      } catch {
        return fail("INVALID_LICENSE");
      }
      if (!claims || (claims.tier !== "free" && claims.tier !== "pro")) {
        return fail("INVALID_LICENSE");
      }
      activeLicense = claims;
      deps.ledger.setPlan(claims.tier, claims.monthlyQuota);
      return ok<BillingActivateResponse>({
        valid: true,
        tier: claims.tier,
        remaining: deps.ledger.remaining,
        license: claims,
      });
    },

    "apikeys:list": async () => ok<MaskedApiKey[]>(deps.apiKeyStore.listMasked()),

    "apikeys:issue": async () => {
      try {
        const issued = deps.apiKeyStore.issue();
        return ok<IssuedApiKeyView>({
          id: issued.record.id,
          prefix: issued.record.prefix,
          masked: `${issued.record.prefix}****`,
          plainKey: issued.plainKey,
        });
      } catch {
        return fail("INTERNAL_ERROR");
      }
    },

    "apikeys:revoke": async (payload) => {
      if (!isRecord(payload)) return fail("INVALID_PAYLOAD");
      const id = nonEmptyString(payload.id);
      if (!id) return fail("INVALID_PAYLOAD");
      try {
        return ok({ id, revoked: deps.apiKeyStore.revokeById(id) });
      } catch {
        return fail("INTERNAL_ERROR");
      }
    },

    "workspace:snapshot": async () => {
      try {
        let latestBriefing: RemoteBriefing | null = null;
        let snapshots: RemotePlatformSnapshot[] = [];
        let drafts: WorkspaceDraft[] = [];
        let subagents: RemoteSubagent[] = [];
        let mcpServers: McpServerSummary[] = [];
        let style: WorkspaceStyleView = { exists: false, content: "" };

        if (deps.runtime) {
          latestBriefing = await deps.runtime.latestBriefing();
          snapshots = await deps.runtime.listSnapshots();
          drafts = await deps.runtime.listDrafts();
          const byId = new Map<string, RemoteSubagent>();
          for (const record of await deps.runtime.listSubagents()) byId.set(record.id, record);
          for (const record of deps.runtime.subagents.list()) byId.set(record.id, record);
          subagents = [...byId.values()];
        }
        if (deps.mcp) mcpServers = deps.mcp.listServers();
        if (deps.storage) {
          const content = await deps.storage.readText(STYLE_KEY);
          style = { exists: content !== null, content: content ?? "" };
        }

        const today: WorkspaceTodayView = {
          latestBriefing,
          snapshots,
          tier: deps.ledger.tier,
          remaining: deps.ledger.remaining,
        };
        return ok<WorkspaceSnapshot>({ today, drafts, subagents, mcpServers, style });
      } catch {
        return fail("INTERNAL_ERROR");
      }
    },

    "subagents:start": async (payload) => {
      if (!isRecord(payload) || typeof payload.type !== "string") return fail("INVALID_PAYLOAD");
      const type = payload.type.trim();
      if (type.length < 1 || type.length > MAX_SUBAGENT_TYPE) return fail("INVALID_PAYLOAD");
      if (payload.input !== undefined) {
        let serialized: string | undefined;
        try {
          serialized = JSON.stringify(payload.input);
        } catch {
          return fail("INVALID_PAYLOAD");
        }
        if (typeof serialized === "string" && serialized.length > MAX_SUBAGENT_INPUT) {
          return fail("INVALID_PAYLOAD");
        }
      }
      if (!deps.runtime) return fail("INTERNAL_ERROR");
      try {
        return ok<RemoteSubagent>(await deps.runtime.startSubagent(type, payload.input));
      } catch (error) {
        if (error instanceof SubagentError && error.code === "unknown_type") {
          return fail("UNKNOWN_SUBAGENT");
        }
        return fail("INTERNAL_ERROR");
      }
    },

    "subagents:cancel": async (payload) => {
      if (!isRecord(payload)) return fail("INVALID_PAYLOAD");
      const id = nonEmptyString(payload.id);
      if (!id) return fail("INVALID_PAYLOAD");
      if (!deps.runtime) return fail("INTERNAL_ERROR");
      return ok<SubagentCancelResponse>({ id, cancelled: deps.runtime.subagents.cancel(id) });
    },

    "mcp:import-draft": async (payload) => {
      if (!isRecord(payload)) return fail("INVALID_PAYLOAD");
      const serverId = nonEmptyString(payload.serverId);
      const documentId = nonEmptyString(payload.documentId);
      if (!serverId || !documentId) return fail("INVALID_PAYLOAD");
      if (serverId.length > MAX_MCP_ID_LENGTH || documentId.length > MAX_MCP_ID_LENGTH) {
        return fail("INVALID_PAYLOAD");
      }
      if (payload.title !== undefined && typeof payload.title !== "string") {
        return fail("INVALID_PAYLOAD");
      }
      if (!deps.runtime || !deps.mcp) return fail("MCP_NOT_CONFIGURED");
      try {
        const draft = await deps.runtime.importMcpDraft({
          serverId,
          documentId,
          title: typeof payload.title === "string" ? payload.title : undefined,
        });
        return ok<WorkspaceDraft>(draft);
      } catch (error) {
        if (error instanceof MediaDeskRuntimeError && error.code === "mcp_not_configured") {
          return fail("MCP_NOT_CONFIGURED");
        }
        return fail("MCP_IMPORT_FAILED");
      }
    },

    "mcp:list-servers": async () => {
      if (!deps.mcp) return fail("MCP_NOT_CONFIGURED");
      return ok({ servers: deps.mcp.listServers(), presets: listServerPresets() });
    },

    "mcp:import-json": async (payload) => {
      if (!isRecord(payload) || typeof payload.json !== "string") {
        return fail("INVALID_PAYLOAD");
      }
      let configs: McpServerConfig[];
      try {
        configs = parseMcpServersDocument(payload.json);
      } catch {
        return fail("MCP_INVALID_JSON");
      }
      if (!deps.mcp) return fail("MCP_NOT_CONFIGURED");
      try {
        for (const config of configs) {
          const { config: protectedConfig } = protectConfigSecrets(config, deps.vault);
          deps.mcp.upsertServer(protectedConfig);
        }
        if (deps.dataDir) persistMcpConfigs(deps.dataDir, deps.mcp.listConfigs());
        await deps.vault.flush();
        return ok({ imported: deps.mcp.listServers() });
      } catch (error) {
        if (error instanceof McpClientError && error.code === "invalid_config") {
          return fail("MCP_INVALID_JSON");
        }
        return fail("INTERNAL_ERROR");
      }
    },

    "mcp:save-server": async (payload) => {
      if (!isRecord(payload) || !isRecord(payload.server)) return fail("INVALID_PAYLOAD");
      if (!deps.mcp) return fail("MCP_NOT_CONFIGURED");
      try {
        const { config } = protectConfigSecrets(
          payload.server as unknown as McpServerConfig,
          deps.vault,
        );
        const summary = deps.mcp.upsertServer(config);
        if (deps.dataDir) persistMcpConfigs(deps.dataDir, deps.mcp.listConfigs());
        await deps.vault.flush();
        return ok({ server: summary });
      } catch (error) {
        if (error instanceof McpClientError) return fail("INVALID_PAYLOAD");
        return fail("INTERNAL_ERROR");
      }
    },

    "mcp:remove-server": async (payload) => {
      if (!isRecord(payload)) return fail("INVALID_PAYLOAD");
      const id = nonEmptyString(payload.id);
      if (!id) return fail("INVALID_PAYLOAD");
      if (!deps.mcp) return fail("MCP_NOT_CONFIGURED");
      const removed = deps.mcp.removeServer(id);
      if (deps.dataDir) persistMcpConfigs(deps.dataDir, deps.mcp.listConfigs());
      return ok({ id, removed });
    },

    "mcp:test-connection": async (payload) => {
      if (!isRecord(payload)) return fail("INVALID_PAYLOAD");
      const id = nonEmptyString(payload.id);
      if (!id) return fail("INVALID_PAYLOAD");
      if (!deps.mcp) return fail("MCP_NOT_CONFIGURED");
      try {
        return ok(await deps.mcp.testConnection(id));
      } catch (error) {
        if (error instanceof McpClientError && error.code === "unknown_server") {
          return fail("MCP_UNKNOWN_SERVER");
        }
        return fail("INTERNAL_ERROR");
      }
    },

    "mcp:list-tools": async (payload) => {
      if (!isRecord(payload)) return fail("INVALID_PAYLOAD");
      const id = nonEmptyString(payload.id);
      if (!id) return fail("INVALID_PAYLOAD");
      if (!deps.mcp) return fail("MCP_NOT_CONFIGURED");
      try {
        const tools: McpToolDescriptor[] = await deps.mcp.listTools(id);
        return ok({ serverId: id, tools });
      } catch (error) {
        if (error instanceof McpClientError) {
          if (error.code === "unknown_server") return fail("MCP_UNKNOWN_SERVER");
          if (error.code === "missing_credential") return fail("MCP_SECRET_MISSING");
        }
        return fail("INTERNAL_ERROR");
      }
    },

    "style:save": async (payload) => {
      if (!isRecord(payload)) return fail("INVALID_PAYLOAD");
      if (typeof payload.content !== "string" || payload.content.length > MAX_STYLE_CONTENT) {
        return fail("INVALID_PAYLOAD");
      }
      if (!deps.storage) return fail("INTERNAL_ERROR");
      try {
        await deps.storage.writeText(STYLE_KEY, payload.content);
        return ok<StyleSaveResponse>({ saved: true });
      } catch {
        return fail("INTERNAL_ERROR");
      }
    },

    "drafts:create": async (payload) => {
      const record = readOptionalRecord(payload);
      if (!record) return fail("INVALID_PAYLOAD");
      if (record.title !== undefined && typeof record.title !== "string") {
        return fail("INVALID_PAYLOAD");
      }
      if (record.markdown !== undefined && typeof record.markdown !== "string") {
        return fail("INVALID_PAYLOAD");
      }
      if (!deps.runtime) return fail("INTERNAL_ERROR");
      try {
        const draft = await deps.runtime.createDraft({
          title: typeof record.title === "string" ? record.title : undefined,
          markdown: typeof record.markdown === "string" ? record.markdown : undefined,
        });
        return ok<DraftCreateResponse>({ draft });
      } catch (error) {
        if (error instanceof MediaDeskRuntimeError && error.code === "invalid_payload") {
          return fail("INVALID_PAYLOAD");
        }
        return fail("INTERNAL_ERROR");
      }
    },

    "x:open-composer": async (payload) => {
      if (!isRecord(payload) || typeof payload.text !== "string") {
        return fail("INVALID_PAYLOAD");
      }
      if (!deps.openExternal) return fail("COMPOSER_UNAVAILABLE");
      const text = payload.text.slice(0, 280);
      const url = `https://x.com/compose/post?text=${encodeURIComponent(text)}`;
      try {
        await deps.openExternal(url);
        return ok<OpenComposerResponse>({ opened: true, url });
      } catch {
        return fail("COMPOSER_UNAVAILABLE");
      }
    },

    "studio:edit": studioHandlers?.["studio:edit"] ?? unavailable,
    "studio:render-card": studioHandlers?.["studio:render-card"] ?? unavailable,
    "studio:wechat-theme": studioHandlers?.["studio:wechat-theme"] ?? unavailable,
    "studio:guardrail": studioHandlers?.["studio:guardrail"] ?? unavailable,
    "studio:push-drafts": studioHandlers?.["studio:push-drafts"] ?? unavailable,
    "studio:push-drafts-batch": studioHandlers?.["studio:push-drafts-batch"] ?? unavailable,
    "studio:copy-wechat": studioHandlers?.["studio:copy-wechat"] ?? unavailable,
    "studio:export-cards": studioHandlers?.["studio:export-cards"] ?? unavailable,
    "studio:reveal-export": studioHandlers?.["studio:reveal-export"] ?? unavailable,

    "x:copy-compliant-tweet": async (payload) => {
      const record = readOptionalRecord(payload);
      if (!record) return fail("INVALID_PAYLOAD");
      const hasDraft = record.draftId !== undefined;
      const hasMarkdown = record.markdown !== undefined;
      if (hasDraft === hasMarkdown) return fail("INVALID_PAYLOAD");
      if (record.title !== undefined && typeof record.title !== "string") {
        return fail("INVALID_PAYLOAD");
      }
      if (!deps.clipboard || !deps.openExternal) return fail("COMPOSER_UNAVAILABLE");

      let markdown: string;
      let title: string | undefined;
      if (hasDraft) {
        const draftId = nonEmptyString(record.draftId);
        if (!draftId || !deps.runtime) return fail("INVALID_PAYLOAD");
        try {
          const draft = await deps.runtime.getDraft(draftId);
          markdown = draft.markdown;
          title = typeof record.title === "string" ? record.title : draft.title;
        } catch (error) {
          if (error instanceof MediaDeskRuntimeError && error.code === "draft_not_found") {
            return fail("DRAFT_NOT_FOUND");
          }
          return fail("INTERNAL_ERROR");
        }
      } else {
        if (typeof record.markdown !== "string") return fail("INVALID_PAYLOAD");
        markdown = record.markdown;
        title = typeof record.title === "string" ? record.title : undefined;
      }

      const tweet = buildCompliantTweet({ title, markdown });
      if (tweet.text.trim().length === 0) return fail("TWEET_EMPTY");
      try {
        if (deps.clipboard.writeText) deps.clipboard.writeText(tweet.text);
        else deps.clipboard.write({ text: tweet.text });
        const composerUrl = buildComposerUrl(tweet.text);
        await deps.openExternal(composerUrl);
        return ok({
          copied: true as const,
          text: tweet.text,
          composerUrl,
          warnings: tweet.warnings,
        });
      } catch {
        return fail("COMPOSER_UNAVAILABLE");
      }
    },
  };

  return new Proxy(table, {
    get(target, property, receiver) {
      if (typeof property === "symbol") return Reflect.get(target, property, receiver);
      if (property === "then" || property === "toJSON" || property === "inspect") return undefined;
      if (property in target) return Reflect.get(target, property, receiver);
      return async () => fail("UNKNOWN_CHANNEL");
    },
  }) as IpcHandlers;
}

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

function isMcpServerConfigEntry(value: unknown): value is McpServerConfig {
  if (!isRecord(value)) return false;
  const transport = value.transport ?? value.type;
  return (
    transport === undefined ||
    transport === "stdio" ||
    transport === "http" ||
    transport === "sse" ||
    transport === "streamableHttp"
  );
}

export function persistMcpConfigs(dataDir: string, configs: McpServerConfig[]): string {
  const filePath = path.join(dataDir, MCP_SERVERS_FILE);
  fs.mkdirSync(dataDir, { recursive: true });
  fs.writeFileSync(filePath, serializeMcpServers(configs), "utf8");
  return filePath;
}

function readMcpServerConfigs(filePath: string): McpServerConfig[] {
  let raw: string;
  try {
    raw = fs.readFileSync(filePath, "utf8");
  } catch {
    return [];
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    console.warn("mcp-servers.json is not valid JSON; skipping MCP server registration.");
    return [];
  }

  let entries: Array<[string | undefined, unknown]>;
  if (Array.isArray(parsed)) {
    entries = parsed.map((item) => [undefined, item]);
  } else if (isRecord(parsed) && isRecord(parsed.mcpServers)) {
    entries = Object.entries(parsed.mcpServers);
  } else {
    console.warn("mcp-servers.json must contain an mcpServers map or an array; skipping.");
    return [];
  }

  const configs: McpServerConfig[] = [];
  for (const [id, entry] of entries) {
    if (!isMcpServerConfigEntry(entry)) {
      console.warn(`Skipping invalid MCP server config: ${id ?? "?"}`);
      continue;
    }
    try {
      const document =
        id === undefined
          ? JSON.stringify([entry])
          : JSON.stringify({ mcpServers: { [id]: entry } });
      configs.push(...parseMcpServersDocument(document));
    } catch {
      console.warn(`Skipping invalid MCP server config: ${id ?? "?"}`);
    }
  }
  return configs;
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

export function createDesktopServices(options: CreateDesktopServicesOptions = {}): DesktopServices {
  const now = options.now ?? (() => new Date());
  const dataDir = options.dataDir ?? resolveDataDir();
  const passphrase =
    options.vaultPassphrase ??
    resolveVaultPassphrase({ dataDir, safeStorage: options.safeStorage }).passphrase;
  const vault = new LocalCredentialVault(passphrase, {
    driver: new FileStorageDriver({ rootDir: dataDir }),
  });
  hydrateVaultFromDisk(vault, dataDir);
  const snapshotStore = new SnapshotStore({
    filePath: options.snapshotFilePath ?? path.join(process.cwd(), ".creatorhub", "snapshots.json"),
    now,
  });
  const llmClient = options.llmClient ?? createOpenAiCompatibleClient();
  const briefingEngine = new BriefingEngine(llmClient, now);
  const ledger = new QuotaLedger(options.initialTier ?? "free", options.initialQuota ?? 3);
  const apiKeyStore = new ApiKeyStore();

  const storage = new FileStorageDriver({ rootDir: dataDir });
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
    dataDir,
  };
  if (options.sessions) dependencies.sessions = options.sessions;
  const pageDeps = options.sessions
    ? {
        evaluateInPage: (
          platform: PlatformId,
          url: string,
          script: string,
          evaluateOptions?: { keepOpen?: boolean; timeoutMs?: number },
        ) => options.sessions!.evaluateInPage(platform, url, script, evaluateOptions),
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
  if (pageDeps) {
    const fallbackUploader = options.sessions
      ? createSessionMediaUploader({
          getSession: (platform) => options.sessions!.getContext(platform),
          readAsset: readLocalMediaAsset,
        })
      : undefined;
    dependencies.mediaUploader = createPageContextMediaUploader(pageDeps, fallbackUploader);
  }
  const runtime = new MediaDeskRuntime({
    storage,
    vault,
    mcp,
    now,
    draftTransport,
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
    const prompt = buildChatPrompt({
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
    });
    try {
      const reply = await llmClient.complete(prompt, {
        apiKey: settings.apiKey,
        model: settings.model,
        baseUrl: settings.baseUrl.length > 0 ? settings.baseUrl : undefined,
        temperature: settings.temperature,
        maxTokens: 4096,
        timeoutMs: 60000,
      });
      return { reply: reply.trim() };
    } catch {
      return { reply: "LLM 请求失败，请检查 Base URL、模型与网络后重试。" };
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

  const services: DesktopServices = { ...dependencies, storage, mcp, runtime, schedule };
  if (options.captureCardHtml) services.captureCardHtml = options.captureCardHtml;
  if (options.rendererDir) services.rendererDir = options.rendererDir;

  const licenseSecret = options.licenseSecret ?? process.env.CREATORHUB_LICENSE_SECRET;
  if (typeof licenseSecret === "string" && licenseSecret.length > 0) {
    services.verifyLicenseToken = (token: string) => verifyLicense(token, licenseSecret, now());
  }
  return services;
}

export const SECURE_WEB_PREFERENCES = Object.freeze({
  contextIsolation: true as const,
  nodeIntegration: false as const,
  sandbox: true as const,
  webSecurity: true as const,
});

export function secureWebPreferences(preloadPath: string) {
  return { preload: preloadPath, ...SECURE_WEB_PREFERENCES };
}

export interface WindowChromeOptions {
  backgroundColor: string;
  titleBarStyle?: "hiddenInset";
  trafficLightPosition?: { x: number; y: number };
}

export function windowChromeOptions(platform: string): WindowChromeOptions {
  if (platform === "darwin") {
    return {
      backgroundColor: "#f7f8fa",
      titleBarStyle: "hiddenInset",
      trafficLightPosition: { x: 16, y: 18 },
    };
  }
  return { backgroundColor: "#f7f8fa" };
}

export interface LaunchDesktopAppOptions {
  deps?: DesktopIpcDependencies;
  importElectron?: () => Promise<unknown>;
  preloadPath?: string;
  rendererPath?: string;
  window?: { width: number; height: number; show: boolean };
  onCompanionNotify?: (notification: ScheduleNotification) => void | Promise<void>;
}

export type LaunchResult =
  | { started: true }
  | { started: false; reason: "electron-unavailable" | "invalid-electron-module" };

interface ElectronModuleLike {
  app: {
    whenReady(): Promise<void>;
    on(event: string, listener: () => void): void;
    quit(): void;
  };
  BrowserWindow: new (options: Record<string, unknown>) => {
    loadFile(filePath: string): Promise<void>;
  };
  ipcMain: {
    handle(
      channel: string,
      listener: (event: unknown, payload: unknown) => unknown,
    ): void;
  };
  clipboard?: {
    write(data: { text: string; html?: string }): void;
    writeText?(text: string): void;
  };
  dialog?: {
    showOpenDialog(options: {
      properties: string[];
    }): Promise<{ canceled: boolean; filePaths: string[] }>;
  };
  shell?: {
    showItemInFolder(path: string): void;
    openExternal?(url: string): void | Promise<void>;
  };
  Notification?: {
    isSupported?: () => boolean;
    new (options: { title: string; body: string }): { show: () => void };
  };
  safeStorage?: SafeStorageLike;
}

function asElectronModule(value: unknown): ElectronModuleLike | null {
  if (typeof value !== "object" || value === null) return null;
  const candidate = value as Record<string, unknown>;
  if (typeof candidate.app !== "object" || candidate.app === null) return null;
  if (typeof candidate.BrowserWindow !== "function") return null;
  if (typeof candidate.ipcMain !== "object" || candidate.ipcMain === null) return null;
  return value as ElectronModuleLike;
}

function isSafeStorageLike(value: unknown): value is SafeStorageLike {
  if (typeof value !== "object" || value === null) return false;
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.isEncryptionAvailable === "function" &&
    typeof candidate.encryptString === "function" &&
    typeof candidate.decryptString === "function"
  );
}

function defaultPreloadPath(): string {
  const cjsPath = fileURLToPath(new URL("../preload/index.cjs", import.meta.url));
  if (fs.existsSync(cjsPath)) return cjsPath;
  return fileURLToPath(new URL("../preload/index.js", import.meta.url));
}

function defaultRendererPath(): string {
  return fileURLToPath(new URL("../renderer/index.html", import.meta.url));
}

export async function launchDesktopApp(
  options: LaunchDesktopAppOptions = {},
): Promise<LaunchResult> {
  const importElectron = options.importElectron ?? (() => import("electron"));

  let imported: unknown;
  try {
    imported = await importElectron();
  } catch {
    return { started: false, reason: "electron-unavailable" };
  }
  const electron = asElectronModule(imported);
  if (!electron) return { started: false, reason: "invalid-electron-module" };

  const deps =
    options.deps ??
    (() => {
      const sessions = createElectronSessionCapture(electron);
      const serviceOptions: CreateDesktopServicesOptions = {};
      if (sessions) serviceOptions.sessions = sessions;
      if (isSafeStorageLike(electron.safeStorage)) serviceOptions.safeStorage = electron.safeStorage;
      serviceOptions.scheduleNotify = createElectronNotifier(electron, options.onCompanionNotify);
      return createDesktopServices(serviceOptions);
    })();
  const preloadPath = options.preloadPath ?? defaultPreloadPath();
  const rendererPath = options.rendererPath ?? defaultRendererPath();
  if (!deps.captureCardHtml) {
    deps.captureCardHtml = createElectronCardCapture(electron as unknown as ElectronCaptureModule);
  }
  if (electron.clipboard) deps.clipboard = electron.clipboard;
  if (electron.dialog) {
    const dialog = electron.dialog;
    deps.chooseDirectory = async () => {
      const result = await dialog.showOpenDialog({
        properties: ["openDirectory", "createDirectory"],
      });
      return result.canceled || result.filePaths.length === 0 ? null : result.filePaths[0]!;
    };
  }
  if (electron.shell) {
    const shell = electron.shell;
    deps.revealPath = (target: string) => shell.showItemInFolder(target);
    if (shell.openExternal) deps.openExternal = (url) => shell.openExternal!(url);
  }
  deps.rendererDir = deps.rendererDir ?? path.dirname(rendererPath);
  const handlers = createIpcHandlers(deps);
  const bounds = options.window ?? { width: 1200, height: 800, show: true };

  await electron.app.whenReady();

  (deps as DesktopServices).schedule?.scheduler.start();

  const window = new electron.BrowserWindow({
    ...bounds,
    ...windowChromeOptions(process.platform),
    minWidth: 960,
    minHeight: 640,
    webPreferences: secureWebPreferences(preloadPath),
  });

  for (const channel of IPC_CHANNELS) {
    electron.ipcMain.handle(channel, (_event: unknown, payload: unknown) =>
      handlers[channel](payload),
    );
  }

  await window.loadFile(rendererPath);

  electron.app.on("window-all-closed", () => {
    (deps as DesktopServices).schedule?.dispose();
    if (process.platform !== "darwin") electron.app.quit();
  });

  return { started: true };
}

export interface DesktopBootstrapConfig {
  apiPort: number;
}

export function startHeadlessCore(config: DesktopBootstrapConfig = { apiPort: 47890 }) {
  const ledger = new QuotaLedger("free", 3);
  const keyStore = new ApiKeyStore();
  const server = createLocalApiServer(
    {
      ledger,
      getSnapshots: async () =>
        SUPPORTED_PLATFORMS.map((p) => ({
          platform: p.id,
          accountName: `${p.displayName}-demo`,
          followers: 0,
          viewsLast7d: 0,
          syncedAt: new Date().toISOString(),
        })),
      generateBriefing: async () => "Daily briefing placeholder",
    },
    keyStore,
  );

  // Security redline: bind 127.0.0.1 only.
  server.listen(config.apiPort, "127.0.0.1");
  return { server, ledger, keyStore };
}

if (typeof process.versions.electron === "string") {
  void launchDesktopApp();
}
