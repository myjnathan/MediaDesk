import fs from "node:fs/promises";
import fsSync from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { _electron as electron } from "playwright-core";

const ROOT = path.resolve(fileURLToPath(new URL("..", import.meta.url)));
const TABS = ["创作", "资料", "作品", "任务"];
const DB_CANDIDATES = ["mediadesk.db", "mediadesk.sqlite"];
const fixturePages = JSON.parse(await fs.readFile(path.join(ROOT, "tests/fixtures/factory/holdout/response.txt"), "utf8"));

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

  for (const retired of ["cli:exec", "apikeys:issue", "billing:status"]) {
    const reply = await invoke(page, retired, {});
    if (reply?.error?.code !== "UNKNOWN_CHANNEL") problems.push("retired channel exposed: " + retired);
  }
  const saved = await invoke(page, "llm:set-config", { model: "fixture-118", apiKey: "synthetic-private-value", baseUrl: "https://example.invalid/v1" });
  if (!saved?.ok || JSON.stringify(saved).includes("synthetic-private-value")) problems.push("vault configuration failed or leaked");

  await page.waitForSelector('textarea[aria-label="对话输入"]:enabled', { timeout: 30_000 });
  if ((await page.locator(".emptyWork").count()) === 0) problems.push("clean empty canvas missing on startup");
  if ((await page.locator(".stage-xhs img").count()) !== 0) problems.push("blank launch preloaded artwork");

  const stored = await invoke(page, "studio:works", {
    op: "bilingual-save",
    goal: "packaged smoke",
    edition: {
      xhs: { title: "打包验收图文", body: "雨停后先找侧光，让人物与背景分开。手机放低一点。", tags: ["摄影", "雨天"], pages: fixturePages },
      x: { text: "Packaged smoke framing notes for rainy streets.", posts: ["Packaged smoke framing notes for rainy streets."] },
    },
  });
  if (!stored?.ok) problems.push("bilingual work save failed: " + JSON.stringify(stored));
}

async function main() {
  const executablePath = resolveExecutable();
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), "mediadesk-packaged-smoke-"));
  const problems = [];
  let app;

  try {
    const launch = () => electron.launch({
      executablePath,
      args: ["--user-data-dir=" + path.join(dataDir, "profile")],
      env: {
        ...process.env,
        MEDIADESK_E2E: "1",
        MEDIADESK_DATA_DIR: dataDir,
        MEDIADESK_COMPANION_PORT: "0",
        CREATORHUB_VAULT_PASSPHRASE: "packaged-smoke-passphrase",
      },
      timeout: 60_000,
    });

    app = await launch();
    const page = await app.firstWindow();
    page.on("console", (message) => {
      if (message.type() === "error") problems.push(`console error: ${message.text()}`);
    });
    page.on("pageerror", (error) => problems.push(`page error: ${error.message}`));

    await page.waitForSelector(".md-nav button", { timeout: 30_000 });
    const labels = await page.locator(".md-nav button").allTextContents();
    if (labels.join(",") !== TABS.join(",")) {
      problems.push(`unexpected nav labels: ${labels.join(",")}`);
    }
    if ((await page.locator(".md-nav button").count()) !== TABS.length) {
      problems.push("unexpected number of top level areas");
    }

    await verifyBridge(page, problems);
    await app.close();

    app = await launch();
    const restored = await app.firstWindow();
    await restored.waitForSelector('textarea[aria-label="对话输入"]:enabled', { timeout: 30_000 });
    const settings = await invoke(restored, "llm:get-config");
    if (settings?.data?.model !== "fixture-118" || settings.data.apiKeyPreview !== "synt****") {
      problems.push("masked provider not restored");
    }
    const list = await invoke(restored, "studio:works", { op: "bilingual-list" });
    if (!list?.ok || list.data.length !== 1 || list.data[0].xhs.title !== "打包验收图文") {
      problems.push("bilingual work not restored: " + JSON.stringify(list));
    } else {
      await restored.waitForSelector(".savedList button");
      await restored.locator(".savedList button").filter({ hasText: "打包验收图文" }).click();
      await restored.waitForSelector(".workspace .stage-xhs .paper img");
      if ((await restored.locator(".stage-xhs .thumbs button").count()) !== 4) {
        problems.push("four-page work did not render after restore");
      }
    }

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
    "Packaged smoke passed: clean-slate boot, preload IPC, vault, SQLite persistence, work restore, zero console/page errors.",
  );
}

main().catch((error) => {
  console.error(`Packaged smoke crashed: ${error instanceof Error ? error.stack : String(error)}`);
  process.exitCode = 1;
});
