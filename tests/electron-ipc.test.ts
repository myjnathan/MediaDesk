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
  createIpcHandlers,
  launchDesktopApp,
  secureWebPreferences,
  startHeadlessCore,
} from "../apps/desktop/src/main/index.ts";
import type { IpcResult } from "../apps/desktop/src/shared/ipc-contract.ts";
import { IPC_CHANNELS, isIpcChannel } from "../apps/desktop/src/shared/ipc-contract.ts";
import { createPreloadApi, installPreloadBridge } from "../apps/desktop/src/preload/index.ts";

type Handler = (payload: unknown) => Promise<IpcResult<unknown>>;

function handlerFor(handlers: IpcHandlers, channel: string): Handler {
  return (handlers as unknown as Record<string, Handler>)[channel]!;
}

function expectOk<T>(result: IpcResult<unknown>): T {
  assert.equal(result.ok, true, `expected ok, got ${JSON.stringify(result)}`);
  if (!result.ok) throw new Error(result.error.code);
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

test("IPC contract covers exactly the 13 documented channels", () => {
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
  ];
  assert.equal(IPC_CHANNELS.length, expected.length);
  assert.deepEqual([...IPC_CHANNELS].sort(), [...expected].sort());
  assert.equal(new Set(IPC_CHANNELS).size, IPC_CHANNELS.length);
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
