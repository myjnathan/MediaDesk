import fs from "node:fs/promises";
import fsSync from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { _electron as electron } from "playwright-core";

const ROOT = path.resolve(fileURLToPath(new URL("..", import.meta.url)));
const MAIN = path.join(ROOT, "dist/desktop/main/index.mjs");
const TABS = ["today", "workshop", "schedule", "accounts"];

async function main() {
  if (!fsSync.existsSync(MAIN)) {
    throw new Error("dist/desktop/main/index.mjs is missing; run `npm run build` first.");
  }
  const require = createRequire(import.meta.url);
  const executablePath = require("electron");
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), "mediadesk-e2e-data-"));
  const workDir = await fs.mkdtemp(path.join(os.tmpdir(), "mediadesk-e2e-cwd-"));
  const problems = [];
  let app;

  try {
    app = await electron.launch({
      executablePath,
      args: [MAIN],
      cwd: workDir,
      env: {
        ...process.env,
        MEDIADESK_E2E: "1",
        MEDIADESK_DATA_DIR: dataDir,
        CREATORHUB_VAULT_PASSPHRASE: "e2e-vault-passphrase",
      },
      timeout: 30_000,
    });

    const page = await app.firstWindow();
    page.on("console", (message) => {
      if (message.type() === "error") problems.push(`console error: ${message.text()}`);
    });
    page.on("pageerror", (error) => {
      problems.push(`page error: ${error.message}`);
    });

    // Reload after attaching listeners so boot-time faults are observed, not missed.
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.waitForFunction(
      () => {
        const badge = document.getElementById("billing-status");
        return Boolean(badge && badge.textContent && !badge.textContent.includes("加载中"));
      },
      undefined,
      { timeout: 20_000 },
    );

    const bridge = await page.evaluate(() => typeof window.creatorhub?.invoke);
    if (bridge !== "function") problems.push("preload bridge window.creatorhub.invoke is unavailable");

    for (const tab of TABS) {
      await page.click(`#tab-${tab}`);
      await page.waitForFunction(
        (id) => {
          const button = document.getElementById(`tab-${id}`);
          const panel = document.getElementById(`panel-${id}`);
          return (
            Boolean(button) &&
            button.getAttribute("aria-selected") === "true" &&
            Boolean(panel) &&
            panel.hidden === false
          );
        },
        tab,
        { timeout: 10_000 },
      );
      await page.waitForTimeout(250);
    }

    const connection = await page.evaluate(
      () => document.getElementById("connection-status")?.textContent?.trim() ?? "",
    );
    if (connection.length > 0) problems.push(`snapshot connection status: ${connection}`);

    const ipcFailures = await app.evaluate(
      () => globalThis.__mediadeskIpcAudit ?? [],
    );
    for (const failure of ipcFailures) {
      problems.push(`ipc failure: ${failure.channel} -> ${failure.code}`);
    }
  } finally {
    if (app) await app.close().catch(() => undefined);
    await fs.rm(dataDir, { recursive: true, force: true });
    await fs.rm(workDir, { recursive: true, force: true });
  }

  if (problems.length > 0) {
    console.error("E2E smoke failed:");
    for (const problem of problems) console.error(`  - ${problem}`);
    process.exitCode = 1;
    return;
  }
  console.log(`E2E smoke passed: 4 tabs, 0 console/IPC errors.`);
}

main().catch((error) => {
  console.error(`E2E smoke crashed: ${error instanceof Error ? error.stack : String(error)}`);
  process.exitCode = 1;
});
