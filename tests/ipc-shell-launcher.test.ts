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
import { expectOk, makeHarness, readRenderer } from "./helpers/ipc-base-harness.ts";
import { makeFakeElectron, makeFakeOffscreenElectron } from "./helpers/ipc-launcher-harness.ts";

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

test("launchDesktopApp awaits app.whenReady() before touching safeStorage", async () => {
  const order: string[] = [];
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "mediadesk-launch-order-"));
  const previousDataDir = process.env.MEDIADESK_DATA_DIR;
  const originalPlatform = process.platform;
  process.env.MEDIADESK_DATA_DIR = dataDir;
  // Force the non-Keychain branch so the test never shells out to `security`.
  Object.defineProperty(process, "platform", { value: "linux", configurable: true });
  try {
    const safeStorage = {
      isEncryptionAvailable: () => {
        order.push("safeStorage.isEncryptionAvailable");
        return false;
      },
      encryptString: (value: string) => Buffer.from(`enc:${value}`, "utf8"),
      decryptString: () => "unused",
    };
    const handles = new Map<string, unknown>();
    class FakeWindow {
      async loadFile(): Promise<void> {
        return undefined;
      }
    }
    const fakeModule = {
      safeStorage,
      app: {
        whenReady: async () => {
          order.push("app.whenReady");
        },
        on: () => undefined,
        quit: () => undefined,
      },
      BrowserWindow: FakeWindow,
      ipcMain: {
        handle: (channel: string, fn: unknown) => {
          handles.set(channel, fn);
        },
      },
    };

    const result = await launchDesktopApp({
      importElectron: async () => fakeModule,
      preloadPath: "/secure/preload.cjs",
      rendererPath: "/app/renderer/index.html",
    });

    assert.deepEqual(result, { started: true });
    assert.deepEqual(order, ["app.whenReady", "safeStorage.isEncryptionAvailable"]);
  } finally {
    Object.defineProperty(process, "platform", { value: originalPlatform, configurable: true });
    if (previousDataDir === undefined) {
      delete process.env.MEDIADESK_DATA_DIR;
    } else {
      process.env.MEDIADESK_DATA_DIR = previousDataDir;
    }
  }
});



// --- Task 8: launcher wiring with fake electron -------------------------------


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
  const listeners: Array<[string, (event: unknown, payload: unknown) => void]> = [];
  const fakeIpc = {
    invoke: async (channel: string, payload?: unknown) => {
      calls.push([channel, payload]);
      return `forwarded:${channel}`;
    },
    on: (channel: string, listener: (event: unknown, payload: unknown) => void) => {
      listeners.push([channel, listener]);
    },
    removeListener: (channel: string, listener: (event: unknown, payload: unknown) => void) => {
      const index = listeners.findIndex(([name, fn]) => name === channel && fn === listener);
      if (index >= 0) listeners.splice(index, 1);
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
  assert.deepEqual(Object.keys(bridge), ["invoke", "on", "domains"]);

  const received: unknown[] = [];
  const off = bridge.on("agent:progress", (payload) => received.push(payload));
  assert.equal(listeners.length, 1);
  assert.equal(listeners[0]![0], "agent:progress");
  listeners[0]![1]({}, { sessionId: "s", kind: "stream" });
  assert.deepEqual(received, [{ sessionId: "s", kind: "stream" }]);
  off();
  assert.equal(listeners.length, 0);

  bridge.on("evil:event", () => undefined);
  assert.equal(listeners.length, 0, "unknown event channels must not be forwarded");

  assert.equal("ipcRenderer" in bridge, false);
  assert.equal("require" in bridge, false);
  assert.equal("process" in bridge, false);
});


// --- Task 10: renderer static assets -----------------------------------------


test("renderer-react/index.html declares a strict CSP and local module entry", () => {
  const html = readRenderer("index.html");
  assert.ok(html.includes("default-src 'self'"));
  assert.ok(html.includes("connect-src 'none'"));
  assert.ok(html.includes('id="root"'));
  assert.ok(/<script\b[^>]*type="module"[^>]*src="\/main\.tsx"/.test(html));
  assert.ok(!/<script\b(?![^>]*\bsrc\s*=)[^>]*>/i.test(html), "no inline <script> blocks allowed");
  assert.ok(!/https?:\/\//i.test(html), "no remote URLs allowed");
});

test("React renderer stores only call known channels and safe DOM APIs", () => {
  const files = [
    "stores/workspace-store.ts",
    "stores/workshop-store.ts",
    "stores/studio-store.ts",
    "stores/studio-delivery.ts",
    "stores/studio-batch.ts",
    "stores/schedule-store.ts",
    "stores/mcp-store.ts",
    "stores/accounts-store.ts",
  ];
  const known = new Set<string>(IPC_CHANNELS);
  const literals: string[] = [];
  for (const file of files) {
    const source = readRenderer(file);
    for (const match of source.matchAll(
      /["']((?:platforms|vault|llm|briefing|billing|apikeys|workspace|subagents|mcp|style|studio|schedule|drafts|x):[a-z-]+)["']/g,
    )) {
      literals.push(match[1]!);
    }
    for (const banned of ["eval(", "new Function", "innerHTML", "dangerouslySetInnerHTML"]) {
      assert.ok(!source.includes(banned), `${file} uses banned API ${banned}`);
    }
    assert.ok(!/from\s+["']node:/.test(source), `${file} imports a Node module`);
  }
  assert.ok(literals.length > 0);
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
    "studio:export-cards",
    "schedule:reschedule",
    "mcp:list-servers",
  ]) {
    assert.ok(literals.includes(required), `missing interaction ${required}`);
  }
});

test("panes.css defines a non-empty responsive platform and session grid", () => {
  const css = readRenderer("styles/panes.css");
  assert.ok(css.trim().length > 0);
  assert.ok(css.includes("display: grid"));
  assert.ok(css.includes(".platform-grid"));
  assert.ok(css.includes(".session-grid"));
  assert.ok(!/@import\s+url\(["']?https?:/i.test(css));
});


test("preview and export reuse only matching local carousel pixels", async () => {
  const fake = makeFakeOffscreenElectron();
  const capture = createElectronCardCapture(fake.module);
  const page = { index: 0, width: 1080, height: 1440 };
  const html = '<main class="card card-cover">雨天骑行</main>';
  const initial = await capture(html, page);
  assert.equal(await capture(html, page), initial);
  assert.equal(fake.windows.length, 1);
  await capture(html.replace("骑行", "散步"), page);
  assert.equal(fake.windows.length, 2);
  await capture(html, { ...page, width: 2160, height: 2880 });
  assert.equal(fake.windows.length, 3);
});
