import type { BrowserWindow } from "electron";
import path from "node:path";
import { createElectronWorkbenchNativeHost } from "./dsh-workbench-electron-host.ts";
import { DshWorkbenchController } from "./dsh-workbench-controller.ts";
import { DshWorkbenchRuntime } from "./dsh-workbench-service.ts";

export interface DesktopPaths {
  readonly isPackaged: boolean;
  readonly resourcesPath: string;
  readonly cwd: string;
}

/** Production composition root for a live window; constructs no view/process until explicit start. */
export function createDesktopDshWorkbench(
  win: BrowserWindow,
  runtime: Pick<typeof import("electron"), "session" | "WebContentsView">,
  install: DesktopPaths,
): DshWorkbenchRuntime {
  const resources = install.isPackaged
    ? path.join(install.resourcesPath, "dsh")
    : path.join(install.cwd, "apps/desktop/resources/dsh");
  const bundled = path.join(resources, "runtime");
  const workbench = new DshWorkbenchRuntime({
    createController: () => new DshWorkbenchController({ resourcesRoot: resources, extensionSource: path.join(resources, "web-extension"), paths: {
      nodePath: path.join(bundled, "node/node_modules/node/bin/node"),
      entryPath: path.join(bundled, "dsh/node_modules/@deepseek-ai/dsh/lib/bin.js"),
      policyPath: path.join(resources, "mediadesk-policy.patch.yml"),
      pluginPath: path.join(resources, "plugins/mediadesk-business.mjs"),
    } }),
    host: createElectronWorkbenchNativeHost(win, runtime),
    publish: presentation => {
      if (!win.isDestroyed() && !win.webContents.isDestroyed()) win.webContents.send("dsh-workbench:presentation", presentation);
    },
  });
  win.webContents.on("did-start-navigation", (_event, _url, isInPlace, isMainFrame) => {
    if (isMainFrame && !isInPlace) void workbench.dispose();
  });
  return workbench;
}
