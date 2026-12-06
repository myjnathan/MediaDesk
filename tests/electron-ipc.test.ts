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
import type { LlmClient } from "../apps/desktop/src/core/briefing-engine.ts";
import { BriefingEngine } from "../apps/desktop/src/core/briefing-engine.ts";
import { SnapshotStore } from "../apps/desktop/src/core/snapshot-store.ts";
import type { LicenseClaims } from "../apps/license-server/src/server.ts";
import { LocalCredentialVault } from "../apps/desktop/src/vault/credential-vault.ts";
import type {
  DesktopIpcDependencies,
  IpcHandlers,
} from "../apps/desktop/src/main/index.ts";
import {
  SECURE_WEB_PREFERENCES,
  createDesktopServices,
  createIpcHandlers,
  launchDesktopApp,
  secureWebPreferences,
  startHeadlessCore,
} from "../apps/desktop/src/main/index.ts";
import type {
  IpcResult,
  WorkspaceDraft,
  WorkspaceSnapshot,
} from "../apps/desktop/src/shared/ipc-contract.ts";
import { IPC_CHANNELS, isIpcChannel } from "../apps/desktop/src/shared/ipc-contract.ts";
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
import { createPreloadApi, installPreloadBridge } from "../apps/desktop/src/preload/index.ts";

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
  return { deps, vault, snapshotStore, ledger, apiKeyStore };
}

const REPO_ROOT = fileURLToPath(new URL("..", import.meta.url));
const RENDERER_DIR = path.join(REPO_ROOT, "apps/desktop/src/renderer");

// --- Task 1: shared IPC contract ------------------------------------------------

test("IPC contract covers exactly the 18 documented channels", () => {
  const expected = [
    "platforms:list",
    "platforms:sync",
    "platforms:qr-login",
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
    "style:save",
  ];
  assert.equal(IPC_CHANNELS.length, expected.length);
  assert.deepEqual([...IPC_CHANNELS].sort(), [...expected].sort());
  assert.equal(new Set(IPC_CHANNELS).size, IPC_CHANNELS.length);
  for (const channel of ["workspace:snapshot", "subagents:start", "subagents:cancel", "mcp:import-draft", "style:save"]) {
    assert.equal(isIpcChannel(channel), true);
  }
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

test("briefing:generate is Pro-only and leaves free quota untouched", async () => {
  const harness = await makeHarness({ tier: "free", quota: 5 });
  const handlers = createIpcHandlers(harness.deps);
  assert.equal(
    expectError(await handlers["briefing:generate"]({})).code,
    "PRO_PLAN_REQUIRED",
  );
  assert.equal(harness.ledger.remaining, 5);
});

test("briefing:generate charges one unit, returns a briefing, and never leaks the key", async () => {
  const rawKey = "byok-secret-value-abcdef";
  const harness = await makeHarness({
    quota: 3,
    getSnapshots: async () => [snapshot("douyin")],
  });
  const handlers = createIpcHandlers(harness.deps);
  await handlers["llm:set-config"]({ apiKey: rawKey, model: "gpt-demo" });

  const data = expectOk<{
    status: string;
    summary: string;
    remainingQuota: number;
  }>(await handlers["briefing:generate"]({}));
  assert.equal(data.status, "generated");
  assert.equal(data.summary, "每日简报摘要");
  assert.equal(data.remainingQuota, 2);
  assert.ok(!JSON.stringify(data).includes(rawKey));
  assert.equal(harness.ledger.remaining, 2);
});

test("briefing:generate maps missing key, upstream failure, and rolls back", async () => {
  const harness = await makeHarness({ quota: 3 });
  const handlers = createIpcHandlers(harness.deps);
  assert.equal(
    expectError(await handlers["briefing:generate"]({})).code,
    "MISSING_API_KEY",
  );
  assert.equal(harness.ledger.remaining, 3);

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
  const result = await failingHandlers["briefing:generate"]({ requestId: "brief-fail-1" });
  const error = expectError(result);
  assert.equal(error.code, "BRIEFING_FAILED");
  assert.ok(!JSON.stringify(result).includes(rawKey));
  assert.equal(failing.ledger.remaining, 3);
  assert.equal(failing.ledger.getReservationState("brief-fail-1"), "rolled_back");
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
    "platforms:qr-login",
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
    return { reply: `收到：${message}` };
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
    reply: "收到：你好",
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

test("createDesktopServices registers a deterministic chat-reply subagent", async () => {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), "creatorhub-services-"));
  const services = createDesktopServices({
    dataDir: dir,
    snapshotFilePath: path.join(dir, "snapshots.json"),
    vaultPassphrase: "test-passphrase",
  });
  const handlers = createIpcHandlers(services);

  const started = expectOk<RemoteSubagent>(
    await handlers["subagents:start"]({ type: "chat-reply", input: { message: "你好" } }),
  );
  const snapshot = await waitForSnapshotSubagent(
    handlers,
    (record) => record.id === started.id && record.state === "succeeded",
  );
  assert.deepEqual(snapshot.subagents.find((record) => record.id === started.id)?.result, {
    reply: "收到：你好",
  });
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
