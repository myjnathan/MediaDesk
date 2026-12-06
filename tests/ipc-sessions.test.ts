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
import { REPO_ROOT, expectError, expectOk, makeHarness, snapshot } from "./helpers/ipc-base-harness.ts";
import { SESSION_CHANNELS, makeFakeSessions, sessionContext } from "./helpers/ipc-session-harness.ts";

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

