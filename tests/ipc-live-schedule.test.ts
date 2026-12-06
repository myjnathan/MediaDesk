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
import { REPO_ROOT, expectError, expectOk, makeHarness } from "./helpers/ipc-base-harness.ts";
import { makeStudioHarness } from "./helpers/ipc-studio-harness.ts";
import { makeFakeSessions, sessionContext } from "./helpers/ipc-session-harness.ts";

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
