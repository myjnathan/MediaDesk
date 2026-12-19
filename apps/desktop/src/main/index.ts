import { launchDesktopApp } from "./electron-shell.ts";

export type { DesktopIpcDependencies, DesktopServices, IpcHandlers } from "./ipc-types.ts";
export { createIpcHandlers } from "./ipc-handlers.ts";
export { createDesktopServices, type CreateDesktopServicesOptions } from "./desktop-services.ts";
export { AgentWorkerBridge } from "./agent-worker-bridge.ts";
export { persistMcpConfigs } from "./mcp-config-file.ts";
export {
  SECURE_WEB_PREFERENCES,
  secureWebPreferences,
  windowChromeOptions,
  launchDesktopApp,
  type WindowChromeOptions,
  type LaunchDesktopAppOptions,
  type LaunchResult,
} from "./electron-shell.ts";
export { startHeadlessCore, type DesktopBootstrapConfig } from "./headless-core.ts";
export {
  createDesktopLocalApiServer,
  startDesktopLocalApi,
  type StartedDesktopLocalApi,
} from "./local-api-host.ts";

if (typeof process.versions.electron === "string") {
  void launchDesktopApp();
}
