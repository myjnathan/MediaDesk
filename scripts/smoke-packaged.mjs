import fs from "node:fs/promises";
import fsSync from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { _electron as electron } from "playwright-core";

const ROOT = path.resolve(fileURLToPath(new URL("..", import.meta.url)));
const TABS = ["创作", "资料", "作品", "任务"];
const DB_CANDIDATES = ["mediadesk.db", "mediadesk.sqlite"];

function resolveExecutable() {
  const override = process.env.MEDIADESK_PACKAGED_BIN;
  if (typeof override === "string" && override.trim().length > 0) {
    return override.trim();
  }
  const candidates = [];
  if (process.platform === "darwin") {
    candidates.push(
      path.join(ROOT, "release/mac-arm64/MediaDesk.app/Contents/MacOS/MediaDesk"),
      path.join(ROOT, "release/mac/MediaDesk.app/Contents/MacOS/MediaDesk"),
    );
  } else if (process.platform === "linux") {
    candidates.push(path.join(ROOT, "release/linux-unpacked/mediadesk"));
  } else if (process.platform === "win32") {
    candidates.push(path.join(ROOT, "release/win-unpacked/MediaDesk.exe"));
  }
  for (const candidate of candidates) {
    if (fsSync.existsSync(candidate)) return candidate;
  }
  throw new Error(
    `No packaged MediaDesk binary found (looked for ${candidates.join(", ") || "none on this platform"}). ` +
      'Run "npm run dist:dir" first.',
  );
}

async function invoke(page, channel, payload) {
  return page.evaluate(
    ([name, arg]) => window.creatorhub.invoke(name, arg),
    [channel, payload],
  );
}

async function findDatabase(dataDir) {
  for (const name of DB_CANDIDATES) {
    const target = path.join(dataDir, name);
    try {
      const stat = await fs.stat(target);
      if (stat.size > 0) return target;
    } catch (error) {
      if (error?.code !== "ENOENT") throw error;
    }
  }
  return null;
}

async function verifyBridge(page, problems) {
  const bridge = await page.evaluate(() => typeof window.creatorhub?.invoke);
  if (bridge !== "function") {
    problems.push("preload bridge window.creatorhub.invoke is unavailable over file:// origin");
    return;
  }

  for(const retired of ["cli:exec","apikeys:issue","billing:status"]){
    const reply=await invoke(page,retired,{});
    if(reply?.error?.code!=="UNKNOWN_CHANNEL")problems.push("retired channel exposed: "+retired);
  }
  const saved=await invoke(page,"llm:set-config",{model:"fixture-118",apiKey:"synthetic-private-value",baseUrl:"https://example.invalid/v1"});
  if(!saved?.ok||JSON.stringify(saved).includes("synthetic-private-value"))problems.push("vault configuration failed or leaked");
  await page.waitForSelector("#chat-form textarea:enabled", { timeout: 30_000 });
  if ((await page.locator(".md-empty").count()) === 0) problems.push("clean empty canvas missing on startup");
  if ((await page.locator(".story-board img").count()) !== 0) problems.push("blank launch preloaded example artwork");
  await page.locator(".story-examples button").first().click();
  await page.waitForSelector(".story-board img");
  await page.getByText(/已逐张回读/).waitFor();
  if ((await page.locator(".story-strip img").count()) !== 4) problems.push("starter chip did not produce a four-page work");
}

async function main() {
  const executablePath = resolveExecutable();
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), "mediadesk-packaged-smoke-"));
  const problems = [];
  let app;

  try {
    const launch=()=>electron.launch({
      executablePath,
      args: ["--user-data-dir="+path.join(dataDir,"profile")],
      env: {
        ...process.env,
        MEDIADESK_E2E: "1",
        MEDIADESK_DATA_DIR: dataDir,
        MEDIADESK_COMPANION_PORT: "0",
        CREATORHUB_VAULT_PASSPHRASE: "packaged-smoke-passphrase",
      },
      timeout: 60_000,
    });

    app=await launch();
    const page = await app.firstWindow();
    page.on("console", (message) => {
      if (message.type() === "error") problems.push(`console error: ${message.text()}`);
    });
    page.on("pageerror", (error) => problems.push(`page error: ${error.message}`));

    await page.waitForSelector("#workspace-tabs .liquid-glass-tab", { timeout: 30_000 });
    const labels = await page.locator(".liquid-glass-tab .tab-label").allTextContents();
    if (labels.join(",") !== TABS.join(",")) {
      problems.push(`unexpected tab labels: ${labels.join(",")}`);
    }
    if ((await page.locator(".liquid-glass-tab").count()) !== TABS.length) {
      problems.push("unexpected number of workspace tabs");
    }

    await verifyBridge(page, problems);
    await app.close();
    app=await launch();
    const restored=await app.firstWindow();
    await restored.waitForSelector(".story-board img");
    const settings=await invoke(restored,"llm:get-config");
    const works=await invoke(restored,"studio:works",{op:"list"});
    if(settings?.data?.model!=="fixture-118"||settings.data.apiKeyPreview!=="synt****")problems.push("masked provider not restored");
    if(works?.data?.length!==1||works.data[0].count!==4)problems.push("four-page work not restored");

    if ((await findDatabase(dataDir)) === null) {
      problems.push(`SQLite database missing or empty under ${dataDir}`);
    }
  } finally {
    if (app) await app.close().catch(() => undefined);
    await fs.rm(dataDir, { recursive: true, force: true });
  }

  if (problems.length > 0) {
    console.error("Packaged smoke failed:");
    for (const problem of problems) console.error(`  - ${problem}`);
    process.exitCode = 1;
    return;
  }
  console.log(
    "Packaged smoke passed: app.asar boot, preload IPC, vault, SQLite persistence, zero console/page errors.",
  );
}

main().catch((error) => {
  console.error(`Packaged smoke crashed: ${error instanceof Error ? error.stack : String(error)}`);
  process.exitCode = 1;
});
