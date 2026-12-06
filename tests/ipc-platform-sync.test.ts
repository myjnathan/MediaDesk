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
import {
  expectError,
  expectOk,
  handlerFor,
  makeHarness,
  snapshot,
  type Harness,
} from "./helpers/ipc-base-harness.ts";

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

