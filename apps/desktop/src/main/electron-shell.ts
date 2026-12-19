import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createElectronCardCapture, type ElectronCaptureModule } from "./card-capture.ts";
import { createElectronImageSampler, type NativeImageModule } from "./image-sampler.ts";
import { createElectronSessionCapture } from "./session-capture.ts";
import {
  applyScheduleBadge,
  bindScheduleWakeCatchUp,
  createElectronNotifier,
} from "./schedule.ts";
import { createDesktopServices } from "./desktop-services.ts";
import type { CreateDesktopServicesOptions } from "./desktop-services.ts";
import { createIpcHandlers } from "./ipc-handlers.ts";
import type { DesktopIpcDependencies, DesktopServices } from "./ipc-types.ts";
import {
  resolveVaultPassphraseAsync,
  VAULT_PASSPHRASE_FILE,
  type SafeStorageLike,
} from "./vault-bootstrap.ts";
import { attachWebContentsSecurityGuards, validateIpcSender } from "./ipc-sender-guard.ts";
import { fail } from "./ipc-result.ts";
import { resolveDataDir } from "../../../../packages/core/src/storage/storage-driver.ts";
import type { ScheduleNotification } from "../../../../packages/core/src/schedule/scheduler.ts";
import { IPC_CHANNELS, AGENT_PROGRESS_CHANNEL } from "../shared/ipc-contract.ts";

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
    setBadgeCount?: (count: number) => unknown;
    dock?: { setBadge?: (text: string) => unknown };
  };
  powerMonitor?: {
    on(event: string, listener: () => void | Promise<void>): void;
  };
  BrowserWindow: new (options: Record<string, unknown>) => {
    loadFile(filePath: string, options?: { query?: Record<string, string> }): Promise<void>;
    getBounds?: () => { x: number; y: number; width: number; height: number };
    on?: (event: string, listener: () => void) => void;
    webContents?: {
      send(channel: string, payload?: unknown): void;
      isDestroyed?(): boolean;
      mainFrame?: unknown;
      on?: (
        event: string,
        listener: (event: { preventDefault?: () => void }, url?: string) => void,
      ) => void;
      setWindowOpenHandler?: (handler: (details: { url: string }) => { action: "deny" }) => void;
    };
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
  nativeImage?: NativeImageModule;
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

function windowBoundsPath(dataDir: string): string {
  return path.join(dataDir, "window-bounds.json");
}

function loadSavedWindowBounds(
  dataDir: string,
): { x?: number; y?: number; width: number; height: number } | null {
  try {
    const raw = fs.readFileSync(windowBoundsPath(dataDir), "utf8");
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const width = typeof parsed.width === "number" && parsed.width >= 960 ? Math.round(parsed.width) : null;
    const height = typeof parsed.height === "number" && parsed.height >= 640 ? Math.round(parsed.height) : null;
    if (!width || !height) return null;
    const x = typeof parsed.x === "number" && Number.isFinite(parsed.x) ? Math.round(parsed.x) : undefined;
    const y = typeof parsed.y === "number" && Number.isFinite(parsed.y) ? Math.round(parsed.y) : undefined;
    return {
      width,
      height,
      ...(x !== undefined && y !== undefined ? { x, y } : {}),
    };
  } catch {
    return null;
  }
}

function saveWindowBounds(
  dataDir: string,
  bounds: { x: number; y: number; width: number; height: number },
): void {
  if (bounds.width < 960 || bounds.height < 640) return;
  try {
    fs.mkdirSync(dataDir, { recursive: true });
    fs.writeFileSync(windowBoundsPath(dataDir), JSON.stringify(bounds, null, 2), "utf8");
  } catch {
    // Non-fatal: ignore write permission issues when saving window geometry.
  }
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

  // Electron only exposes a usable safeStorage after the app is ready, so this
  // must complete before any vault passphrase or service wiring touches it.
  await electron.app.whenReady();

  const e2eMode = process.env.MEDIADESK_E2E === "1";
  const scheduleNotifications: ScheduleNotification[] = [];
  const deps =
    options.deps ??
    (await (async () => {
      const sessions = createElectronSessionCapture(electron);
      const serviceOptions: CreateDesktopServicesOptions = {};
      if (sessions) serviceOptions.sessions = sessions;
      if (isSafeStorageLike(electron.safeStorage)) serviceOptions.safeStorage = electron.safeStorage;
      const notifier = createElectronNotifier(electron, options.onCompanionNotify);
      serviceOptions.scheduleNotify = async (notification) => {
        if (e2eMode) scheduleNotifications.push(notification);
        await notifier(notification);
        applyScheduleBadge(electron, notification.dueCount);
      };
      const vaultBootstrap = await resolveVaultPassphraseAsync({
        dataDir: resolveDataDir(),
        safeStorage: serviceOptions.safeStorage,
        lockedOnDecryptFailure: true,
      });
      if (vaultBootstrap.locked === true) {
        console.warn(
          `MediaDesk could not decrypt ${VAULT_PASSPHRASE_FILE}; leaving it untouched so the existing vault is not destroyed. Vault credentials stay unavailable until it can be unlocked.`,
        );
      }
      serviceOptions.vaultPassphrase = vaultBootstrap.passphrase;
      return createDesktopServices(serviceOptions);
    })());
  const preloadPath = options.preloadPath ?? defaultPreloadPath();
  const rendererPath = options.rendererPath ?? defaultRendererPath();
  if (!deps.captureCardHtml) {
    deps.captureCardHtml = createElectronCardCapture(electron as unknown as ElectronCaptureModule);
  }
  if (!deps.sampleImageRgba && electron.nativeImage) {
    deps.sampleImageRgba = createElectronImageSampler(electron.nativeImage);
  }
  if (electron.clipboard) deps.clipboard = electron.clipboard;
  const e2eExportDir =
    process.env.MEDIADESK_E2E === "1" ? process.env.MEDIADESK_E2E_EXPORT_DIR : undefined;
  if (electron.dialog) {
    const dialog = electron.dialog;
    deps.chooseDirectory = async () => {
      if (e2eExportDir) {
        fs.mkdirSync(e2eExportDir, { recursive: true });
        return e2eExportDir;
      }
      const result = await dialog.showOpenDialog({
        properties: ["openDirectory", "createDirectory"],
      });
      return result.canceled || result.filePaths.length === 0 ? null : result.filePaths[0]!;
    };
  }
  if (electron.shell) {
    const shell = electron.shell;
    deps.revealPath = (target: string) => shell.showItemInFolder(target);
    if (shell.openExternal) {
      // Under E2E the renderer still needs a defined openExternal, but launching
      // a real system browser would escape the harness, so suppress it.
      deps.openExternal = e2eMode
        ? () => {
            /* E2E: never launch a real system browser */
          }
        : (url: string) => shell.openExternal!(url);
    }
  }
  deps.rendererDir = deps.rendererDir ?? path.dirname(rendererPath);
  const handlers = createIpcHandlers(deps);
  const ipcAudit: Array<{ channel: string; code: string }> = [];
  const ipcCalls: string[] = [];
  const scheduleServices = (deps as DesktopServices).schedule;
  if (e2eMode) {
    const globals = globalThis as Record<string, unknown>;
    globals.__mediadeskIpcAudit = ipcAudit;
    globals.__mediadeskIpcCalls = ipcCalls;
    globals.__mediadeskScheduleNotifications = scheduleNotifications;
    globals.__mediadeskWakeCatchUp = () =>
      scheduleServices ? scheduleServices.scheduler.tick() : Promise.resolve(null);
  }
  const boundsDataDir = deps.dataDir ?? resolveDataDir();
  const savedBounds = !e2eMode && !options.window ? loadSavedWindowBounds(boundsDataDir) : null;
  const bounds =
    options.window ?? {
      width: savedBounds?.width ?? 1280,
      height: savedBounds?.height ?? 840,
      ...(savedBounds?.x !== undefined && savedBounds?.y !== undefined
        ? { x: savedBounds.x, y: savedBounds.y }
        : {}),
      show: !e2eMode,
    };

  scheduleServices?.scheduler.start();
  if (scheduleServices) {
    bindScheduleWakeCatchUp(electron.powerMonitor, scheduleServices.scheduler);
  }

  const window = new electron.BrowserWindow({
    ...bounds,
    ...windowChromeOptions(process.platform),
    minWidth: 960,
    minHeight: 640,
    webPreferences: secureWebPreferences(preloadPath),
  });
  attachWebContentsSecurityGuards(window.webContents);

  if (!e2eMode && !options.window && typeof window.on === "function" && typeof window.getBounds === "function") {
    let boundsTimer: ReturnType<typeof setTimeout> | null = null;
    const persistBounds = () => {
      if (boundsTimer) clearTimeout(boundsTimer);
      boundsTimer = setTimeout(() => {
        boundsTimer = null;
        if (typeof window.getBounds === "function") {
          saveWindowBounds(boundsDataDir, window.getBounds());
        }
      }, 250);
    };
    window.on("resize", persistBounds);
    window.on("move", persistBounds);
    window.on("close", () => {
      if (boundsTimer) clearTimeout(boundsTimer);
      if (typeof window.getBounds === "function") {
        saveWindowBounds(boundsDataDir, window.getBounds());
      }
    });
  }

  const contents = window.webContents;
  if (contents && typeof contents.send === "function") {
    deps.emitAgentProgress = (event) => {
      if (contents.isDestroyed?.() === true) return;
      contents.send(AGENT_PROGRESS_CHANNEL, event);
    };
  }

  for (const channel of IPC_CHANNELS) {
    electron.ipcMain.handle(channel, async (event: unknown, payload: unknown) => {
      if (!validateIpcSender(event, window.webContents?.mainFrame)) {
        return fail("UNAUTHORIZED_SENDER");
      }
      if (e2eMode) ipcCalls.push(channel);
      const result = await handlers[channel](payload);
      if (
        e2eMode &&
        typeof result === "object" &&
        result !== null &&
        (result as { ok?: boolean }).ok === false
      ) {
        const failure = result as { error?: { code?: string } };
        ipcAudit.push({ channel, code: failure.error?.code ?? "UNKNOWN" });
      }
      return result;
    });
  }

  const museInactivityMs = process.env.MEDIADESK_MUSE_INACTIVITY_MS;
  const query =
    museInactivityMs && /^\d+$/.test(museInactivityMs)
      ? { "muse-inactivity-ms": museInactivityMs }
      : undefined;
  await window.loadFile(rendererPath, query ? { query } : undefined);

  electron.app.on("window-all-closed", () => {
    (deps as DesktopServices).schedule?.dispose();
    void (deps as DesktopServices).companion?.dispose();
    void (deps as DesktopServices).mcp?.close();
    if (process.platform !== "darwin") electron.app.quit();
  });

  return { started: true };
}
