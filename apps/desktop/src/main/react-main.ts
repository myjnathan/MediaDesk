import path from "node:path";
import { fileURLToPath } from "node:url";
import { launchDesktopApp } from "./electron-shell.ts";

const rendererPath = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "../renderer/index.html",
);

void launchDesktopApp({ rendererPath }).catch((error) => {
  console.error("MediaDesk failed to launch:", error);
});
