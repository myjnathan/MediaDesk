import fs from "node:fs/promises";
import fsSync from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { _electron as electron } from "playwright-core";

const ROOT = path.resolve(fileURLToPath(new URL("..", import.meta.url)));
const TABS = ["今日", "工坊", "排期", "账号"];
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

  const profileSet = await invoke(page, "cli:exec", {
    command: "profile set --name PackagedSmoke --niche AI效率 --platforms xiaohongshu",
  });
  if (!profileSet?.ok) problems.push(`profile set failed: ${JSON.stringify(profileSet)}`);

  const profileGet = await invoke(page, "cli:exec", { command: "profile get" });
  const name = profileGet?.ok ? profileGet.data?.data?.profile?.identity?.creatorName : undefined;
  if (name !== "PackagedSmoke") {
    problems.push(`profile get did not persist identity.name (got ${String(name)})`);
  }

  const draftCreate = await invoke(page, "cli:exec", {
    command: "draft create --title 打包验收草稿 --body 测试正文",
  });
  if (!draftCreate?.ok) problems.push(`draft create failed: ${JSON.stringify(draftCreate)}`);

  const issued = await invoke(page, "apikeys:issue", undefined);
  const plainKey = issued?.ok ? issued.data?.plainKey : undefined;
  if (typeof plainKey !== "string" || !plainKey.startsWith("md_live_")) {
    problems.push("apikeys:issue did not return a plainKey starting with md_live_");
  }

  const billing = await invoke(page, "billing:status", undefined);
  if (!billing?.ok) problems.push(`billing:status failed: ${JSON.stringify(billing)}`);
}

async function main() {
  const executablePath = resolveExecutable();
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), "mediadesk-packaged-smoke-"));
  const problems = [];
  let app;

  try {
    app = await electron.launch({
      executablePath,
      args: process.platform === "linux" ? ["--no-sandbox", "--disable-gpu"] : [],
      env: {
        ...process.env,
        MEDIADESK_E2E: "1",
        MEDIADESK_DATA_DIR: dataDir,
        MEDIADESK_COMPANION_PORT: "0",
        CREATORHUB_VAULT_PASSPHRASE: "packaged-smoke-passphrase",
      },
      timeout: 60_000,
    });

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

    await verifyBridge(page, problems);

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
