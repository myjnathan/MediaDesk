import {app,dialog} from "electron";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { launchDesktopApp } from "./electron-shell.ts";

const rendererPath = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "../renderer/index.html",
);

void launchDesktopApp({ rendererPath }).catch((error) => {
  console.error("MediaDesk failed to launch",error instanceof Error?error.name:"unknown");
  if(!process.env.MEDIADESK_E2E)dialog.showErrorBox("无法启动 MediaDesk","请检查本机凭据和数据目录。为保护原有数据，启动已停止。");
  app.quit();
});
