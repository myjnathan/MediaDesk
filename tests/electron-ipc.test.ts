import assert from "node:assert/strict";
import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import type { AccountMetricSnapshot, PlatformId } from "../apps/desktop/src/adapters/platforms.ts";
import { SUPPORTED_PLATFORMS } from "../apps/desktop/src/adapters/platforms.ts";
import { ApiKeyStore } from "../apps/desktop/src/api-server/local-api.ts";
import { QuotaLedger } from "../apps/desktop/src/billing/quota-ledger.ts";
import type { BriefingByokConfig, LlmClient } from "../apps/desktop/src/core/briefing-engine.ts";
import { BriefingEngine } from "../apps/desktop/src/core/briefing-engine.ts";
import { SnapshotStore } from "../apps/desktop/src/core/snapshot-store.ts";
import type { LicenseClaims } from "../apps/license-server/src/server.ts";
import { LocalCredentialVault } from "../apps/desktop/src/vault/credential-vault.ts";
import type {
  DesktopIpcDependencies,
  IpcHandlers,
} from "../apps/desktop/src/main/index.ts";
import type { SessionCaptureManager } from "../apps/desktop/src/main/session-capture.ts";
import { DraftUnsupportedError } from "../apps/desktop/src/adapters/draft-push.ts";
import type { MediaAsset } from "../apps/desktop/src/adapters/media-upload.ts";
import {
  SessionExpiredError,
  SessionNotReadyError,
} from "../apps/desktop/src/adapters/session-protocol.ts";
import type {
  SessionContext,
  SessionPhase,
  SessionStatusView,
} from "../apps/desktop/src/adapters/session-protocol.ts";
import {
  SECURE_WEB_PREFERENCES,
  createDesktopServices,
  createIpcHandlers,
  launchDesktopApp,
  secureWebPreferences,
  startHeadlessCore,
  windowChromeOptions,
} from "../apps/desktop/src/main/index.ts";
import type {
  IpcResult,
  StudioAction,
  StudioCardRenderRequest,
  StudioCardRenderResponse,
  StudioCopyWechatResponse,
  StudioEditRequest,
  StudioEditResponse,
  StudioExportCardsResponse,
  StudioRevealExportResponse,
  StudioGuardrailRequest,
  StudioGuardrailResponse,
  StudioPushRequest,
  StudioPushResponse,
  StudioWechatRenderRequest,
  StudioWechatRenderResponse,
  WorkspaceDraft,
  WorkspaceSnapshot,
  DraftTargetPlatform,
} from "../apps/desktop/src/shared/ipc-contract.ts";
import {
  IPC_CHANNELS,
  IPC_ERROR_CODES,
  isIpcChannel,
} from "../apps/desktop/src/shared/ipc-contract.ts";
import type { RemoteSubagent } from "../packages/core/src/contracts/remote-api.ts";
import { MediaDeskRuntime } from "../packages/core/src/facade/media-desk-runtime.ts";
import type { McpClientManager } from "../packages/core/src/mcp-client/manager.ts";
import type {
  McpContentSource,
  McpDraft,
  McpDraftRequest,
  McpServerSummary,
} from "../packages/core/src/mcp-client/index.ts";
import { FileStorageDriver } from "../packages/core/src/storage/storage-driver.ts";
import { MemoryStorageDriver } from "../packages/core/src/storage/storage-driver.ts";
import { ScheduleStore, SCHEDULE_STORAGE_KEY } from "../packages/core/src/schedule/index.ts";
import type { ScheduleNotification } from "../packages/core/src/schedule/index.ts";
import {
  createElectronNotifier,
  createScheduleServices,
} from "../apps/desktop/src/main/schedule.ts";
import type { DraftPushInput, DraftPushTransport } from "../packages/core/src/studio/draft-first.ts";
import type { GuardrailReport } from "../packages/core/src/studio/guardrail.ts";
import {
  LLM_API_KEY_ID,
  LLM_CONFIG_ID,
  registerGuardrailSubagent,
} from "../apps/desktop/src/main/studio.ts";
import {
  createElectronCardCapture,
  renderCardPagesToPng,
} from "../apps/desktop/src/main/card-capture.ts";
import { buildCardPages } from "../packages/core/src/studio/card-renderer.ts";
import { createPreloadApi, installPreloadBridge } from "../apps/desktop/src/preload/index.ts";
import type { SafeStorageLike } from "../apps/desktop/src/main/vault-bootstrap.ts";
import {
  VAULT_PASSPHRASE_FILE,
  resolveVaultPassphrase,
} from "../apps/desktop/src/main/vault-bootstrap.ts";

type Handler = (payload: unknown) => Promise<IpcResult<unknown>>;

function handlerFor(handlers: IpcHandlers, channel: string): Handler {
  return (handlers as unknown as Record<string, Handler>)[channel]!;
}

function expectOk<T>(result: IpcResult<unknown>): T {
  if (!result.ok) {
    assert.fail(`expected ok, got ${JSON.stringify(result)}`);
  }
  return result.data as T;
}

function expectError(result: IpcResult<unknown>): { code: string; message: string } {
  assert.equal(result.ok, false, `expected error, got ${JSON.stringify(result)}`);
  if (result.ok) throw new Error("unexpected success");
  return result.error;
}

function snapshot(platform: PlatformId): AccountMetricSnapshot {
  return {
    platform,
    accountName: `${platform}-account`,
    followers: 10,
    viewsLast7d: 20,
    syncedAt: "2026-12-06T00:00:00Z",
  };
}

interface Harness {
  deps: DesktopIpcDependencies;
  vault: LocalCredentialVault;
  snapshotStore: SnapshotStore;
  ledger: QuotaLedger;
  apiKeyStore: ApiKeyStore;
}

interface HarnessOptions {
  tier?: "free" | "pro";
  quota?: number;
  syncPlatforms?: (platforms: PlatformId[]) => Promise<AccountMetricSnapshot[]>;
  getSnapshots?: () => Promise<AccountMetricSnapshot[]>;
  llmClient?: LlmClient;
  verifyLicenseToken?: (token: string) => LicenseClaims | null;
  sessions?: SessionCaptureManager;
}

async function makeHarness(options: HarnessOptions = {}): Promise<Harness> {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), "creatorhub-ipc-"));
  const vault = new LocalCredentialVault(`test-passphrase-${Math.random()}`);
  const snapshotStore = new SnapshotStore({ filePath: path.join(dir, "snapshots.json") });
  const briefingEngine = new BriefingEngine(
    options.llmClient ?? { complete: async () => "每日简报摘要" },
    () => new Date("2026-12-06T00:00:00Z"),
  );
  const ledger = new QuotaLedger(options.tier ?? "pro", options.quota ?? 5);
  const apiKeyStore = new ApiKeyStore();
  const deps: DesktopIpcDependencies = {
    vault,
    snapshotStore,
    briefingEngine,
    ledger,
    apiKeyStore,
  };
  if (options.syncPlatforms) deps.syncPlatforms = options.syncPlatforms;
  if (options.getSnapshots) deps.getSnapshots = options.getSnapshots;
  if (options.verifyLicenseToken) deps.verifyLicenseToken = options.verifyLicenseToken;
  if (options.sessions) deps.sessions = options.sessions;
  return { deps, vault, snapshotStore, ledger, apiKeyStore };
}

const REPO_ROOT = fileURLToPath(new URL("..", import.meta.url));
const RENDERER_DIR = path.join(REPO_ROOT, "apps/desktop/src/renderer");

// --- Task 1: shared IPC contract ------------------------------------------------

test("IPC contract covers exactly the 45 documented channels", () => {
  const expected = [
    "platforms:list",
    "platforms:sync",
    "platforms:sync-batch",
    "platforms:qr-login",
    "platforms:session-start",
    "platforms:session-status",
    "platforms:session-close",
    "vault:list",
    "vault:set",
    "llm:get-config",
    "llm:set-config",
    "briefing:generate",
    "billing:status",
    "billing:activate",
    "apikeys:list",
    "apikeys:issue",
    "apikeys:revoke",
    "workspace:snapshot",
    "subagents:start",
    "subagents:cancel",
    "mcp:import-draft",
    "mcp:list-servers",
    "mcp:import-json",
    "mcp:save-server",
    "mcp:remove-server",
    "mcp:test-connection",
    "mcp:list-tools",
    "style:save",
    "studio:edit",
    "studio:render-card",
    "studio:wechat-theme",
    "studio:guardrail",
    "studio:push-drafts",
    "studio:push-drafts-batch",
    "studio:copy-wechat",
    "studio:export-cards",
    "studio:reveal-export",
    "x:copy-compliant-tweet",
    "x:open-composer",
    "drafts:create",
    "llm:test-connection",
    "schedule:list",
    "schedule:create",
    "schedule:reschedule",
    "schedule:complete",
  ];
  assert.equal(IPC_CHANNELS.length, expected.length);
  assert.equal(IPC_CHANNELS.length, 45);
  assert.deepEqual([...IPC_CHANNELS].sort(), [...expected].sort());
  assert.equal(new Set(IPC_CHANNELS).size, IPC_CHANNELS.length);
  for (const channel of IPC_CHANNELS) {
    assert.equal(isIpcChannel(channel), true);
  }
});

test("IPC error codes cover exactly the 34 documented codes", () => {
  const expected = [
    "UNKNOWN_CHANNEL",
    "INVALID_PAYLOAD",
    "INTERNAL_ERROR",
    "QUOTA_EXCEEDED",
    "REQUEST_CONFLICT",
    "SYNC_FAILED",
    "VAULT_MISSING_COOKIE",
    "MISSING_API_KEY",
    "INVALID_LLM_CONFIG",
    "BRIEFING_FAILED",
    "INVALID_LICENSE",
    "LICENSE_NOT_CONFIGURED",
    "UNKNOWN_SUBAGENT",
    "MCP_NOT_CONFIGURED",
    "MCP_IMPORT_FAILED",
    "DRAFT_NOT_FOUND",
    "PUSH_NOT_CONFIGURED",
    "RENDER_FAILED",
    "EDIT_FAILED",
    "GUARDRAIL_BLOCKED",
    "SESSION_NOT_READY",
    "SESSION_EXPIRED",
    "HUMAN_ACTION_REQUIRED",
    "DRAFT_UNSUPPORTED",
    "MCP_INVALID_JSON",
    "MCP_UNKNOWN_SERVER",
    "MCP_SECRET_MISSING",
    "CLIPBOARD_UNAVAILABLE",
    "EXPORT_FAILED",
    "PATH_NOT_ALLOWED",
    "SCHEDULE_NOT_FOUND",
    "SCHEDULE_INVALID",
    "TWEET_EMPTY",
    "COMPOSER_UNAVAILABLE",
  ];
  assert.equal(IPC_ERROR_CODES.length, 34);
  assert.deepEqual([...IPC_ERROR_CODES].sort(), [...expected].sort());
  assert.equal(new Set(IPC_ERROR_CODES).size, IPC_ERROR_CODES.length);
});

test("studio request/response shapes are declared for all five channels", () => {
  const edit: StudioEditResponse = {
    draftId: "draft_1",
    content: "# hi",
    title: "标题",
    canUndo: true,
    canRedo: false,
  };
  const card: StudioCardRenderResponse = {
    theme: "apple",
    captured: false,
    pages: [{ index: 0, width: 1080, height: 1440, html: "<html></html>" }],
  };
  const wechat: StudioWechatRenderResponse = { theme: "paper", html: "<h1>x</h1>" };
  const guardrail: StudioGuardrailResponse = {
    platform: "douyin",
    ok: true,
    findings: [],
    counts: { block: 0, warn: 0 },
  };
  const push: StudioPushResponse = {
    draftId: "draft_1",
    platform: "xiaohongshu",
    mode: "drafts",
    autoPublish: false,
  };
  const action: StudioAction = "rewrite";
  assert.equal(edit.canUndo, true);
  assert.equal(card.pages[0]!.width * 4, card.pages[0]!.height * 3);
  assert.equal(wechat.theme, "paper");
  assert.equal(guardrail.ok, true);
  assert.equal(push.autoPublish, false);
  assert.equal(action, "rewrite");

  const editRequest: StudioEditRequest = {
    draftId: "draft_1",
    action: "rewrite",
    message: "更简洁",
    selection: "选段",
  };
  const cardRequest: StudioCardRenderRequest = { markdown: "# hi", theme: "apple" };
  const wechatRequest: StudioWechatRenderRequest = { markdown: "# hi", theme: "paper" };
  const guardrailRequest: StudioGuardrailRequest = {
    markdown: "# hi",
    platform: "xiaohongshu",
    cardPages: [{ width: 1080, height: 1440 }],
  };
  const pushRequest: StudioPushRequest = {
    draftId: "draft_1",
    platform: "douyin",
    cardPages: [{ width: 1080, height: 1440 }],
  };
  assert.equal(editRequest.action, "rewrite");
  assert.equal(cardRequest.theme, "apple");
  assert.equal(wechatRequest.markdown, "# hi");
  assert.equal(guardrailRequest.platform, "xiaohongshu");
  assert.deepEqual(pushRequest.cardPages, [{ width: 1080, height: 1440 }]);
});

// --- Task 8: studio IPC handlers, guardrail subagent, push gate ----------------

const STUDIO_TOKENS_FIXTURE = `
:root {
  --studio-bg: #ffffff;
  --studio-fg: #1d1d1f;
  --studio-muted: #6e6e73;
  --studio-accent: #007aff;
  --studio-rule: #d2d2d7;
  --studio-quote-bg: #f5f5f7;
  --studio-code-bg: #f5f5f7;
  --studio-title: #1d1d1f;
}
.studio-theme-apple { --studio-bg: #ffffff; }
.studio-theme-paper { --studio-bg: #fbf7ef; }
.studio-theme-ink { --studio-bg: #14161a; --studio-fg: #f5f5f7; }
`;

const PNG_DATA_URL =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

interface StudioHarness {
  deps: DesktopIpcDependencies;
  runtime: MediaDeskRuntime;
  storage: FileStorageDriver;
  vault: LocalCredentialVault;
  handlers: IpcHandlers;
  draftId: string;
  pushes: DraftPushInput[];
  prompts: { prompt: string; config: BriefingByokConfig }[];
}

interface StudioHarnessOptions {
  withApiKey?: boolean;
  withTransport?: boolean;
  llmClient?: LlmClient;
  captureCardHtml?: (
    html: string,
    page: { index: number; width: number; height: number },
  ) => Promise<string>;
  draftMarkdown?: string;
  draftTitle?: string;
  styleMarkdown?: string;
  transportError?: Error;
  clipboard?: {
    write(data: { text: string; html?: string }): void;
    writeText?(text: string): void;
  };
  openExternal?: (url: string) => void | Promise<void>;
  chooseDirectory?: () => Promise<string | null>;
  writeFile?: (path: string, data: Uint8Array) => Promise<void>;
  revealPath?: (path: string) => void;
  sessions?: SessionCaptureManager;
  readMediaAsset?: (src: string) => Promise<MediaAsset | null>;
  transportErrorFor?: Partial<Record<string, Error>>;
  scheduleStore?: {
    markReadyForDraft(
      draftId: string,
      platform: DraftTargetPlatform,
      remoteDraftId?: string,
    ): Promise<unknown>;
    markAttentionForDraft(
      draftId: string,
      platform: DraftTargetPlatform,
      reason: string,
    ): Promise<unknown>;
  };
  sleep?: (ms: number) => Promise<void>;
}

async function makeStudioHarness(options: StudioHarnessOptions = {}): Promise<StudioHarness> {
  const base = await makeHarness({ quota: 7 });
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), "creatorhub-studio-"));
  const storage = new FileStorageDriver({ rootDir: dir });
  const rendererDir = await fsp.mkdtemp(path.join(os.tmpdir(), "creatorhub-renderer-"));
  await fsp.writeFile(path.join(rendererDir, "design-tokens.css"), STUDIO_TOKENS_FIXTURE, "utf8");
  if (options.styleMarkdown !== undefined) {
    await storage.writeText("style/STYLE.md", options.styleMarkdown);
  }
  if (options.withApiKey !== false) {
    base.vault.setSecret("llm:apiKey", "sk-test-secret");
    base.vault.setSecret(
      "llm:config",
      JSON.stringify({
        model: "gpt-studio",
        baseUrl: "https://api.example.com/v1",
        temperature: 0.2,
      }),
    );
  }

  const pushes: DraftPushInput[] = [];
  const transport: DraftPushTransport | undefined =
    options.withTransport === false
      ? undefined
      : {
          pushToDraftBox: async (input) => {
            const platformError = options.transportErrorFor?.[input.platform];
            if (platformError) throw platformError;
            if (options.transportError) throw options.transportError;
            pushes.push(input);
            return { remoteDraftId: "remote-1", url: "https://drafts.example.com/remote-1" };
          },
        };

  const prompts: { prompt: string; config: BriefingByokConfig }[] = [];
  const llmClient: LlmClient = options.llmClient ?? {
    complete: async (prompt, config) => {
      prompts.push({ prompt, config });
      return "  改写后的正文  ";
    },
  };

  const source: McpContentSource = {
    listServers: () => [],
    async fetchDocumentAsDraft(input: McpDraftRequest): Promise<McpDraft> {
      return {
        id: `fixture:${input.documentId}`,
        serverId: input.serverId,
        source: "notion",
        sourceDocumentId: input.documentId,
        title: options.draftTitle ?? "原始标题",
        markdown: options.draftMarkdown ?? "# 原始标题\n\n原始正文",
        fetchedAt: "2026-12-06T00:00:00.000Z",
      };
    },
  };

  const runtime = new MediaDeskRuntime({
    storage,
    mcp: source,
    now: () => new Date("2026-12-06T00:00:00.000Z"),
    draftTransport: transport,
  });
  registerGuardrailSubagent(runtime);
  const draft = await runtime.importMcpDraft({ serverId: "fixture", documentId: "page-1" });

  const deps: DesktopIpcDependencies = {
    ...base.deps,
    runtime,
    storage,
    mcp: source as unknown as McpClientManager,
    llmClient,
    rendererDir,
  };
  if (options.captureCardHtml) deps.captureCardHtml = options.captureCardHtml;
  if (options.clipboard) deps.clipboard = options.clipboard;
  if (options.openExternal) deps.openExternal = options.openExternal;
  if (options.chooseDirectory) deps.chooseDirectory = options.chooseDirectory;
  if (options.writeFile) deps.writeFile = options.writeFile;
  if (options.revealPath) deps.revealPath = options.revealPath;
  if (options.sessions) deps.sessions = options.sessions;
  if (options.readMediaAsset) deps.readMediaAsset = options.readMediaAsset;
  if (options.scheduleStore) {
    deps.scheduleStore = options.scheduleStore as unknown as NonNullable<
      DesktopIpcDependencies["scheduleStore"]
    >;
  }
  if (options.sleep) deps.sleep = options.sleep;

  return {
    deps,
    runtime,
    storage,
    vault: base.vault,
    handlers: createIpcHandlers(deps),
    draftId: draft.id,
    pushes,
    prompts,
  };
}

test("studio:edit rewrite injects STYLE.md and the draft prompt into the LLM", async () => {
  const harness = await makeStudioHarness({ styleMarkdown: "语气：克制、少形容词。" });
  const result = expectOk<StudioEditResponse>(
    await harness.handlers["studio:edit"]({
      draftId: harness.draftId,
      action: "rewrite",
      message: "更简洁",
      selection: "原始正文",
    }),
  );

  assert.equal(result.draftId, harness.draftId);
  assert.equal(result.content, "改写后的正文");
  assert.equal(result.canUndo, true);
  assert.equal(result.canRedo, false);

  assert.equal(harness.prompts.length, 1);
  const { prompt, config } = harness.prompts[0]!;
  assert.ok(prompt.includes("【个人风格】"));
  assert.ok(prompt.includes("语气：克制、少形容词。"));
  assert.ok(prompt.includes("【当前草稿】"));
  assert.ok(prompt.includes("原始正文"));
  assert.ok(prompt.includes("【选段】"));
  assert.ok(prompt.includes("【修改要求】\n更简洁"));
  assert.ok(prompt.indexOf("【个人风格】") < prompt.indexOf("【当前草稿】"));
  assert.ok(prompt.indexOf("【当前草稿】") < prompt.indexOf("【选段】"));
  assert.equal(config.apiKey, "sk-test-secret");
  assert.equal(config.model, "gpt-studio");
  assert.ok(!JSON.stringify(result).includes("sk-test-secret"));

  assert.equal((await harness.runtime.getDraft(harness.draftId)).markdown, "改写后的正文");
});

test("studio:edit save, undo and redo persist editor history per draft", async () => {
  const harness = await makeStudioHarness();
  const saved = expectOk<StudioEditResponse>(
    await harness.handlers["studio:edit"]({
      draftId: harness.draftId,
      action: "save",
      title: "改后标题",
      markdown: "# 改后标题\n\n新正文",
    }),
  );
  assert.equal(saved.content, "# 改后标题\n\n新正文");
  assert.equal(saved.title, "改后标题");
  assert.equal(saved.canUndo, true);
  assert.equal(saved.canRedo, false);

  const undone = expectOk<StudioEditResponse>(
    await harness.handlers["studio:edit"]({ draftId: harness.draftId, action: "undo" }),
  );
  assert.equal(undone.content, "# 原始标题\n\n原始正文");
  assert.equal(undone.canUndo, false);
  assert.equal(undone.canRedo, true);
  assert.equal((await harness.runtime.getDraft(harness.draftId)).markdown, "# 原始标题\n\n原始正文");

  const redone = expectOk<StudioEditResponse>(
    await harness.handlers["studio:edit"]({ draftId: harness.draftId, action: "redo" }),
  );
  assert.equal(redone.content, "# 改后标题\n\n新正文");
  assert.equal(redone.canUndo, true);
  assert.equal(redone.canRedo, false);

  const fresh = await makeStudioHarness();
  const freshUndo = expectOk<StudioEditResponse>(
    await fresh.handlers["studio:edit"]({ draftId: fresh.draftId, action: "undo" }),
  );
  assert.equal(freshUndo.content, "# 原始标题\n\n原始正文");
  assert.equal(freshUndo.canUndo, false);
});

test("studio:edit reports invalid payloads, missing drafts, missing keys and empty completions", async () => {
  const harness = await makeStudioHarness();
  assert.equal(
    expectError(
      await harness.handlers["studio:edit"]({ draftId: harness.draftId, action: "bogus" }),
    ).code,
    "INVALID_PAYLOAD",
  );
  assert.equal(
    expectError(
      await harness.handlers["studio:edit"]({
        draftId: "missing",
        action: "save",
        markdown: "x",
      }),
    ).code,
    "DRAFT_NOT_FOUND",
  );

  const noKey = await makeStudioHarness({ withApiKey: false });
  assert.equal(
    expectError(
      await noKey.handlers["studio:edit"]({
        draftId: noKey.draftId,
        action: "rewrite",
        message: "改",
      }),
    ).code,
    "MISSING_API_KEY",
  );

  const empty = await makeStudioHarness({ llmClient: { complete: async () => "   " } });
  assert.equal(
    expectError(
      await empty.handlers["studio:edit"]({
        draftId: empty.draftId,
        action: "rewrite",
        message: "改",
      }),
    ).code,
    "EDIT_FAILED",
  );
});

test("studio:render-card builds 3:4 pages and captures PNGs when a capture is injected", async () => {
  const seen: string[] = [];
  const harness = await makeStudioHarness({
    captureCardHtml: async (html) => {
      seen.push(html);
      return "data:image/png;base64,AAAA";
    },
  });
  const result = expectOk<StudioCardRenderResponse>(
    await harness.handlers["studio:render-card"]({ draftId: harness.draftId, theme: "apple" }),
  );

  assert.equal(result.theme, "apple");
  assert.equal(result.captured, true);
  assert.ok(result.pages.length >= 1);
  for (const [index, page] of result.pages.entries()) {
    assert.equal(page.index, index);
    assert.equal(page.width, 1080);
    assert.equal(page.height, 1440);
    assert.equal(page.width * 4, page.height * 3);
    assert.equal(page.pngDataUrl, "data:image/png;base64,AAAA");
    assert.ok(page.html.includes("Content-Security-Policy"));
    assert.ok(page.html.includes("var(--studio-"));
    assert.ok(!page.html.includes("<script"));
  }
  assert.equal(seen.length, result.pages.length);

  const bare = await makeStudioHarness();
  const uncaptured = expectOk<StudioCardRenderResponse>(
    await bare.handlers["studio:render-card"]({
      markdown: "# 标题\n\n正文",
      title: "标题",
      theme: "ink",
    }),
  );
  assert.equal(uncaptured.captured, false);
  assert.ok(uncaptured.pages.every((page) => page.pngDataUrl === undefined));
  assert.ok(uncaptured.pages[0]!.html.includes("studio-theme-ink"));

  assert.equal(
    expectError(
      await bare.handlers["studio:render-card"]({
        draftId: bare.draftId,
        markdown: "x",
        theme: "apple",
      }),
    ).code,
    "INVALID_PAYLOAD",
  );
  assert.equal(
    expectError(await bare.handlers["studio:render-card"]({ markdown: "x", theme: "neon" })).code,
    "INVALID_PAYLOAD",
  );
  assert.equal(
    expectError(
      await bare.handlers["studio:render-card"]({ draftId: "missing", theme: "apple" }),
    ).code,
    "DRAFT_NOT_FOUND",
  );
});

test("studio:wechat-theme renders semantic HTML with token colors", async () => {
  const harness = await makeStudioHarness();
  const result = expectOk<StudioWechatRenderResponse>(
    await harness.handlers["studio:wechat-theme"]({
      markdown: "# 标题\n\n**粗体**正文",
      title: "标题",
      theme: "paper",
    }),
  );
  assert.equal(result.theme, "paper");
  assert.ok(result.html.includes("<h1"));
  assert.ok(result.html.includes("<strong>粗体</strong>"));
  assert.ok(result.html.includes("style="));
  assert.ok(!result.html.includes("<script"));
  assert.equal(
    expectError(await harness.handlers["studio:wechat-theme"]({ markdown: "x", theme: "bad" }))
      .code,
    "INVALID_PAYLOAD",
  );
});

test("studio:guardrail matches the guardrail subagent report", async () => {
  const harness = await makeStudioHarness();
  const input = {
    draftId: harness.draftId,
    platform: "xiaohongshu",
    title: "原始标题",
    cardPages: [
      { width: 1080, height: 1440 },
      { width: 1000, height: 1000 },
    ],
  };
  const ipc = expectOk<GuardrailReport>(await harness.handlers["studio:guardrail"](input));
  assert.equal(ipc.platform, "xiaohongshu");
  assert.equal(ipc.ok, false);
  assert.ok(ipc.findings.some((finding) => finding.code === "CARD_ASPECT_RATIO"));

  const started = expectOk<RemoteSubagent>(
    await harness.handlers["subagents:start"]({ type: "guardrail", input }),
  );
  let record: RemoteSubagent | undefined;
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const workspace = expectOk<WorkspaceSnapshot>(
      await harness.handlers["workspace:snapshot"](undefined),
    );
    record = workspace.subagents.find((item) => item.id === started.id);
    if (record && TERMINAL_SUBAGENT_STATES.has(record.state)) break;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  assert.deepEqual(record?.result, ipc);

  assert.equal(
    expectError(await harness.handlers["studio:guardrail"]({ markdown: "x", platform: "weibo" }))
      .code,
    "INVALID_PAYLOAD",
  );
});

test("studio:push-drafts enforces the guardrail before invoking the draft transport", async () => {
  const dirty = await makeStudioHarness({
    draftMarkdown: "# 标题\n\n加微信领取福利",
  });
  const blocked = expectError(
    await dirty.handlers["studio:push-drafts"]({ draftId: dirty.draftId, platform: "douyin" }),
  );
  assert.equal(blocked.code, "GUARDRAIL_BLOCKED");
  assert.equal(dirty.pushes.length, 0);

  const harness = await makeStudioHarness();
  const pushed = expectOk<StudioPushResponse>(
    await harness.handlers["studio:push-drafts"]({
      draftId: harness.draftId,
      platform: "xiaohongshu",
    }),
  );
  assert.equal(pushed.mode, "drafts");
  assert.equal(pushed.autoPublish, false);
  assert.equal(pushed.platform, "xiaohongshu");
  assert.equal(pushed.remoteDraftId, "remote-1");
  assert.equal(harness.pushes.length, 1);
  assert.equal(harness.pushes[0]!.platform, "xiaohongshu");
  assert.equal(harness.pushes[0]!.draftId, harness.draftId);
  const persisted = await harness.runtime.getDraft(harness.draftId);
  assert.equal(persisted.status, "pushed");
  assert.equal(persisted.pushMode, "drafts");

  assert.equal(
    expectError(
      await harness.handlers["studio:push-drafts"]({
        draftId: "missing",
        platform: "douyin",
      }),
    ).code,
    "DRAFT_NOT_FOUND",
  );
  assert.equal(
    expectError(
      await harness.handlers["studio:push-drafts"]({
        draftId: harness.draftId,
        platform: "weibo",
      }),
    ).code,
    "INVALID_PAYLOAD",
  );

  const off = await makeStudioHarness({ withTransport: false });
  assert.equal(
    expectError(
      await off.handlers["studio:push-drafts"]({ draftId: off.draftId, platform: "douyin" }),
    ).code,
    "PUSH_NOT_CONFIGURED",
  );
});

test("studio:copy-wechat writes compiled text and html to the clipboard exactly once", async () => {
  const calls: Array<{ text: string; html?: string }> = [];
  const harness = await makeStudioHarness({
    clipboard: {
      write: (data) => {
        calls.push(data);
      },
    },
  });
  const result = expectOk<StudioCopyWechatResponse>(
    await harness.handlers["studio:copy-wechat"]({
      markdown: "# 标题\n\n**粗体**正文",
      title: "标题",
      theme: "apple",
    }),
  );
  assert.equal(calls.length, 1);
  assert.equal(result.copied, true);
  assert.equal(result.html, calls[0]!.html);
  assert.ok(calls[0]!.text.includes("标题"));
  assert.ok(calls[0]!.html!.includes('style="'));
  assert.ok(calls[0]!.html!.includes("<strong"));
  assert.ok(calls[0]!.html!.includes("粗体"));
  assert.deepEqual(result.warnings, []);

  const bare = await makeStudioHarness();
  assert.equal(
    expectError(
      await bare.handlers["studio:copy-wechat"]({ markdown: "正文", theme: "apple" }),
    ).code,
    "CLIPBOARD_UNAVAILABLE",
  );
});

test("studio:export-cards writes numbered PNGs, a single ZIP, and honours cancel", async () => {
  const writes = new Map<string, Uint8Array>();
  const pngDir = await fsp.mkdtemp(path.join(os.tmpdir(), "creatorhub-export-png-"));
  const zipDir = await fsp.mkdtemp(path.join(os.tmpdir(), "creatorhub-export-zip-"));
  let target: string | null = pngDir;
  let chooseCalls = 0;
  const harness = await makeStudioHarness({
    captureCardHtml: async () => PNG_DATA_URL,
    chooseDirectory: async () => {
      chooseCalls += 1;
      return target;
    },
    writeFile: async (filePath, data) => {
      writes.set(filePath, data);
    },
    draftMarkdown: "# 标题\n\n第一页正文",
  });

  const png = expectOk<StudioExportCardsResponse>(
    await harness.handlers["studio:export-cards"]({
      draftId: harness.draftId,
      theme: "apple",
      scale: 1,
      format: "png",
    }),
  );
  assert.equal(png.cancelled, false);
  if (png.cancelled) return;
  assert.equal(png.directory, path.resolve(pngDir));
  assert.equal(png.scale, 1);
  assert.ok(png.pageCount >= 2);
  assert.equal(png.files.length, png.pageCount);
  assert.match(path.basename(png.files[0]!), /^01-.+\.png$/);
  for (const file of png.files) {
    assert.match(path.basename(file), /^\d{2}-.+\.png$/);
    const bytes = writes.get(file)!;
    assert.ok(bytes instanceof Uint8Array);
    assert.deepEqual(Array.from(bytes.subarray(0, 8)), [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  }

  target = zipDir;
  const zip = expectOk<StudioExportCardsResponse>(
    await harness.handlers["studio:export-cards"]({
      draftId: harness.draftId,
      theme: "apple",
      scale: 2,
      format: "zip",
    }),
  );
  assert.equal(zip.cancelled, false);
  if (zip.cancelled) return;
  assert.equal(zip.scale, 2);
  assert.ok(zip.zipPath);
  assert.equal(zip.files.length, 1);
  assert.equal(zip.files[0], zip.zipPath);
  assert.match(zip.zipPath!, /\.zip$/);
  const archive = writes.get(zip.zipPath!)!;
  assert.deepEqual(Array.from(archive.subarray(0, 4)), [0x50, 0x4b, 0x03, 0x04]);

  const beforeCancel = writes.size;
  target = null;
  const cancelled = expectOk<StudioExportCardsResponse>(
    await harness.handlers["studio:export-cards"]({
      draftId: harness.draftId,
      theme: "apple",
      scale: 1,
      format: "png",
    }),
  );
  assert.deepEqual(cancelled, { cancelled: true });
  assert.equal(writes.size, beforeCancel);
});

test("studio:export-cards rejects documents beyond the page ceiling", async () => {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), "creatorhub-export-limit-"));
  let chooseCalls = 0;
  const harness = await makeStudioHarness({
    captureCardHtml: async () => PNG_DATA_URL,
    chooseDirectory: async () => {
      chooseCalls += 1;
      return dir;
    },
    writeFile: async () => {},
  });
  const markdown = Array.from({ length: 4200 }, () => "---").join("\n");
  assert.equal(
    expectError(
      await harness.handlers["studio:export-cards"]({
        markdown,
        title: "超长文档",
        theme: "ink",
        scale: 1,
        format: "png",
      }),
    ).code,
    "EXPORT_FAILED",
  );
  assert.equal(chooseCalls, 0);
});

test("studio:reveal-export only reveals directories registered by a successful export", async () => {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), "creatorhub-reveal-"));
  const revealed: string[] = [];
  const harness = await makeStudioHarness({
    captureCardHtml: async () => PNG_DATA_URL,
    chooseDirectory: async () => dir,
    writeFile: async () => {},
    revealPath: (filePath) => {
      revealed.push(filePath);
    },
  });

  assert.equal(
    expectError(await harness.handlers["studio:reveal-export"]({ path: dir })).code,
    "PATH_NOT_ALLOWED",
  );
  assert.equal(revealed.length, 0);

  const exported = expectOk<StudioExportCardsResponse>(
    await harness.handlers["studio:export-cards"]({
      draftId: harness.draftId,
      theme: "paper",
      scale: 1,
      format: "png",
    }),
  );
  assert.equal(exported.cancelled, false);
  if (exported.cancelled) return;

  const file = exported.files[0]!;
  const revealResult = expectOk<StudioRevealExportResponse>(
    await harness.handlers["studio:reveal-export"]({ path: file }),
  );
  assert.equal(revealResult.revealed, true);
  assert.deepEqual(revealed, [path.resolve(file)]);

  assert.equal(
    expectError(
      await harness.handlers["studio:reveal-export"]({ path: path.join(dir, "..", "escape.png") }),
    ).code,
    "PATH_NOT_ALLOWED",
  );
  assert.equal(
    expectError(await harness.handlers["studio:reveal-export"]({ path: "/tmp" })).code,
    "PATH_NOT_ALLOWED",
  );
});

test("isIpcChannel accepts known channels and rejects unknown values", () => {
  for (const channel of IPC_CHANNELS) {
    assert.equal(isIpcChannel(channel), true);
  }
  for (const bad of ["nope", "", "platforms:list ", 42, null, undefined, {}]) {
    assert.equal(isIpcChannel(bad), false);
  }
});

// --- Task 2: import safety & secure window options -----------------------------

test("main and preload modules import without starting anything under plain Node", () => {
  assert.equal(typeof launchDesktopApp, "function");
  assert.equal(typeof startHeadlessCore, "function");
  assert.equal(typeof createIpcHandlers, "function");
  assert.equal(typeof installPreloadBridge, "function");
  assert.equal(installPreloadBridge(), false);
});

test("secureWebPreferences pins the four security flags and preload path", () => {
  assert.deepEqual(SECURE_WEB_PREFERENCES, {
    contextIsolation: true,
    nodeIntegration: false,
    sandbox: true,
    webSecurity: true,
  });
  assert.deepEqual(secureWebPreferences("/p/preload.js"), {
    preload: "/p/preload.js",
    contextIsolation: true,
    nodeIntegration: false,
    sandbox: true,
    webSecurity: true,
  });
});

test("windowChromeOptions enables hidden inset chrome only on darwin", () => {
  assert.deepEqual(windowChromeOptions("darwin"), {
    backgroundColor: "#f7f8fa",
    titleBarStyle: "hiddenInset",
    trafficLightPosition: { x: 16, y: 18 },
  });
  assert.deepEqual(windowChromeOptions("win32"), { backgroundColor: "#f7f8fa" });
  assert.deepEqual(windowChromeOptions("linux"), { backgroundColor: "#f7f8fa" });
  assert.equal("titleBarStyle" in windowChromeOptions("win32"), false);
  assert.equal("trafficLightPosition" in windowChromeOptions("linux"), false);
});

test("launchDesktopApp spreads platform chrome onto the BrowserWindow options", () => {
  const source = fs.readFileSync(
    new URL("../apps/desktop/src/main/electron-shell.ts", import.meta.url),
    "utf8",
  );
  assert.match(source, /\.\.\.windowChromeOptions\(process\.platform\)/);
  assert.ok(source.includes("webPreferences: secureWebPreferences(preloadPath)"));
});

test("launchDesktopApp maps a throwing or malformed electron import to a closed result", async () => {
  const unavailable = await launchDesktopApp({
    importElectron: async () => {
      throw new Error("no electron binary");
    },
  });
  assert.deepEqual(unavailable, { started: false, reason: "electron-unavailable" });

  const asString = await launchDesktopApp({ importElectron: async () => "/usr/bin/electron" });
  assert.deepEqual(asString, { started: false, reason: "invalid-electron-module" });

  const missingShape = await launchDesktopApp({ importElectron: async () => ({ app: {} }) });
  assert.deepEqual(missingShape, { started: false, reason: "invalid-electron-module" });
});

// --- Task 3: router skeleton, platform list & QR login -------------------------

test("unknown channels return UNKNOWN_CHANNEL without throwing", async () => {
  const { deps } = await makeHarness();
  const handlers = createIpcHandlers(deps);
  const result = await handlerFor(handlers, "totally:unknown")(undefined);
  assert.equal(expectError(result).code, "UNKNOWN_CHANNEL");
});

test("platforms:list returns exactly the eight supported platforms in order", async () => {
  const { deps } = await makeHarness();
  const handlers = createIpcHandlers(deps);
  const platforms = expectOk<Array<{ id: string }>>(await handlers["platforms:list"](undefined));
  assert.deepEqual(
    platforms.map((p) => p.id),
    SUPPORTED_PLATFORMS.map((p) => p.id),
  );
});

test("platforms:qr-login returns login metadata with safe webPreferences", async () => {
  const { deps } = await makeHarness();
  const handlers = createIpcHandlers(deps);
  const meta = expectOk<{
    platform: string;
    url: string;
    window: { webPreferences: Record<string, unknown> };
  }>(await handlers["platforms:qr-login"]({ platform: "douyin" }));
  assert.equal(meta.platform, "douyin");
  assert.equal(typeof meta.url, "string");
  assert.equal(meta.window.webPreferences.contextIsolation, true);
  assert.equal(meta.window.webPreferences.nodeIntegration, false);
  assert.equal(meta.window.webPreferences.sandbox, true);
});

test("platforms:qr-login and platform sync reject malformed payloads", async () => {
  const { deps } = await makeHarness();
  const handlers = createIpcHandlers(deps);
  assert.equal(expectError(await handlers["platforms:qr-login"]({})).code, "INVALID_PAYLOAD");
  assert.equal(
    expectError(await handlers["platforms:qr-login"]({ platform: "myspace" })).code,
    "INVALID_PAYLOAD",
  );
  assert.equal(
    expectError(await handlers["platforms:qr-login"]("douyin")).code,
    "INVALID_PAYLOAD",
  );
});

// --- Task 4: vault and BYOK config --------------------------------------------

test("vault:set stores a secret but only returns a masked preview", async () => {
  const { deps, vault } = await makeHarness();
  const handlers = createIpcHandlers(deps);
  const secret = "platform-cookie-secret-value";
  const preview = expectOk<{ keyId: string; prefix: string; updatedAt: string }>(
    await handlers["vault:set"]({ keyId: "platform:douyin:cookie", secret }),
  );
  assert.equal(preview.keyId, "platform:douyin:cookie");
  assert.ok(preview.prefix.endsWith("****"));
  assert.ok(!JSON.stringify(preview).includes(secret));
  assert.equal(vault.getSecret("platform:douyin:cookie"), secret);

  const listed = expectOk<Array<Record<string, unknown>>>(await handlers["vault:list"](undefined));
  assert.equal(listed.length, 1);
  assert.deepEqual(Object.keys(listed[0]!).sort(), ["keyId", "prefix", "updatedAt"]);
  assert.ok(!JSON.stringify(listed).includes(secret));

  assert.equal(
    expectError(await handlers["vault:set"]({ keyId: "x" })).code,
    "INVALID_PAYLOAD",
  );
});

test("llm config round-trips model/metadata while never returning the plaintext key", async () => {
  const { deps } = await makeHarness();
  const handlers = createIpcHandlers(deps);
  const rawKey = "byok-secret-value-1234567890";

  const before = expectOk<{ configured: boolean }>(await handlers["llm:get-config"](undefined));
  assert.equal(before.configured, false);

  const set = expectOk<{
    configured: boolean;
    model: string;
    baseUrl: string;
    temperature: number;
    apiKeyPreview: string;
  }>(await handlers["llm:set-config"]({ apiKey: rawKey, model: "gpt-demo" }));
  assert.equal(set.configured, true);
  assert.equal(set.model, "gpt-demo");
  assert.equal(set.apiKeyPreview, `${rawKey.slice(0, 4)}****`);
  assert.ok(!JSON.stringify(set).includes(rawKey));

  const after = expectOk<typeof set>(await handlers["llm:get-config"](undefined));
  assert.equal(after.configured, true);
  assert.equal(after.model, "gpt-demo");
  assert.equal(after.baseUrl, "");
  assert.equal(typeof after.temperature, "number");
  assert.equal(after.apiKeyPreview, `${rawKey.slice(0, 4)}****`);
  assert.ok(!JSON.stringify(after).includes(rawKey));

  assert.equal(
    expectError(await handlers["llm:set-config"]({ apiKey: rawKey })).code,
    "INVALID_PAYLOAD",
  );
});

// --- Task 5: platform sync & quota atomicity ----------------------------------

test("platforms:sync charges per platform and persists snapshots", async () => {
  let harnessRef: Harness | undefined;
  const calls: PlatformId[][] = [];
  const harness = await makeHarness({
    quota: 2,
    syncPlatforms: async (platforms) => {
      calls.push([...platforms]);
      const snaps = platforms.map(snapshot);
      for (const item of snaps) await harnessRef!.snapshotStore.save(item);
      return snaps;
    },
  });
  harnessRef = harness;
  const handlers = createIpcHandlers(harness.deps);

  const data = expectOk<{ snapshots: AccountMetricSnapshot[]; remainingQuota: number }>(
    await handlers["platforms:sync"]({ platforms: ["douyin", "x"] }),
  );
  assert.equal(data.snapshots.length, 2);
  assert.equal(data.remainingQuota, 0);
  assert.equal(harness.ledger.remaining, 0);
  assert.deepEqual(calls[0], ["douyin", "x"]);
  const stored = await harness.snapshotStore.list();
  assert.equal(stored.length, 2);
});

test("platforms:sync rolls back the full reservation when one platform fails", async () => {
  const harness = await makeHarness({
    quota: 2,
    syncPlatforms: async (platforms) => {
      void platforms;
      throw new Error("adapter internals cookie=super-secret");
    },
  });
  const handlers = createIpcHandlers(harness.deps);
  const result = await handlers["platforms:sync"]({
    platforms: ["douyin", "x"],
    requestId: "sync-fail-1",
  });
  const error = expectError(result);
  assert.equal(error.code, "SYNC_FAILED");
  assert.ok(!error.message.includes("cookie"));
  assert.ok(!JSON.stringify(result).includes("super-secret"));
  assert.equal(harness.ledger.remaining, 2);
  assert.equal(harness.ledger.getReservationState("sync-fail-1"), "rolled_back");
});

test("platforms:sync rejects unknown platforms and maps missing cookies", async () => {
  const harness = await makeHarness({ quota: 2 });
  const handlers = createIpcHandlers(harness.deps);

  assert.equal(
    expectError(await handlers["platforms:sync"]({ platforms: ["myspace"] })).code,
    "INVALID_PAYLOAD",
  );
  assert.equal(harness.ledger.remaining, 2);

  assert.equal(
    expectError(await handlers["platforms:sync"]({ platforms: ["douyin"] })).code,
    "VAULT_MISSING_COOKIE",
  );
  assert.equal(harness.ledger.remaining, 2);
});

test("platforms:sync is idempotent per requestId and conflicts on rolled-back ids", async () => {
  let fail = true;
  const harness = await makeHarness({
    quota: 2,
    syncPlatforms: async (platforms) => {
      if (fail) throw new Error("boom");
      return platforms.map(snapshot);
    },
  });
  const handlers = createIpcHandlers(harness.deps);

  const first = await handlers["platforms:sync"]({ platforms: ["x"], requestId: "req-1" });
  assert.equal(expectError(first).code, "SYNC_FAILED");
  assert.equal(harness.ledger.remaining, 2);

  const conflict = await handlers["platforms:sync"]({ platforms: ["x"], requestId: "req-1" });
  assert.equal(expectError(conflict).code, "REQUEST_CONFLICT");
  assert.equal(harness.ledger.remaining, 2);

  fail = false;
  const success = expectOk<{ remainingQuota: number }>(
    await handlers["platforms:sync"]({ platforms: ["x"], requestId: "req-2" }),
  );
  assert.equal(success.remainingQuota, 1);
  const replay = expectOk<{ remainingQuota: number }>(
    await handlers["platforms:sync"]({ platforms: ["x"], requestId: "req-2" }),
  );
  assert.equal(replay.remainingQuota, 1);
  assert.equal(harness.ledger.remaining, 1);
});

// --- Task 6: briefing, billing, license --------------------------------------

test("briefing:generate succeeds for free BYOK users, persists, and leaves quota untouched", async () => {
  const rawKey = "byok-secret-value-abcdef";
  const harness = await makeHarness({
    tier: "free",
    quota: 5,
    getSnapshots: async () => [snapshot("douyin")],
  });
  const runtime = new MediaDeskRuntime({ storage: new MemoryStorageDriver() });
  const handlers = createIpcHandlers({ ...harness.deps, runtime });
  await handlers["llm:set-config"]({ apiKey: rawKey, model: "gpt-demo" });

  const data = expectOk<{
    status: string;
    summary: string;
    remainingQuota: number;
    id?: string;
  }>(await handlers["briefing:generate"]({}));
  assert.equal(data.status, "generated");
  assert.equal(data.summary, "每日简报摘要");
  assert.equal(data.remainingQuota, 5);
  assert.equal(harness.ledger.remaining, 5);
  assert.equal(typeof data.id, "string");
  assert.equal((await runtime.latestBriefing())?.id, data.id);
  assert.ok(!JSON.stringify(data).includes(rawKey));
  await runtime.close();
});

test("briefing:generate maps missing key, empty model, and upstream failure without spending quota", async () => {
  const harness = await makeHarness({ quota: 3 });
  const handlers = createIpcHandlers(harness.deps);
  assert.equal(
    expectError(await handlers["briefing:generate"]({})).code,
    "MISSING_API_KEY",
  );
  assert.equal(harness.ledger.remaining, 3);

  const emptyModel = await makeHarness({ quota: 3, getSnapshots: async () => [snapshot("douyin")] });
  emptyModel.vault.setSecret(LLM_API_KEY_ID, "byok-empty-model");
  emptyModel.vault.setSecret(LLM_CONFIG_ID, JSON.stringify({ model: "", baseUrl: "" }));
  assert.equal(
    expectError(await createIpcHandlers(emptyModel.deps)["briefing:generate"]({})).code,
    "INVALID_LLM_CONFIG",
  );

  const rawKey = "byok-secret-value-upstream";
  const failing = await makeHarness({
    quota: 3,
    getSnapshots: async () => [snapshot("douyin")],
    llmClient: {
      complete: async () => {
        throw new Error(`upstream exploded with key ${rawKey}`);
      },
    },
  });
  const failingHandlers = createIpcHandlers(failing.deps);
  await failingHandlers["llm:set-config"]({ apiKey: rawKey, model: "gpt-demo" });
  const result = await failingHandlers["briefing:generate"]({});
  const error = expectError(result);
  assert.equal(error.code, "BRIEFING_FAILED");
  assert.ok(!JSON.stringify(result).includes(rawKey));
  assert.equal(failing.ledger.remaining, 3);
});

test("billing:status reflects tier, remaining quota, and the activated license", async () => {
  const claims: LicenseClaims = {
    userId: "user-1",
    tier: "pro",
    monthlyQuota: 42,
    expiresAt: "2027-01-01T00:00:00.000Z",
  };
  const harness = await makeHarness({
    quota: 5,
    verifyLicenseToken: (token) => (token === "valid-token" ? claims : null),
  });
  const handlers = createIpcHandlers(harness.deps);

  const before = expectOk<{ tier: string; remaining: number; license: unknown }>(
    await handlers["billing:status"](undefined),
  );
  assert.equal(before.tier, "pro");
  assert.equal(before.remaining, 5);
  assert.equal(before.license, null);

  const activated = expectOk<{
    valid: boolean;
    tier: string;
    remaining: number;
    license: LicenseClaims;
  }>(await handlers["billing:activate"]({ token: "valid-token" }));
  assert.equal(activated.valid, true);
  assert.equal(activated.tier, "pro");
  assert.equal(activated.remaining, 42);
  assert.deepEqual(activated.license, claims);

  const after = expectOk<{ tier: string; remaining: number; license: LicenseClaims }>(
    await handlers["billing:status"](undefined),
  );
  assert.equal(after.tier, "pro");
  assert.equal(after.remaining, 42);
  assert.deepEqual(after.license, claims);
});

test("billing:activate maps invalid tokens and unconfigured verification without leaking tokens", async () => {
  const beginner = await makeHarness({ verifyLicenseToken: () => null, quota: 5 });
  const beginnerHandlers = createIpcHandlers(beginner.deps);
  const invalid = await beginnerHandlers["billing:activate"]({ token: "invalid-token" });
  assert.equal(expectError(invalid).code, "INVALID_LICENSE");
  assert.ok(!JSON.stringify(invalid).includes("invalid-token"));
  assert.equal(beginner.ledger.remaining, 5);
  assert.equal(beginner.ledger.tier, "pro");

  const unconfigured = await makeHarness({ quota: 5 });
  const unconfiguredHandlers = createIpcHandlers(unconfigured.deps);
  assert.equal(
    expectError(await unconfiguredHandlers["billing:activate"]({ token: "x" })).code,
    "LICENSE_NOT_CONFIGURED",
  );
  assert.equal(
    expectError(await unconfiguredHandlers["billing:activate"]({})).code,
    "INVALID_PAYLOAD",
  );
});

// --- Task 7: API key management ----------------------------------------------

test("apikeys lifecycle issues once, lists masked, and revokes", async () => {
  const harness = await makeHarness();
  const handlers = createIpcHandlers(harness.deps);

  const issued = expectOk<{ id: string; prefix: string; masked: string; plainKey: string }>(
    await handlers["apikeys:issue"](undefined),
  );
  assert.match(issued.plainKey, /^ch_test_[0-9a-f]{32}$/);
  assert.equal(issued.prefix, issued.plainKey.slice(0, 12));
  assert.equal(issued.masked, `${issued.prefix}****`);

  const listed = expectOk<Array<Record<string, unknown>>>(await handlers["apikeys:list"](undefined));
  assert.equal(listed.length, 1);
  assert.deepEqual(Object.keys(listed[0]!).sort(), [
    "createdAt",
    "id",
    "masked",
    "prefix",
    "revoked",
  ]);
  const serialized = JSON.stringify(listed);
  assert.ok(!serialized.includes(issued.plainKey));
  assert.ok(!serialized.includes("sha256"));

  const revoked = expectOk<{ id: string; revoked: boolean }>(
    await handlers["apikeys:revoke"]({ id: issued.id }),
  );
  assert.equal(revoked.id, issued.id);
  assert.equal(revoked.revoked, true);
  assert.equal(harness.apiKeyStore.verify(issued.plainKey), null);

  assert.equal(expectError(await handlers["apikeys:revoke"]({})).code, "INVALID_PAYLOAD");
});

// --- Task 8: launcher wiring with fake electron -------------------------------

interface FakeElectron {
  module: Record<string, unknown>;
  handles: Map<string, (event: unknown, payload: unknown) => Promise<unknown>>;
  windowOptions: () => Record<string, unknown> | undefined;
  loadedFile: () => string | undefined;
  events: Map<string, (...args: unknown[]) => void>;
  ready: () => boolean;
}

function makeFakeElectron(): FakeElectron {
  const handles = new Map<string, (event: unknown, payload: unknown) => Promise<unknown>>();
  const events = new Map<string, (...args: unknown[]) => void>();
  let options: Record<string, unknown> | undefined;
  let loaded: string | undefined;
  let ready = false;

  class FakeBrowserWindow {
    constructor(opts: Record<string, unknown>) {
      options = opts;
    }
    async loadFile(filePath: string): Promise<void> {
      loaded = filePath;
    }
  }

  const app = {
    whenReady: async () => {
      ready = true;
    },
    on: (event: string, listener: (...args: unknown[]) => void) => {
      events.set(event, listener);
    },
    quit: () => undefined,
  };

  const ipcMain = {
    handle: (channel: string, fn: (event: unknown, payload: unknown) => Promise<unknown>) => {
      handles.set(channel, fn);
    },
  };

  return {
    module: { app, BrowserWindow: FakeBrowserWindow, ipcMain },
    handles,
    windowOptions: () => options,
    loadedFile: () => loaded,
    events,
    ready: () => ready,
  };
}

test("launchDesktopApp creates a locked-down window and registers every channel", async () => {
  const harness = await makeHarness({ quota: 5 });
  const fake = makeFakeElectron();
  const preloadPath = "/secure/preload.cjs";
  const rendererPath = "/app/renderer/index.html";

  const result = await launchDesktopApp({
    deps: harness.deps,
    importElectron: async () => fake.module,
    preloadPath,
    rendererPath,
    window: { width: 1200, height: 800, show: false },
  });
  assert.deepEqual(result, { started: true });
  assert.equal(fake.ready(), true);
  assert.equal(fake.loadedFile(), rendererPath);

  const options = fake.windowOptions()!;
  assert.equal(options.width, 1200);
  assert.equal(options.height, 800);
  assert.equal(options.minWidth, 960);
  assert.equal(options.minHeight, 640);
  assert.equal(options.show, false);
  assert.deepEqual(options.webPreferences, {
    preload: preloadPath,
    contextIsolation: true,
    nodeIntegration: false,
    sandbox: true,
    webSecurity: true,
  });
  assert.equal(fake.events.has("window-all-closed"), true);

  assert.equal(fake.handles.size, IPC_CHANNELS.length);
  for (const channel of IPC_CHANNELS) {
    assert.equal(fake.handles.has(channel), true, `missing handler for ${channel}`);
  }

  const listed = (await fake.handles.get("platforms:list")!(null, undefined)) as IpcResult<unknown>;
  const platforms = expectOk<Array<{ id: string }>>(listed);
  assert.equal(platforms.length, SUPPORTED_PLATFORMS.length);

  assert.equal(typeof harness.deps.captureCardHtml, "function");
  assert.equal(harness.deps.rendererDir, path.dirname(rendererPath));
});

function makeFakeOffscreenElectron() {
  const windows: Array<{
    options: Record<string, unknown>;
    urls: string[];
    captures: number;
    destroyed: boolean;
  }> = [];
  class FakeOffscreenWindow {
    readonly record: (typeof windows)[number];
    readonly webContents: { capturePage(): Promise<{ toDataURL(): string }> };

    constructor(options: Record<string, unknown>) {
      this.record = { options, urls: [], captures: 0, destroyed: false };
      windows.push(this.record);
      this.webContents = {
        capturePage: async () => {
          this.record.captures += 1;
          return {
            toDataURL: () => `data:image/png;base64,page-${this.record.captures}`,
          };
        },
      };
    }

    async loadURL(url: string): Promise<void> {
      this.record.urls.push(url);
    }

    destroy(): void {
      this.record.destroyed = true;
    }
  }
  return { module: { BrowserWindow: FakeOffscreenWindow }, windows };
}

test("createElectronCardCapture uses a locked-down offscreen window per page", async () => {
  const fake = makeFakeOffscreenElectron();
  const capture = createElectronCardCapture(fake.module);

  const dataUrl = await capture("<html>card</html>", { index: 0, width: 1080, height: 1440 });
  assert.equal(dataUrl, "data:image/png;base64,page-1");

  assert.equal(fake.windows.length, 1);
  const window = fake.windows[0]!;
  assert.equal(window.options.width, 1080);
  assert.equal(window.options.height, 1440);
  assert.equal(window.options.show, false);
  assert.deepEqual(window.options.webPreferences, {
    offscreen: true,
    contextIsolation: true,
    nodeIntegration: false,
    sandbox: true,
    webSecurity: true,
  });
  assert.equal(window.urls.length, 1);
  assert.ok(window.urls[0]!.startsWith("data:text/html;charset=utf-8,"));
  assert.equal(window.captures, 1);
  assert.equal(window.destroyed, true);
});

test("renderCardPagesToPng captures every page in order", async () => {
  const pages = buildCardPages({
    markdown: "# 标题\n\n第一段\n\n---\n\n第二页内容",
    title: "标题",
    theme: "apple",
  });
  const calls: number[] = [];
  const dataUrls = await renderCardPagesToPng(
    pages,
    {
      theme: "apple",
      tokens: {
        "--studio-bg": "#ffffff",
        "--studio-fg": "#1d1d1f",
      },
    },
    async (_html, page) => {
      calls.push(page.index);
      return `data:image/png;base64,capture-${page.index}`;
    },
  );
  assert.equal(dataUrls.length, pages.length);
  assert.deepEqual(calls, pages.map((page) => page.index));
  assert.ok(dataUrls.every((url) => url.startsWith("data:image/png;base64,")));
});


// --- Task 9: preload allowlist bridge ----------------------------------------

test("preload bridge forwards allowlisted channels and rejects unknown ones", async () => {
  const calls: Array<[string, unknown]> = [];
  const fakeIpc = {
    invoke: async (channel: string, payload?: unknown) => {
      calls.push([channel, payload]);
      return `forwarded:${channel}`;
    },
  };
  const bridge = createPreloadApi(fakeIpc);

  const forwarded = await bridge.invoke("platforms:list", undefined);
  assert.equal(forwarded, "forwarded:platforms:list");
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0], ["platforms:list", undefined]);

  const blocked = (await bridge.invoke("evil:channel", { x: 1 })) as {
    ok: boolean;
    error: { code: string };
  };
  assert.equal(blocked.ok, false);
  assert.equal(blocked.error.code, "UNKNOWN_CHANNEL");
  assert.equal(calls.length, 1);

  assert.equal(Object.isFrozen(bridge), true);
  assert.deepEqual(Object.keys(bridge), ["invoke"]);
  assert.equal("ipcRenderer" in bridge, false);
  assert.equal("require" in bridge, false);
  assert.equal("process" in bridge, false);
});

// --- Task 10: renderer static assets -----------------------------------------

function readRenderer(file: string): string {
  return fs.readFileSync(path.join(RENDERER_DIR, file), "utf8");
}

test("index.html declares a strict CSP and local assets only", () => {
  const html = readRenderer("index.html");
  assert.ok(html.includes("default-src 'self'"));
  assert.ok(html.includes("connect-src 'none'"));
  assert.ok(html.includes("styles.css"));
  assert.ok(/<script\b[^>]*type="module"[^>]*src="app\.mjs"/.test(html));
  assert.ok(!/<script\b(?![^>]*\bsrc\s*=)[^>]*>/i.test(html), "no inline <script> blocks allowed");
  assert.ok(!/https?:\/\//i.test(html), "no remote URLs allowed");
  for (const id of [
    "platform-grid",
    "btn-sync-all",
    "briefing-output",
    "billing-status",
    "llm-form",
    "api-key-list",
    "api-key-create",
  ]) {
    assert.ok(html.includes(`id="${id}"`), `missing #${id}`);
  }
});

test("app.mjs only uses known channels and safe DOM APIs", () => {
  const source = readRenderer("app.mjs");
  const literals = [
    ...source.matchAll(/["']((?:platforms|vault|llm|briefing|billing|apikeys):[a-z-]+)["']/g),
  ].map((match) => match[1]!);
  assert.ok(literals.length > 0);
  const known = new Set<string>(IPC_CHANNELS);
  for (const literal of literals) {
    assert.ok(known.has(literal), `unknown channel literal ${literal}`);
  }
  for (const required of [
    "platforms:list",
    "platforms:sync",
    "platforms:session-start",
    "briefing:generate",
    "billing:status",
    "llm:get-config",
    "apikeys:list",
    "apikeys:issue",
  ]) {
    assert.ok(literals.includes(required), `missing interaction ${required}`);
  }
  assert.ok(source.includes("btn-qr"));
  assert.ok(!source.includes("eval("));
  assert.ok(!source.includes("new Function"));
  assert.ok(!source.includes("innerHTML"));
});

test("styles.css defines a non-empty responsive platform grid", () => {
  const css = readRenderer("styles.css");
  assert.ok(css.trim().length > 0);
  assert.ok(css.includes("display: grid"));
  assert.ok(css.includes("#platform-grid"));
  assert.ok(!/@import\s+url\(["']?https?:/i.test(css));
});

// --- Slice 2: workspace snapshot, subagents, STYLE.md, MCP import -------------

interface WorkspaceHarness {
  deps: DesktopIpcDependencies;
  runtime: MediaDeskRuntime;
  storage: FileStorageDriver;
  dir: string;
  source: McpContentSource;
}

async function makeWorkspaceHarness(options: { failingImport?: boolean } = {}): Promise<WorkspaceHarness> {
  const base = await makeHarness({ quota: 7 });
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), "creatorhub-workspace-"));
  const storage = new FileStorageDriver({ rootDir: dir });
  const servers: McpServerSummary[] = [
    { id: "notion", name: "Notion", transport: "stdio", preset: "notion", configured: true },
  ];
  const source: McpContentSource = {
    listServers: () => servers.map((server) => ({ ...server })),
    async fetchDocumentAsDraft(input: McpDraftRequest): Promise<McpDraft> {
      if (options.failingImport) {
        throw new Error("upstream rejected token=super-secret-token");
      }
      return {
        id: `notion:${input.documentId}`,
        serverId: input.serverId,
        source: "notion",
        sourceDocumentId: input.documentId,
        title: input.title ?? "Notion 页面",
        markdown: "# 导入内容",
        url: "https://www.notion.so/page",
        fetchedAt: "2026-12-06T00:00:00.000Z",
      };
    },
  };
  const runtime = new MediaDeskRuntime({
    storage,
    mcp: source,
    now: () => new Date("2026-12-06T00:00:00.000Z"),
    generateBriefing: async () => ({
      generatedAt: "2026-12-06T00:00:00.000Z",
      summary: "最新简报",
      model: "gpt-test",
      sourceCount: 2,
      status: "generated",
    }),
    syncPlatforms: async (platforms) =>
      (platforms ?? ["x"]).map((platform) => ({
        platform,
        accountName: `${platform}-account`,
        followers: 1,
        viewsLast7d: 2,
        syncedAt: "2026-12-06T00:00:00.000Z",
      })),
  });
  const deps: DesktopIpcDependencies = {
    ...base.deps,
    runtime,
    storage,
    mcp: source as unknown as McpClientManager,
  };
  return { deps, runtime, storage, dir, source };
}

const TERMINAL_SUBAGENT_STATES = new Set(["succeeded", "failed", "cancelled"]);

async function waitForSnapshotSubagent(
  handlers: IpcHandlers,
  predicate: (record: RemoteSubagent) => boolean,
): Promise<WorkspaceSnapshot> {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const snapshot = expectOk<WorkspaceSnapshot>(await handlers["workspace:snapshot"](undefined));
    if (snapshot.subagents.some(predicate)) return snapshot;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  assert.fail("expected subagent never appeared in workspace snapshot");
}

test("workspace:snapshot aggregates today, drafts, subagents, MCP servers, and style", async () => {
  const harness = await makeWorkspaceHarness();
  const handlers = createIpcHandlers(harness.deps);

  await harness.runtime.generateBriefing();
  await harness.runtime.syncPlatforms(["douyin"]);
  harness.runtime.subagents.register("echo", async (input) => input);
  await harness.runtime.runSubagent("echo", { value: 1 });

  let release: () => void = () => undefined;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  harness.runtime.subagents.register("slow", async () => {
    await gate;
    return "released";
  });
  const live = await harness.runtime.startSubagent("slow", {});

  const snapshot = expectOk<WorkspaceSnapshot>(await handlers["workspace:snapshot"](undefined));
  assert.equal(snapshot.today.latestBriefing?.summary, "最新简报");
  assert.equal(snapshot.today.snapshots.length, 1);
  assert.equal(snapshot.today.tier, "pro");
  assert.equal(snapshot.today.remaining, 7);
  assert.deepEqual(snapshot.mcpServers.map((server) => server.id), ["notion"]);
  assert.equal(snapshot.style.exists, false);
  assert.equal(snapshot.style.content, "");

  const persisted = snapshot.subagents.find((record) => record.type === "echo");
  assert.equal(persisted?.state, "succeeded");
  assert.deepEqual(persisted?.result, { value: 1 });
  assert.equal(snapshot.subagents.find((record) => record.id === live.id)?.state, "running");

  release();
  await harness.runtime.close();
});

test("workspace:snapshot returns empty collections when optional dependencies are missing", async () => {
  const { deps } = await makeHarness({ quota: 3 });
  const handlers = createIpcHandlers(deps);
  const snapshot = expectOk<WorkspaceSnapshot>(await handlers["workspace:snapshot"](undefined));
  assert.equal(snapshot.today.latestBriefing, null);
  assert.deepEqual(snapshot.today.snapshots, []);
  assert.deepEqual(snapshot.drafts, []);
  assert.deepEqual(snapshot.subagents, []);
  assert.deepEqual(snapshot.mcpServers, []);
  assert.deepEqual(snapshot.style, { exists: false, content: "" });
  assert.equal(snapshot.today.tier, "pro");
  assert.equal(snapshot.today.remaining, 3);
});

test("workspace:snapshot never serializes injected vault secrets or MCP secrets", async () => {
  const harness = await makeWorkspaceHarness();
  const secret = "super-secret-token-value";
  harness.deps.vault.setSecret("mcp:notion:token", secret);
  const handlers = createIpcHandlers(harness.deps);
  const snapshot = expectOk<WorkspaceSnapshot>(await handlers["workspace:snapshot"](undefined));
  assert.ok(!JSON.stringify(snapshot).includes(secret));
  assert.deepEqual(Object.keys(snapshot.mcpServers[0]!).sort(), [
    "configured",
    "id",
    "name",
    "preset",
    "transport",
  ]);
  await harness.runtime.close();
});

test("style:save persists STYLE.md across drivers and validates content", async () => {
  const harness = await makeWorkspaceHarness();
  const handlers = createIpcHandlers(harness.deps);

  const content = "# 我的风格\n简洁、克制。\n";
  assert.deepEqual(expectOk(await handlers["style:save"]({ content })), { saved: true });

  const reopened = new FileStorageDriver({ rootDir: harness.dir });
  assert.equal(await reopened.readText("style/STYLE.md"), content);
  const afterSave = expectOk<WorkspaceSnapshot>(await handlers["workspace:snapshot"](undefined));
  assert.deepEqual(afterSave.style, { exists: true, content });

  const maximum = "a".repeat(20000);
  assert.deepEqual(expectOk(await handlers["style:save"]({ content: maximum })), { saved: true });
  assert.equal(
    expectError(await handlers["style:save"]({ content: "b".repeat(20001) })).code,
    "INVALID_PAYLOAD",
  );
  assert.equal(expectError(await handlers["style:save"]({ content: 42 })).code, "INVALID_PAYLOAD");
  assert.equal(expectError(await handlers["style:save"](undefined)).code, "INVALID_PAYLOAD");
  const afterInvalid = expectOk<WorkspaceSnapshot>(await handlers["workspace:snapshot"](undefined));
  assert.equal(afterInvalid.style.content, maximum);

  const { deps } = await makeHarness();
  assert.equal(
    expectError(await createIpcHandlers(deps)["style:save"]({ content: "x" })).code,
    "INTERNAL_ERROR",
  );
  await harness.runtime.close();
});

test("subagents:start launches registered work and exposes the terminal result", async () => {
  const harness = await makeWorkspaceHarness();
  harness.runtime.subagents.register("echo", async (input) => input);
  harness.runtime.subagents.register("chat-reply", async (input) => {
    const message = input && typeof input === "object" && "message" in input
      ? String((input as { message?: unknown }).message ?? "")
      : "";
    return { reply: `回复：${message}` };
  });
  const handlers = createIpcHandlers(harness.deps);

  const started = expectOk<RemoteSubagent>(
    await handlers["subagents:start"]({ type: "echo", input: { ok: true } }),
  );
  assert.equal(typeof started.id, "string");
  assert.equal(started.type, "echo");

  const snapshot = await waitForSnapshotSubagent(
    handlers,
    (record) => record.id === started.id && record.state === "succeeded",
  );
  const finished = snapshot.subagents.find((record) => record.id === started.id);
  assert.deepEqual(finished?.result, { ok: true });

  const chat = expectOk<RemoteSubagent>(
    await handlers["subagents:start"]({ type: "chat-reply", input: { message: "你好" } }),
  );
  const chatSnapshot = await waitForSnapshotSubagent(
    handlers,
    (record) => record.id === chat.id && record.state === "succeeded",
  );
  assert.deepEqual(chatSnapshot.subagents.find((record) => record.id === chat.id)?.result, {
    reply: "回复：你好",
  });

  await harness.runtime.close();
});

test("subagents:start rejects unknown, empty, oversized, and malformed requests", async () => {
  const harness = await makeWorkspaceHarness();
  harness.runtime.subagents.register("echo", async (input) => input);
  const handlers = createIpcHandlers(harness.deps);

  assert.equal(
    expectError(await handlers["subagents:start"]({ type: "missing" })).code,
    "UNKNOWN_SUBAGENT",
  );
  assert.equal(
    expectError(await handlers["subagents:start"]({ type: "   " })).code,
    "INVALID_PAYLOAD",
  );
  assert.equal(
    expectError(await handlers["subagents:start"]({ type: "x".repeat(65) })).code,
    "INVALID_PAYLOAD",
  );
  assert.equal(
    expectError(await handlers["subagents:start"]({ type: "echo", input: "a".repeat(17000) })).code,
    "INVALID_PAYLOAD",
  );
  assert.equal(expectError(await handlers["subagents:start"]("echo")).code, "INVALID_PAYLOAD");
  await harness.runtime.close();
});

test("subagents:cancel cancels running and queued work and reports unknown ids", async () => {
  const harness = await makeWorkspaceHarness();
  let release: () => void = () => undefined;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  harness.runtime.subagents.register("slow", async () => {
    await gate;
    return "released";
  });
  const handlers = createIpcHandlers(harness.deps);

  const handles: RemoteSubagent[] = [];
  for (let index = 0; index < 5; index += 1) {
    handles.push(
      expectOk<RemoteSubagent>(await handlers["subagents:start"]({ type: "slow", input: index })),
    );
  }
  const running = handles[0]!;
  const queued = handles[4]!;
  assert.equal(harness.runtime.subagents.get(running.id)?.state, "running");
  assert.equal(harness.runtime.subagents.get(queued.id)?.state, "queued");

  assert.deepEqual(
    expectOk(await handlers["subagents:cancel"]({ id: queued.id })),
    { id: queued.id, cancelled: true },
  );
  assert.equal(harness.runtime.subagents.get(queued.id)?.state, "cancelled");
  assert.deepEqual(
    expectOk(await handlers["subagents:cancel"]({ id: running.id })),
    { id: running.id, cancelled: true },
  );
  assert.equal(harness.runtime.subagents.get(running.id)?.state, "cancelled");
  assert.deepEqual(
    expectOk(await handlers["subagents:cancel"]({ id: "sub_missing" })),
    { id: "sub_missing", cancelled: false },
  );
  assert.equal(expectError(await handlers["subagents:cancel"]({})).code, "INVALID_PAYLOAD");

  release();
  await harness.runtime.close();
});

test("mcp:import-draft pulls a draft into the next snapshot without write tools", async () => {
  const harness = await makeWorkspaceHarness();
  const handlers = createIpcHandlers(harness.deps);

  const draft = expectOk<WorkspaceDraft>(
    await handlers["mcp:import-draft"]({
      serverId: "notion",
      documentId: "page-1",
      title: "我的页面",
    }),
  );
  assert.equal(draft.source, "notion");
  assert.equal(draft.sourceDocumentId, "page-1");
  assert.equal(draft.title, "我的页面");
  assert.equal(typeof draft.importedAt, "string");

  const snapshot = expectOk<WorkspaceSnapshot>(await handlers["workspace:snapshot"](undefined));
  assert.ok(snapshot.drafts.some((item) => item.id === draft.id));
  assert.deepEqual(Object.keys(snapshot.mcpServers[0]!).sort(), [
    "configured",
    "id",
    "name",
    "preset",
    "transport",
  ]);
  await harness.runtime.close();
});

test("mcp:import-draft maps configuration, payload, and redacted upstream failures", async () => {
  const base = await makeHarness();
  const baseHandlers = createIpcHandlers(base.deps);
  assert.equal(
    expectError(await baseHandlers["mcp:import-draft"]({ serverId: "notion", documentId: "p" })).code,
    "MCP_NOT_CONFIGURED",
  );

  const harness = await makeWorkspaceHarness();
  const handlers = createIpcHandlers(harness.deps);
  assert.equal(
    expectError(await handlers["mcp:import-draft"]({ serverId: "notion", documentId: "" })).code,
    "INVALID_PAYLOAD",
  );
  assert.equal(
    expectError(await handlers["mcp:import-draft"]({ serverId: "x".repeat(257), documentId: "p" })).code,
    "INVALID_PAYLOAD",
  );
  assert.equal(
    expectError(await handlers["mcp:import-draft"]({ serverId: "notion", documentId: "p", title: 7 })).code,
    "INVALID_PAYLOAD",
  );

  const failing = await makeWorkspaceHarness({ failingImport: true });
  const failingResult = await createIpcHandlers(failing.deps)["mcp:import-draft"]({
    serverId: "notion",
    documentId: "page-1",
  });
  assert.equal(expectError(failingResult).code, "MCP_IMPORT_FAILED");
  assert.ok(!JSON.stringify(failingResult).includes("super-secret-token"));

  await harness.runtime.close();
  await failing.runtime.close();
});

test("createDesktopServices chat-reply guides the user when BYOK is not configured", async () => {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), "creatorhub-services-"));
  const services = createDesktopServices({
    dataDir: dir,
    snapshotFilePath: path.join(dir, "snapshots.json"),
    vaultPassphrase: "test-passphrase",
    llmClient: {
      complete: async () => {
        throw new Error("chat-reply must not call the LLM without a key");
      },
    },
  });
  const handlers = createIpcHandlers(services);

  const started = expectOk<RemoteSubagent>(
    await handlers["subagents:start"]({ type: "chat-reply", input: { message: "你好" } }),
  );
  const snapshot = await waitForSnapshotSubagent(
    handlers,
    (record) => record.id === started.id && record.state === "succeeded",
  );
  const result = snapshot.subagents.find((record) => record.id === started.id)?.result as {
    reply: string;
  };
  assert.match(result.reply, /BYOK LLM 配置/);
  assert.ok(!JSON.stringify(result).includes("收到："));
  await services.runtime.close();
});

test("createDesktopServices chat-reply calls the LLM with a contextual deterministic prompt", async () => {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), "creatorhub-services-"));
  let captured: { prompt: string; config: BriefingByokConfig } | undefined;
  const services = createDesktopServices({
    dataDir: dir,
    snapshotFilePath: path.join(dir, "snapshots.json"),
    vaultPassphrase: "test-passphrase",
    llmClient: {
      complete: async (prompt, config) => {
        captured = { prompt, config };
        return "真实回复内容";
      },
    },
  });
  const rawKey = "chat-reply-secret-key";
  services.vault.setSecret(LLM_API_KEY_ID, rawKey);
  services.vault.setSecret(LLM_CONFIG_ID, JSON.stringify({ model: "gpt-test", baseUrl: "" }));
  await services.storage.writeText("style/STYLE.md", "# 我的风格\n保持真诚");
  await services.runtime.saveBriefing({
    status: "generated",
    generatedAt: "2026-12-06T00:00:00.000Z",
    summary: "今日简报内容",
    model: "gpt-test",
    sourceCount: 1,
  });
  await services.runtime.createDraft({ title: "草稿A", markdown: "# 草稿" });
  await services.storage.writeJson("runtime/snapshots.json", [
    {
      id: "snap_1",
      platform: "douyin",
      accountName: "douyin-account",
      followers: 10,
      viewsLast7d: 20,
      syncedAt: "2026-12-06T00:00:00.000Z",
    },
  ]);

  const handlers = createIpcHandlers(services);
  const started = expectOk<RemoteSubagent>(
    await handlers["subagents:start"]({ type: "chat-reply", input: { message: "你好" } }),
  );
  const snapshot = await waitForSnapshotSubagent(
    handlers,
    (record) => record.id === started.id && record.state === "succeeded",
  );
  const result = snapshot.subagents.find((record) => record.id === started.id)?.result as {
    reply: string;
  };
  assert.equal(result.reply, "真实回复内容");
  assert.ok(captured);
  assert.ok(captured.prompt.includes("# 我的风格"));
  assert.ok(captured.prompt.includes("今日简报内容"));
  assert.ok(captured.prompt.includes("douyin-account"));
  assert.ok(captured.prompt.includes("草稿A"));
  assert.ok(captured.prompt.endsWith("你好"));
  assert.equal(captured.config.maxTokens, 4096);
  assert.equal(captured.config.timeoutMs, 60000);
  assert.ok(!JSON.stringify(result).includes(rawKey));
  await services.runtime.close();
});

test("createDesktopServices loads optional mcp-servers.json without leaking secrets", async () => {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), "creatorhub-mcp-config-"));
  const secret = "super-secret-mcp-token";
  await fsp.writeFile(
    path.join(dir, "mcp-servers.json"),
    JSON.stringify([
      {
        id: "notion",
        name: "Notion",
        transport: "stdio",
        command: "npx notion-mcp",
        preset: "notion",
        vaultKeyId: "mcp:notion:token",
        env: { NOTION_TOKEN: secret },
        headers: { Authorization: `Bearer ${secret}` },
      },
      { id: "invalid", transport: "stdio" },
      "not-a-config",
    ]),
    "utf8",
  );

  const services = createDesktopServices({
    dataDir: dir,
    snapshotFilePath: path.join(dir, "snapshots.json"),
    vaultPassphrase: "test-passphrase",
  });
  const servers = services.mcp.listServers();
  assert.deepEqual(servers.map((server) => server.id), ["notion"]);
  assert.equal(servers[0]!.preset, "notion");
  assert.equal(servers[0]!.configured, false);

  const handlers = createIpcHandlers(services);
  const snapshot = expectOk<WorkspaceSnapshot>(await handlers["workspace:snapshot"](undefined));
  assert.deepEqual(snapshot.mcpServers.map((server) => server.id), ["notion"]);
  assert.ok(!JSON.stringify(snapshot).includes(secret));
  for (const server of snapshot.mcpServers) {
    assert.deepEqual(Object.keys(server).sort(), ["configured", "id", "name", "preset", "transport"]);
  }
  await services.runtime.close();
});

test("createDesktopServices tolerates a missing or corrupt mcp-servers.json", async () => {
  const missingDir = await fsp.mkdtemp(path.join(os.tmpdir(), "creatorhub-mcp-missing-"));
  const missing = createDesktopServices({
    dataDir: missingDir,
    snapshotFilePath: path.join(missingDir, "snapshots.json"),
    vaultPassphrase: "test-passphrase",
  });
  assert.deepEqual(missing.mcp.listServers(), []);
  await missing.runtime.close();

  const corruptDir = await fsp.mkdtemp(path.join(os.tmpdir(), "creatorhub-mcp-corrupt-"));
  await fsp.writeFile(path.join(corruptDir, "mcp-servers.json"), "{not json", "utf8");
  const corrupt = createDesktopServices({
    dataDir: corruptDir,
    snapshotFilePath: path.join(corruptDir, "snapshots.json"),
    vaultPassphrase: "test-passphrase",
  });
  assert.deepEqual(corrupt.mcp.listServers(), []);
  await corrupt.runtime.close();
});

test("legacy raw MCP secrets are migrated to the vault and scrubbed from disk on startup", async () => {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), "creatorhub-mcp-legacy-"));
  const notionSecret = "ntn_legacy_raw_key_1234567890";
  const authorization = "Bearer legacy-bearer-secret-abcdef";
  await fsp.writeFile(
    path.join(dir, "mcp-servers.json"),
    JSON.stringify([
      {
        id: "notion-legacy",
        name: "Notion Legacy",
        transport: "stdio",
        command: "npx notion-mcp",
        env: { NOTION_API_KEY: notionSecret },
        headers: { Authorization: authorization },
      },
    ]),
    "utf8",
  );

  const services = createDesktopServices({
    dataDir: dir,
    snapshotFilePath: path.join(dir, "snapshots.json"),
    vaultPassphrase: "legacy-passphrase",
  });
  const handlers = createIpcHandlers(services);

  // Startup must synchronously replace the raw legacy file with placeholders.
  const atStartup = fs.readFileSync(path.join(dir, "mcp-servers.json"), "utf8");
  assert.ok(!atStartup.includes(notionSecret), "raw env secret stayed on disk");
  assert.ok(!atStartup.includes(authorization), "raw header secret stayed on disk");
  assert.ok(atStartup.includes("${vault:mcp:notion-legacy:NOTION_API_KEY}"));
  assert.ok(atStartup.includes("${vault:mcp:notion-legacy:Authorization}"));

  // Saving an unrelated server must not re-serialize any raw secret.
  const saved = expectOk<{ server: { id: string } }>(
    await handlers["mcp:save-server"]({
      server: {
        id: "filesystem",
        name: "Filesystem",
        transport: "stdio",
        command: "npx",
        args: ["-y", "@modelcontextprotocol/server-filesystem", "/tmp"],
      },
    }),
  );
  assert.equal(saved.server.id, "filesystem");

  const onDisk = fs.readFileSync(path.join(dir, "mcp-servers.json"), "utf8");
  assert.ok(!onDisk.includes(notionSecret), "raw env secret re-serialized to disk");
  assert.ok(!onDisk.includes(authorization), "raw header secret re-serialized to disk");
  assert.ok(onDisk.includes("${vault:mcp:notion-legacy:NOTION_API_KEY}"));
  assert.ok(onDisk.includes("${vault:mcp:notion-legacy:Authorization}"));

  // Migrated originals live in the vault so placeholders resolve after restart.
  assert.equal(services.vault.getSecret("mcp:notion-legacy:NOTION_API_KEY"), notionSecret);
  assert.equal(services.vault.getSecret("mcp:notion-legacy:Authorization"), authorization);
  await services.runtime.close();
});

test("LocalCredentialVault secrets persist across desktop service restarts", async () => {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), "creatorhub-vault-restart-"));
  const passphrase = "restart-passphrase";
  const first = createDesktopServices({
    dataDir: dir,
    snapshotFilePath: path.join(dir, "snapshots.json"),
    vaultPassphrase: passphrase,
  });
  const secret = "restart-secret-value-123456";
  first.vault.setSecret("llm:apiKey", secret);
  await first.vault.flush();
  await first.runtime.close();

  const vaultFile = path.join(dir, "vault", "credentials.json");
  const ciphertext = await fsp.readFile(vaultFile, "utf8");
  assert.ok(!ciphertext.includes(secret), "vault file must never store plaintext");

  const second = createDesktopServices({
    dataDir: dir,
    snapshotFilePath: path.join(dir, "snapshots.json"),
    vaultPassphrase: passphrase,
  });
  assert.equal(second.vault.getSecret("llm:apiKey"), secret);
  const previews = second.vault.listPreviews();
  assert.equal(previews.length, 1);
  assert.ok(!JSON.stringify(previews).includes(secret));
  await second.runtime.close();
});

test("resolveVaultPassphrase persists and reloads the encrypted passphrase across restarts", async () => {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), "creatorhub-vault-bootstrap-"));
  const safeStorage: SafeStorageLike = {
    isEncryptionAvailable: () => true,
    encryptString: (value) => Buffer.from(`enc:${value}`, "utf8"),
    decryptString: (value) => value.toString("utf8").replace(/^enc:/, ""),
  };

  const first = resolveVaultPassphrase({
    dataDir: dir,
    env: {},
    safeStorage,
    randomUUID: () => "passphrase-from-first-run",
  });
  assert.deepEqual(first, { passphrase: "passphrase-from-first-run", persisted: true });

  const filePath = path.join(dir, VAULT_PASSPHRASE_FILE);
  assert.equal(await fsp.readFile(filePath, "utf8"), "enc:passphrase-from-first-run");

  const second = resolveVaultPassphrase({
    dataDir: dir,
    env: {},
    safeStorage,
    randomUUID: () => "must-not-be-generated",
  });
  assert.deepEqual(second, { passphrase: "passphrase-from-first-run", persisted: true });
});

test("resolveVaultPassphrase throws without overwriting when an existing file cannot be decrypted", async () => {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), "creatorhub-vault-bootstrap-corrupt-"));
  const filePath = path.join(dir, VAULT_PASSPHRASE_FILE);
  const corrupt = Buffer.from("not-decryptable", "utf8");
  await fsp.writeFile(filePath, corrupt);

  const safeStorage: SafeStorageLike = {
    isEncryptionAvailable: () => true,
    encryptString: (value) => Buffer.from(`enc:${value}`, "utf8"),
    decryptString: () => {
      throw new Error("keychain locked");
    },
  };

  assert.throws(
    () => resolveVaultPassphrase({ dataDir: dir, env: {}, safeStorage }),
    /Failed to decrypt existing vault passphrase file/,
  );
  assert.deepEqual(await fsp.readFile(filePath), corrupt);
});

// --- Slice 4: session IPC channels & sync gating -----------------------------

interface FakeSessions {
  manager: SessionCaptureManager;
  startCalls: PlatformId[];
  closeCalls: PlatformId[];
  setState(
    platform: PlatformId,
    state: SessionPhase,
    challenge?: SessionStatusView["challenge"],
  ): void;
  setContext(context: SessionContext): void;
}

function makeFakeSessions(): FakeSessions {
  const states = new Map<PlatformId, SessionStatusView>();
  const contexts = new Map<PlatformId, SessionContext>();
  const startCalls: PlatformId[] = [];
  const closeCalls: PlatformId[] = [];

  const view = (
    platform: PlatformId,
    state: SessionPhase,
    challenge: SessionStatusView["challenge"] = null,
  ): SessionStatusView => ({
    platform,
    partition: `persist:mediadesk-${platform}`,
    state,
    challenge,
    updatedAt: "2026-12-06T00:00:00.000Z",
  });

  const setState: FakeSessions["setState"] = (platform, state, challenge = null) => {
    states.set(platform, view(platform, state, challenge));
  };

  const manager = {
    async start(platform: PlatformId): Promise<SessionStatusView> {
      startCalls.push(platform);
      setState(platform, "awaiting_user");
      return states.get(platform)!;
    },
    async refresh(platform: PlatformId): Promise<SessionStatusView> {
      return manager.status(platform);
    },
    status(platform: PlatformId): SessionStatusView {
      return states.get(platform) ?? view(platform, "idle");
    },
    async getContext(platform: PlatformId): Promise<SessionContext> {
      const context = contexts.get(platform);
      if (!context) throw new SessionNotReadyError(platform);
      return context;
    },
    async close(platform: PlatformId): Promise<void> {
      closeCalls.push(platform);
      setState(platform, "closed");
    },
    on(): () => void {
      return () => undefined;
    },
  };

  return {
    manager: manager as unknown as SessionCaptureManager,
    startCalls,
    closeCalls,
    setState,
    setContext(context) {
      contexts.set(context.platform, context);
    },
  };
}

function sessionContext(
  platform: PlatformId,
  overrides: Partial<SessionContext> = {},
): SessionContext {
  return {
    platform,
    partition: `persist:mediadesk-${platform}`,
    cookieHeader: "sessionid=session-secret",
    userAgent: "SessionAgent/9.9",
    capturedAt: "2026-12-06T00:00:00.000Z",
    ...overrides,
  };
}

const SESSION_CHANNELS = [
  "platforms:session-start",
  "platforms:session-status",
  "platforms:session-close",
] as const;

test("session IPC channels return views, validate payloads, and require a manager", async () => {
  const sessions = makeFakeSessions();
  const harness = await makeHarness({ sessions: sessions.manager });
  const handlers = createIpcHandlers(harness.deps);

  const started = expectOk<SessionStatusView>(
    await handlers["platforms:session-start"]({ platform: "douyin" }),
  );
  assert.equal(started.state, "awaiting_user");
  assert.equal(started.partition, "persist:mediadesk-douyin");
  assert.deepEqual(sessions.startCalls, ["douyin"]);

  const status = expectOk<SessionStatusView>(
    await handlers["platforms:session-status"]({ platform: "douyin" }),
  );
  assert.equal(status.state, "awaiting_user");

  const closed = expectOk<{ platform: PlatformId; state: string }>(
    await handlers["platforms:session-close"]({ platform: "douyin" }),
  );
  assert.deepEqual(closed, { platform: "douyin", state: "closed" });
  assert.deepEqual(sessions.closeCalls, ["douyin"]);

  for (const channel of SESSION_CHANNELS) {
    assert.equal(expectError(await handlers[channel]({})).code, "INVALID_PAYLOAD");
    assert.equal(
      expectError(await handlers[channel]({ platform: "myspace" })).code,
      "INVALID_PAYLOAD",
    );
    assert.equal(
      expectError(await handlers[channel]({ platform: 42 })).code,
      "INVALID_PAYLOAD",
    );
  }

  const bare = createIpcHandlers((await makeHarness()).deps);
  for (const channel of SESSION_CHANNELS) {
    assert.equal(
      expectError(await bare[channel]({ platform: "douyin" })).code,
      "SESSION_NOT_READY",
    );
  }
});

test("platforms:sync blocks unready sessions before reserving any quota", async () => {
  const cases = [
    { state: "awaiting_user", code: "SESSION_NOT_READY" },
    { state: "human_action_required", code: "HUMAN_ACTION_REQUIRED" },
    { state: "expired", code: "SESSION_EXPIRED" },
  ] as const;
  for (const entry of cases) {
    const sessions = makeFakeSessions();
    sessions.setState(
      "douyin",
      entry.state,
      entry.state === "human_action_required"
        ? { kind: "captcha", reason: "human_verification" }
        : null,
    );
    const harness = await makeHarness({ quota: 2, sessions: sessions.manager });
    const requestId = `session-${entry.state}`;
    const result = await createIpcHandlers(harness.deps)["platforms:sync"]({
      platforms: ["douyin"],
      requestId,
    });
    assert.equal(expectError(result).code, entry.code);
    assert.equal(harness.ledger.remaining, 2);
    assert.equal(harness.ledger.getReservationState(requestId), undefined);
  }
});

test("platforms:sync sends the session cookie/UA and maps 401/403 to SESSION_EXPIRED", async () => {
  const fixture = fs.readFileSync(
    path.join(REPO_ROOT, "tests/fixtures/adapters/live/douyin.json"),
    "utf8",
  );
  const originalFetch = globalThis.fetch;
  const calls: Array<{ url: string; headers: Record<string, string> }> = [];

  try {
    globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
      calls.push({
        url: String(url),
        headers: (init?.headers ?? {}) as Record<string, string>,
      });
      return new Response(fixture, {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }) as typeof fetch;

    const sessions = makeFakeSessions();
    sessions.setState("douyin", "authenticated");
    sessions.setContext(
      sessionContext("douyin", {
        cookieHeader: "sessionid=session-secret",
        userAgent: "SessionAgent/9.9",
      }),
    );
    const harness = await makeHarness({ quota: 2, sessions: sessions.manager });
    const data = expectOk<{ snapshots: AccountMetricSnapshot[]; remainingQuota: number }>(
      await createIpcHandlers(harness.deps)["platforms:sync"]({
        platforms: ["douyin"],
        requestId: "session-ok",
      }),
    );
    assert.equal(data.snapshots[0]!.accountName, "<account>");
    assert.equal(calls.length, 1);
    assert.equal(calls[0]!.headers.Cookie, "sessionid=session-secret");
    assert.equal(calls[0]!.headers["User-Agent"], "SessionAgent/9.9");
    assert.ok(!JSON.stringify(data).includes("session-secret"));
  } finally {
    globalThis.fetch = originalFetch;
  }

  for (const status of [401, 403]) {
    const original = globalThis.fetch;
    try {
      globalThis.fetch = (async () =>
        new Response("", { status })) as typeof fetch;
      const sessions = makeFakeSessions();
      sessions.setState("douyin", "authenticated");
      sessions.setContext(sessionContext("douyin"));
      const harness = await makeHarness({ quota: 2, sessions: sessions.manager });
      const requestId = `session-${status}`;
      const result = await createIpcHandlers(harness.deps)["platforms:sync"]({
        platforms: ["douyin"],
        requestId,
      });
      assert.equal(expectError(result).code, "SESSION_EXPIRED");
      assert.equal(harness.ledger.remaining, 2);
      assert.equal(harness.ledger.getReservationState(requestId), "rolled_back");
    } finally {
      globalThis.fetch = original;
    }
  }
});

test("platforms:sync falls back to the vault cookie when no session is authenticated", async () => {
  const fixture = fs.readFileSync(
    path.join(REPO_ROOT, "tests/fixtures/adapters/live/douyin.json"),
    "utf8",
  );
  const originalFetch = globalThis.fetch;
  let seenCookie: string | undefined;
  try {
    globalThis.fetch = (async (_url: string | URL | Request, init?: RequestInit) => {
      seenCookie = ((init?.headers ?? {}) as Record<string, string>).Cookie;
      return new Response(fixture, {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }) as typeof fetch;

    const sessions = makeFakeSessions();
    const harness = await makeHarness({ quota: 2, sessions: sessions.manager });
    harness.vault.setSecret("platform:douyin:cookie", "vault-cookie=1");
    const data = expectOk<{ snapshots: AccountMetricSnapshot[] }>(
      await createIpcHandlers(harness.deps)["platforms:sync"]({
        platforms: ["douyin"],
        requestId: "vault-fallback",
      }),
    );
    assert.equal(data.snapshots.length, 1);
    assert.equal(seenCookie, "vault-cookie=1");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("platforms:sync-batch isolates a 401 platform and persists successful snapshots", async () => {
  const harness = await makeHarness({ quota: 5 });
  harness.deps.sleep = async () => {};
  harness.deps.syncPlatforms = async (platforms) => {
    const platform = platforms[0]!;
    if (platform === "douyin") throw new SessionExpiredError(platform);
    return [snapshot(platform)];
  };
  const data = expectOk<{
    results: Array<{
      platform: PlatformId;
      status: string;
      snapshot?: AccountMetricSnapshot;
      errorCode?: string;
    }>;
    remainingQuota: number;
  }>(
    await createIpcHandlers(harness.deps)["platforms:sync-batch"]({
      platforms: ["douyin", "xiaohongshu", "wechat-mp"],
      requestId: "batch-one",
    }),
  );

  assert.equal(data.results.length, 3);
  assert.deepEqual(data.results.map((result) => result.platform), [
    "douyin",
    "xiaohongshu",
    "wechat-mp",
  ]);
  assert.equal(data.results[0]!.status, "session_expired");
  assert.equal(data.results[0]!.errorCode, "SESSION_EXPIRED");
  assert.equal(data.results[0]!.snapshot, undefined);
  assert.equal(data.results[1]!.status, "succeeded");
  assert.equal(data.results[2]!.status, "succeeded");
  assert.equal(data.remainingQuota, 3);

  const stored = await harness.snapshotStore.list();
  assert.deepEqual(stored.map((item) => item.platform).sort(), ["wechat-mp", "xiaohongshu"]);
  assert.equal(harness.ledger.getReservationState("batch-one:douyin"), "rolled_back");
  assert.equal(harness.ledger.getReservationState("batch-one:xiaohongshu"), "committed");
  assert.equal(harness.ledger.getReservationState("batch-one:wechat-mp"), "committed");
});

test("platforms:sync-batch runs serially with jitter in [800,1500]", async () => {
  const events: string[] = [];
  const slept: number[] = [];
  const harness = await makeHarness({ quota: 5 });
  harness.deps.random = () => 0.5;
  harness.deps.sleep = async (ms) => {
    slept.push(ms);
    events.push("sleep");
  };
  harness.deps.syncPlatforms = async (platforms) => {
    const platform = platforms[0]!;
    events.push(`start:${platform}`);
    events.push(`end:${platform}`);
    return [snapshot(platform)];
  };

  expectOk(
    await createIpcHandlers(harness.deps)["platforms:sync-batch"]({
      platforms: ["douyin", "xiaohongshu", "wechat-mp"],
      requestId: "batch-serial",
    }),
  );

  assert.deepEqual(events, [
    "start:douyin",
    "end:douyin",
    "sleep",
    "start:xiaohongshu",
    "end:xiaohongshu",
    "sleep",
    "start:wechat-mp",
    "end:wechat-mp",
  ]);
  assert.equal(slept.length, 2);
  for (const delay of slept) {
    assert.ok(delay >= 800 && delay <= 1500, `delay ${delay} out of range`);
  }
});

test("platforms:sync-batch validates payloads and unready sessions without reserving quota", async () => {
  const harness = await makeHarness({ quota: 5 });
  for (const payload of [
    { platforms: ["unknown"] },
    { platforms: ["douyin"], requestId: 42 },
    { platforms: "douyin" },
  ]) {
    const result = await createIpcHandlers(harness.deps)["platforms:sync-batch"](payload);
    assert.equal(expectError(result).code, "INVALID_PAYLOAD");
  }
  assert.equal(harness.ledger.remaining, 5);

  const sessions = makeFakeSessions();
  sessions.setState("douyin", "awaiting_user");
  const sessionHarness = await makeHarness({ quota: 5, sessions: sessions.manager });
  const data = expectOk<{ results: Array<{ platform: PlatformId; status: string }> }>(
    await createIpcHandlers(sessionHarness.deps)["platforms:sync-batch"]({
      platforms: ["douyin"],
      requestId: "batch-unready",
    }),
  );
  assert.equal(data.results[0]!.status, "session_not_ready");
  assert.equal(sessionHarness.ledger.remaining, 5);
});

test("studio:push-drafts-batch rewrites media before guardrail and pushing", async () => {
  const originalFetch = globalThis.fetch;
  const uploads: Array<{ url: string; headers: Record<string, string> }> = [];
  try {
    globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
      uploads.push({
        url: String(url),
        headers: (init?.headers ?? {}) as Record<string, string>,
      });
      return new Response(
        JSON.stringify({ url: "https://mp.weixin.qq.com/cgi-bin/media/a.png" }),
        {
          status: 200,
          headers: { "content-type": "application/json" },
        },
      );
    }) as typeof fetch;

    const sessions = makeFakeSessions();
    sessions.setState("wechat-mp", "authenticated");
    sessions.setContext(
      sessionContext("wechat-mp", { cookieHeader: "sessionid=media-secret" }),
    );
    const harness = await makeStudioHarness({
      draftMarkdown: "# 标题\n\n![封面](local://cover.png)",
      sessions: sessions.manager,
      readMediaAsset: async () => ({
        bytes: new Uint8Array([1, 2, 3]),
        fileName: "cover.png",
        contentType: "image/png",
      }),
      sleep: async () => {},
    });

    const data = expectOk<{
      draftId: string;
      results: Array<{ platform: string; status: string; warnings?: Array<{ code: string }> }>;
    }>(
      await harness.handlers["studio:push-drafts-batch"]({
        draftId: harness.draftId,
        platforms: ["wechat-mp"],
      }),
    );

    assert.deepEqual(data.results.map((result) => result.status), ["pushed"]);
    assert.equal(data.results[0]!.warnings, undefined);
    assert.equal(uploads.length, 1);
    assert.ok(uploads[0]!.url.includes("mp.weixin.qq.com"));
    assert.equal(uploads[0]!.headers.Cookie, "sessionid=media-secret");
    assert.equal(harness.pushes.length, 1);
    assert.ok(harness.pushes[0]!.markdown.includes("https://mp.weixin.qq.com/cgi-bin/media/a.png"));
    assert.ok(!harness.pushes[0]!.markdown.includes("local://"));
    assert.ok(!JSON.stringify(data).includes("media-secret"));
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("studio:push-drafts-batch keeps the original image and warns when no session is available", async () => {
  const harness = await makeStudioHarness({
    draftMarkdown: "![封面](local://cover.png)",
    sleep: async () => {},
  });
  const data = expectOk<{
    results: Array<{ platform: string; status: string; warnings?: Array<{ code: string; src: string }> }>;
  }>(
    await harness.handlers["studio:push-drafts-batch"]({
      draftId: harness.draftId,
      platforms: ["xiaohongshu"],
    }),
  );
  assert.equal(data.results[0]!.status, "pushed");
  assert.equal(data.results[0]!.warnings?.[0]?.code, "MEDIA_SESSION_UNAVAILABLE");
  assert.equal(data.results[0]!.warnings?.[0]?.src, "local://cover.png");
  assert.ok(harness.pushes[0]!.markdown.includes("local://cover.png"));
});

test("studio:push-drafts-batch returns copy_required for X without calling the transport", async () => {
  const harness = await makeStudioHarness({ sleep: async () => {} });
  const data = expectOk<{ results: Array<{ platform: string; status: string }> }>(
    await harness.handlers["studio:push-drafts-batch"]({
      draftId: harness.draftId,
      platforms: ["x"],
    }),
  );
  assert.equal(data.results[0]!.status, "copy_required");
  assert.equal(harness.pushes.length, 0);
});

test("studio:push-drafts-batch isolates failures and updates schedule state", async () => {
  const ready: Array<{ draftId: string; platform: string; remoteDraftId?: string }> = [];
  const attention: Array<{ draftId: string; platform: string; reason: string }> = [];
  const harness = await makeStudioHarness({
    transportErrorFor: { "wechat-mp": new SessionExpiredError("wechat-mp") },
    scheduleStore: {
      markReadyForDraft: async (draftId, platform, remoteDraftId) => {
        ready.push({ draftId, platform, remoteDraftId });
        return [];
      },
      markAttentionForDraft: async (draftId, platform, reason) => {
        attention.push({ draftId, platform, reason });
        return [];
      },
    },
    sleep: async () => {},
  });

  const data = expectOk<{ results: Array<{ platform: string; status: string; errorCode?: string }> }>(
    await harness.handlers["studio:push-drafts-batch"]({
      draftId: harness.draftId,
      platforms: ["wechat-mp", "douyin"],
    }),
  );

  assert.deepEqual(data.results.map((result) => result.status), [
    "session_expired",
    "pushed",
  ]);
  assert.equal(data.results[0]!.errorCode, "SESSION_EXPIRED");
  assert.equal(harness.pushes.length, 1);
  assert.equal(harness.pushes[0]!.platform, "douyin");
  assert.deepEqual(ready, [
    { draftId: harness.draftId, platform: "douyin", remoteDraftId: "remote-1" },
  ]);
  assert.deepEqual(attention, [
    { draftId: harness.draftId, platform: "wechat-mp", reason: "session_expired" },
  ]);
});

test("studio:push-drafts-batch validates its payload", async () => {
  const harness = await makeStudioHarness({ sleep: async () => {} });
  for (const payload of [
    { platforms: ["douyin"] },
    { draftId: harness.draftId },
    { draftId: harness.draftId, platforms: [] },
    { draftId: harness.draftId, platforms: ["unknown"] },
  ]) {
    const result = await harness.handlers["studio:push-drafts-batch"](payload);
    assert.equal(expectError(result).code, "INVALID_PAYLOAD");
  }
  assert.equal(harness.pushes.length, 0);
});

test("x:copy-compliant-tweet copies once and opens the encoded composer without network", async () => {
  const originalFetch = globalThis.fetch;
  let fetches = 0;
  globalThis.fetch = (async () => {
    fetches += 1;
    throw new Error("unexpected network request");
  }) as typeof fetch;
  try {
    const written: string[] = [];
    const opened: string[] = [];
    const harness = await makeStudioHarness({
      draftMarkdown: "# 标题\n\n看看 https://example.com/a 这个内容",
      clipboard: {
        write: () => {},
        writeText: (text) => written.push(text),
      },
      openExternal: async (url) => {
        opened.push(url);
      },
    });

    const data = expectOk<{
      copied: true;
      text: string;
      composerUrl: string;
      warnings: Array<{ code: string }>;
    }>(
      await harness.handlers["x:copy-compliant-tweet"]({
        draftId: harness.draftId,
      }),
    );

    assert.equal(data.copied, true);
    assert.equal(written.length, 1);
    assert.equal(written[0], data.text);
    assert.ok(!data.text.includes("https://example.com/a"));
    assert.equal(
      data.composerUrl,
      `https://x.com/intent/tweet?text=${encodeURIComponent(data.text)}`,
    );
    assert.deepEqual(opened, [data.composerUrl]);
    assert.equal(data.warnings[0]?.code, "LINK_STRIPPED");
    assert.equal(fetches, 0);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("x:copy-compliant-tweet rejects empty text, missing tooling, and invalid payloads", async () => {
  const clipboardWrites: string[] = [];
  const opened: string[] = [];
  const empty = await makeStudioHarness({
    draftMarkdown: "   ",
    clipboard: { write: () => {}, writeText: (text) => clipboardWrites.push(text) },
    openExternal: async (url) => {
      opened.push(url);
    },
  });
  assert.equal(
    expectError(await empty.handlers["x:copy-compliant-tweet"]({ markdown: "   " })).code,
    "TWEET_EMPTY",
  );
  assert.equal(clipboardWrites.length, 0);
  assert.equal(opened.length, 0);

  const missingTooling = await makeStudioHarness({ draftMarkdown: "正文" });
  assert.equal(
    expectError(
      await missingTooling.handlers["x:copy-compliant-tweet"]({ markdown: "正文" }),
    ).code,
    "COMPOSER_UNAVAILABLE",
  );

  const harness = await makeStudioHarness({
    draftMarkdown: "正文",
    clipboard: { write: () => {}, writeText: (text) => clipboardWrites.push(text) },
    openExternal: async (url) => {
      opened.push(url);
    },
  });
  for (const payload of [{}, { draftId: harness.draftId, markdown: "正文" }, { markdown: 42 }]) {
    assert.equal(
      expectError(await harness.handlers["x:copy-compliant-tweet"](payload)).code,
      "INVALID_PAYLOAD",
    );
  }
});

test("drafts:create creates a local draft and rejects invalid or oversized payloads", async () => {
  const runtime = new MediaDeskRuntime({ storage: new MemoryStorageDriver() });
  const harness = await makeHarness();
  const handlers = createIpcHandlers({ ...harness.deps, runtime });

  const blank = expectOk<{ draft: WorkspaceDraft }>(await handlers["drafts:create"]({}));
  assert.ok(blank.draft.id.startsWith("draft_"));
  assert.equal(blank.draft.title, "未命名草稿");
  assert.equal(blank.draft.source, "local");
  assert.equal(blank.draft.serverId, "");

  const second = expectOk<{ draft: WorkspaceDraft }>(
    await handlers["drafts:create"]({ title: "我的草稿", markdown: "# 正文" }),
  );
  assert.notEqual(second.draft.id, blank.draft.id);
  assert.equal(second.draft.title, "我的草稿");
  assert.equal((await runtime.listDrafts()).length, 2);

  assert.equal(
    expectError(await handlers["drafts:create"]({ title: 42 })).code,
    "INVALID_PAYLOAD",
  );
  assert.equal(
    expectError(await handlers["drafts:create"]({ markdown: "x".repeat(20001) })).code,
    "INVALID_PAYLOAD",
  );
  assert.equal(
    expectError(await handlers["drafts:create"]("nope")).code,
    "INVALID_PAYLOAD",
  );

  const bare = await makeHarness();
  assert.equal(
    expectError(await createIpcHandlers(bare.deps)["drafts:create"]({})).code,
    "INTERNAL_ERROR",
  );
  await runtime.close();
});

test("llm:test-connection probes the injected client, falls back to the vault, and validates input", async () => {
  const harness = await makeHarness();
  let captured: { apiKey: string; model: string; baseUrl?: string } | undefined;
  const handlers = createIpcHandlers({
    ...harness.deps,
    probeLlm: async (config) => {
      captured = config;
      return { ok: true, latencyMs: 15, model: config.model, status: 200 };
    },
  });

  assert.equal(
    expectError(await handlers["llm:test-connection"]({})).code,
    "MISSING_API_KEY",
  );
  assert.equal(
    expectError(await handlers["llm:test-connection"]({ apiKey: "k" })).code,
    "INVALID_LLM_CONFIG",
  );

  const result = expectOk<{ ok: boolean; latencyMs: number; model: string }>(
    await handlers["llm:test-connection"]({
      apiKey: "k",
      model: "gpt",
      baseUrl: "https://llm.test/v1/",
    }),
  );
  assert.equal(result.ok, true);
  assert.equal(result.latencyMs, 15);
  assert.deepEqual(captured, { apiKey: "k", model: "gpt", baseUrl: "https://llm.test/v1/" });

  await handlers["llm:set-config"]({ apiKey: "vault-key", model: "vault-model" });
  const fromVault = expectOk<{ model: string }>(await handlers["llm:test-connection"]({}));
  assert.equal(fromVault.model, "vault-model");

  const failing = createIpcHandlers({
    ...harness.deps,
    probeLlm: async () => {
      throw new Error("boom");
    },
  });
  assert.equal(
    expectError(await failing["llm:test-connection"]({ apiKey: "k", model: "m" })).code,
    "INTERNAL_ERROR",
  );

  for (const payload of [{ apiKey: 42 }, { model: 42 }, { baseUrl: 42 }, "nope"]) {
    assert.equal(
      expectError(await handlers["llm:test-connection"](payload)).code,
      "INVALID_PAYLOAD",
    );
  }
});

test("x:open-composer opens the fixed composer URL, truncates at 280, and rejects bad input", async () => {
  const harness = await makeHarness();
  const opened: string[] = [];
  const handlers = createIpcHandlers({
    ...harness.deps,
    openExternal: async (url) => {
      opened.push(url);
    },
  });

  const data = expectOk<{ opened: true; url: string }>(
    await handlers["x:open-composer"]({ text: "hello 世界" }),
  );
  assert.equal(data.opened, true);
  assert.equal(data.url, `https://x.com/compose/post?text=${encodeURIComponent("hello 世界")}`);
  assert.deepEqual(opened, [data.url]);

  const truncated = expectOk<{ url: string }>(
    await handlers["x:open-composer"]({
      text: "a".repeat(400),
      url: "https://evil.example/phish",
    }),
  );
  assert.equal(truncated.url, `https://x.com/compose/post?text=${"a".repeat(280)}`);
  assert.ok(!truncated.url.includes("evil"));

  assert.equal(
    expectError(await handlers["x:open-composer"]({ text: 42 })).code,
    "INVALID_PAYLOAD",
  );
  assert.equal(
    expectError(await handlers["x:open-composer"]("nope")).code,
    "INVALID_PAYLOAD",
  );

  const missing = createIpcHandlers(harness.deps);
  assert.equal(
    expectError(await missing["x:open-composer"]({ text: "hi" })).code,
    "COMPOSER_UNAVAILABLE",
  );
  const failing = createIpcHandlers({
    ...harness.deps,
    openExternal: async () => {
      throw new Error("no opener");
    },
  });
  assert.equal(
    expectError(await failing["x:open-composer"]({ text: "hi" })).code,
    "COMPOSER_UNAVAILABLE",
  );
});

test("studio:push-drafts maps DraftUnsupportedError to DRAFT_UNSUPPORTED without leaking reason", async () => {
  const harness = await makeStudioHarness({
    transportError: new DraftUnsupportedError("x", "missing bearer token"),
  });
  const result = await harness.handlers["studio:push-drafts"]({
    draftId: harness.draftId,
    platform: "x",
  });
  const error = expectError(result);
  assert.equal(error.code, "DRAFT_UNSUPPORTED");
  assert.ok(!JSON.stringify(result).includes("missing bearer token"));
});

test("platforms:sync parses live WeChat HTML with the URL token and maps live challenges", async () => {
  const originalFetch = globalThis.fetch;
  try {
    const urls: string[] = [];
    globalThis.fetch = (async (url: string | URL | Request) => {
      urls.push(String(url));
      return new Response(
        '<div id="nick_name">测试公众号</div><span id="total_followers">5566</span><span id="weekly_reads">778899</span>',
        { status: 200, headers: { "content-type": "text/html; charset=utf-8" } },
      );
    }) as typeof fetch;
    const sessions = makeFakeSessions();
    sessions.setState("wechat-mp", "authenticated");
    sessions.setContext(sessionContext("wechat-mp", { urlToken: "url-token" }));
    const harness = await makeHarness({ quota: 2, sessions: sessions.manager });
    const data = expectOk<{ snapshots: AccountMetricSnapshot[] }>(
      await createIpcHandlers(harness.deps)["platforms:sync"]({
        platforms: ["wechat-mp"],
        requestId: "wechat-live",
      }),
    );
    assert.deepEqual(
      { ...data.snapshots[0], syncedAt: undefined },
      {
        platform: "wechat-mp",
        accountName: "测试公众号",
        followers: 5566,
        viewsLast7d: 778899,
        syncedAt: undefined,
      },
    );
    assert.ok(urls[0]!.endsWith("?token=url-token"));

    globalThis.fetch = (async () =>
      new Response("请输入验证码完成人机验证", {
        status: 200,
        headers: { "content-type": "application/json" },
      })) as typeof fetch;
    const challengeSessions = makeFakeSessions();
    challengeSessions.setState("douyin", "authenticated");
    challengeSessions.setContext(sessionContext("douyin"));
    const challengeHarness = await makeHarness({ quota: 2, sessions: challengeSessions.manager });
    const result = await createIpcHandlers(challengeHarness.deps)["platforms:sync"]({
      platforms: ["douyin"],
      requestId: "live-challenge",
    });
    assert.equal(expectError(result).code, "HUMAN_ACTION_REQUIRED");
    assert.equal(challengeHarness.ledger.remaining, 2);
    assert.equal(challengeHarness.ledger.getReservationState("live-challenge"), "rolled_back");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("platforms:sync records sanitized fixtures only when MEDIADESK_RECORD_FIXTURES=1", async () => {
  const fixture = fs.readFileSync(path.join(REPO_ROOT, "tests/fixtures/adapters/live/douyin.json"), "utf8");
  const enabledDir = await fsp.mkdtemp(path.join(os.tmpdir(), "mediadesk-record-"));
  const disabledDir = await fsp.mkdtemp(path.join(os.tmpdir(), "mediadesk-norecord-"));
  const originalFetch = globalThis.fetch;
  const originalGate = process.env.MEDIADESK_RECORD_FIXTURES;
  const originalDir = process.env.MEDIADESK_FIXTURES_DIR;
  try {
    globalThis.fetch = (async () =>
      new Response(fixture, {
        status: 200,
        headers: { "content-type": "application/json" },
      })) as typeof fetch;

    process.env.MEDIADESK_RECORD_FIXTURES = "1";
    process.env.MEDIADESK_FIXTURES_DIR = enabledDir;
    const sessions = makeFakeSessions();
    sessions.setState("douyin", "authenticated");
    sessions.setContext(sessionContext("douyin"));
    const harness = await makeHarness({ quota: 2, sessions: sessions.manager });
    expectOk(
      await createIpcHandlers(harness.deps)["platforms:sync"]({
        platforms: ["douyin"],
        requestId: "record-on",
      }),
    );
    const recorded = await fsp.readdir(enabledDir);
    assert.equal(recorded.length, 1);
    const content = await fsp.readFile(path.join(enabledDir, recorded[0]!), "utf8");
    assert.ok(content.includes("<account>"));
    assert.deepEqual(Object.keys(JSON.parse(content) as Record<string, unknown>).sort(), [
      "metrics",
      "stats",
      "user",
    ]);

    delete process.env.MEDIADESK_RECORD_FIXTURES;
    process.env.MEDIADESK_FIXTURES_DIR = disabledDir;
    const offSessions = makeFakeSessions();
    offSessions.setState("douyin", "authenticated");
    offSessions.setContext(sessionContext("douyin"));
    const offHarness = await makeHarness({ quota: 2, sessions: offSessions.manager });
    expectOk(
      await createIpcHandlers(offHarness.deps)["platforms:sync"]({
        platforms: ["douyin"],
        requestId: "record-off",
      }),
    );
    assert.deepEqual(await fsp.readdir(disabledDir), []);
  } finally {
    globalThis.fetch = originalFetch;
    if (originalGate === undefined) delete process.env.MEDIADESK_RECORD_FIXTURES;
    else process.env.MEDIADESK_RECORD_FIXTURES = originalGate;
    if (originalDir === undefined) delete process.env.MEDIADESK_FIXTURES_DIR;
    else process.env.MEDIADESK_FIXTURES_DIR = originalDir;
  }
});

test("launchDesktopApp wires session capture and the live draft transport without injected deps", async () => {
  const dataDir = await fsp.mkdtemp(path.join(os.tmpdir(), "mediadesk-launch-"));
  const originalDataDir = process.env.MEDIADESK_DATA_DIR;
  process.env.MEDIADESK_DATA_DIR = dataDir;
  try {
    await fsp.mkdir(path.join(dataDir, "runtime"), { recursive: true });
    const iso = "2026-12-06T00:00:00.000Z";
    await fsp.writeFile(
      path.join(dataDir, "runtime", "drafts.json"),
      JSON.stringify([
        {
          id: "draft-douyin",
          title: "标题",
          markdown: "正文内容",
          status: "draft",
          source: "mcp",
          createdAt: iso,
          updatedAt: iso,
        },
      ]),
    );

    const windows: Array<{ options: Record<string, unknown>; urls: string[] }> = [];
    class LaunchWindow {
      readonly record: { options: Record<string, unknown>; urls: string[] };
      readonly webContents = {
        getURL: () => "",
        getTitle: () => "",
        executeJavaScript: async () => "",
        on: () => undefined,
      };
      constructor(options: Record<string, unknown>) {
        this.record = { options, urls: [] };
        windows.push(this.record);
      }
      async loadURL(url: string) {
        this.record.urls.push(url);
      }
      async loadFile() {}
      show() {}
      focus() {}
      destroy() {}
      isDestroyed() {
        return false;
      }
    }
    const handles = new Map<string, (event: unknown, payload: unknown) => Promise<unknown>>();
    const electron = {
      app: { whenReady: async () => undefined, on: () => undefined, quit: () => undefined },
      BrowserWindow: LaunchWindow,
      ipcMain: {
        handle: (channel: string, fn: (event: unknown, payload: unknown) => Promise<unknown>) => {
          handles.set(channel, fn);
        },
      },
      session: {
        fromPartition: () => ({
          cookies: { get: async () => [] },
          getUserAgent: () => "FakeAgent/1.0",
        }),
      },
    };

    const result = await launchDesktopApp({
      importElectron: async () => electron,
      preloadPath: "/secure/preload.cjs",
      rendererPath: "/app/renderer/index.html",
      window: { width: 1200, height: 800, show: false },
    });
    assert.deepEqual(result, { started: true });
    assert.equal(handles.size, IPC_CHANNELS.length);

    const status = expectOk<SessionStatusView>(
      (await handles.get("platforms:session-status")!(null, { platform: "douyin" })) as IpcResult<unknown>,
    );
    assert.equal(status.partition, "persist:mediadesk-douyin");
    assert.equal(status.state, "idle");

    const started = expectOk<SessionStatusView>(
      (await handles.get("platforms:session-start")!(null, { platform: "douyin" })) as IpcResult<unknown>,
    );
    assert.equal(started.state, "awaiting_user");
    const sessionWindow = windows.find((record) => record.urls.length > 0);
    assert.ok(sessionWindow);
    const webPreferences = sessionWindow.options.webPreferences as Record<string, unknown>;
    assert.equal(webPreferences.partition, "persist:mediadesk-douyin");
    assert.equal(webPreferences.nodeIntegration, false);
    assert.equal(webPreferences.contextIsolation, true);
    assert.equal(webPreferences.sandbox, true);

    const push = await handles.get("studio:push-drafts")!(null, {
      draftId: "draft-douyin",
      platform: "douyin",
    });
    assert.equal(expectError(push as IpcResult<unknown>).code, "SESSION_NOT_READY");
  } finally {
    if (originalDataDir === undefined) delete process.env.MEDIADESK_DATA_DIR;
    else process.env.MEDIADESK_DATA_DIR = originalDataDir;
  }
});

// --- Task 11: schedule services, notifier, IPC wiring -------------------------

test("createScheduleServices ticks on start, notifies once, and stops on dispose", async () => {
  let current = new Date("2026-12-06T12:00:00.000Z");
  const now = () => current;
  const storage = new MemoryStorageDriver();
  const notifications: ScheduleNotification[] = [];
  const services = createScheduleServices({
    storage,
    notify: (notification) => {
      notifications.push(notification);
    },
    now,
    intervalMs: 5,
  });
  const due = await services.store.create({
    draftId: "due-on-start",
    platform: "wechat-mp",
    plannedAt: "2026-12-06T11:00:00.000Z",
  });
  services.scheduler.start();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(notifications.length, 1);
  assert.deepEqual(notifications[0]!.itemIds, [due.id]);
  assert.equal((await services.store.list())[0]!.remindedAt, current.toISOString());

  current = new Date("2026-12-06T13:00:00.000Z");
  await services.store.create({
    draftId: "due-on-tick",
    platform: "douyin",
    plannedAt: "2026-12-06T12:30:00.000Z",
  });
  await new Promise((resolve) => setTimeout(resolve, 40));
  assert.equal(notifications.length, 2);

  services.dispose();
  services.dispose();
  current = new Date("2026-12-06T14:00:00.000Z");
  await services.store.create({
    draftId: "due-after-dispose",
    platform: "x",
    plannedAt: "2026-12-06T13:30:00.000Z",
  });
  await new Promise((resolve) => setTimeout(resolve, 40));
  assert.equal(notifications.length, 2);
});

test("createElectronNotifier forwards to the companion and tolerates a missing Notification API", async () => {
  const notification: ScheduleNotification = {
    title: "创作排期提醒",
    body: "您有 1 条定时创作计划已到时间",
    dueCount: 1,
    itemIds: ["item-1"],
  };
  const seen: ScheduleNotification[] = [];
  const notifier = createElectronNotifier({}, (value) => {
    seen.push(value);
  });
  await notifier(notification);
  assert.deepEqual(seen, [notification]);

  let shown = 0;
  const silent = createElectronNotifier({
    Notification: class {
      static isSupported(): boolean {
        return false;
      }
      show(): void {
        shown += 1;
      }
    },
  });
  await silent(notification);
  assert.equal(shown, 0);
});

test("schedule IPC handlers list, create, reschedule, and complete with mapped errors", async () => {
  const now = new Date("2026-12-06T12:00:00.000Z");
  const store = new ScheduleStore(new MemoryStorageDriver(), { now: () => now });
  const harness = await makeStudioHarness({ scheduleStore: store });

  const created = expectOk<{ item: { id: string; status: string; plannedAt: string | null } }>(
    await harness.handlers["schedule:create"]({
      draftId: harness.draftId,
      platform: "wechat-mp",
      plannedAt: "2026-12-06T11:00:00.000Z",
      guardrailPassed: true,
    }),
  );
  assert.equal(created.item.status, "scheduled");
  assert.equal(created.item.plannedAt, "2026-12-06T11:00:00.000Z");

  const draftItem = expectOk<{ item: { status: string } }>(
    await harness.handlers["schedule:create"]({
      draftId: harness.draftId,
      platform: "x",
    }),
  );
  assert.equal(draftItem.item.status, "draft");

  for (const payload of [
    {},
    { draftId: harness.draftId, platform: "weibo" },
    { draftId: harness.draftId, platform: "x", plannedAt: 123 },
  ]) {
    assert.equal(
      expectError(await harness.handlers["schedule:create"](payload)).code,
      "INVALID_PAYLOAD",
    );
  }

  const listed = expectOk<{
    items: Array<{ id: string; draftId: string }>;
    scan: { dueCount: number; catchUpCount: number; staleCount: number; message: string | null };
  }>(await harness.handlers["schedule:list"](null));
  assert.equal(listed.items.length, 2);
  assert.deepEqual(listed.scan, {
    dueCount: 1,
    catchUpCount: 1,
    staleCount: 0,
    message: "您有 1 条定时创作计划已到时间",
  });
  assert.ok(!JSON.stringify(listed).includes("sk-test-secret"));

  const rescheduled = expectOk<{ item: { status: string; plannedAt: string } }>(
    await harness.handlers["schedule:reschedule"]({
      id: created.item.id,
      plannedAt: "2026-12-07T09:00:00.000Z",
    }),
  );
  assert.equal(rescheduled.item.plannedAt, "2026-12-07T09:00:00.000Z");

  const completed = expectOk<{ item: { status: string } }>(
    await harness.handlers["schedule:complete"]({ id: created.item.id }),
  );
  assert.equal(completed.item.status, "completed");

  assert.equal(
    expectError(
      await harness.handlers["schedule:reschedule"]({
        id: "missing",
        plannedAt: "2026-12-08T00:00:00.000Z",
      }),
    ).code,
    "SCHEDULE_NOT_FOUND",
  );
  assert.equal(
    expectError(await harness.handlers["schedule:complete"]({ id: "missing" })).code,
    "SCHEDULE_NOT_FOUND",
  );
  assert.equal(
    expectError(
      await harness.handlers["schedule:reschedule"]({
        id: created.item.id,
        plannedAt: "not-a-date",
      }),
    ).code,
    "SCHEDULE_INVALID",
  );
});

test("schedule:list maps corrupt storage to INTERNAL_ERROR instead of rejecting", async () => {
  const storage = new MemoryStorageDriver();
  const store = new ScheduleStore(storage, { now: () => new Date("2026-12-06T12:00:00.000Z") });
  const harness = await makeStudioHarness({ scheduleStore: store });
  await storage.writeText(SCHEDULE_STORAGE_KEY, "{not json");
  assert.equal(
    expectError(await harness.handlers["schedule:list"](null)).code,
    "INTERNAL_ERROR",
  );
});
