// Focused end-to-end coherence smoke: drives the real Electron shell through
// all 9 audit seams (health banner, profile opponents, idea platform picker,
// palette domains, workshop→schedule, schedule→workshop, hook summary).
// Standalone: `npm run smoke:coherence` (needs a prior `npm run build`).

import fs from "node:fs/promises";
import fsSync from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { _electron as electron } from "playwright-core";
import { closeElectronApp } from "./smoke-llm-stub.mjs";
import { waitForText } from "./smoke-helpers.mjs";

const ROOT = path.resolve(fileURLToPath(new URL("..", import.meta.url)));
const MAIN = path.join(ROOT, "dist/electron-vite/main/index.mjs");
const MODIFIER = process.platform === "darwin" ? "Meta" : "Control";
const DRAFT_TITLE = "Coherence 草稿";

const wait = (page, selector, timeout = 10_000) => page.waitForSelector(selector, { timeout });
const openTab = async (page, tab) => {
  await page.click(`#tab-${tab}`);
  await page.waitForSelector(`#panel-${tab}:not([hidden])`, { timeout: 10_000 });
};

async function runCoherenceFlow({ page, problems }) {
  // 1. Cold-start health banner → doctor card.
  await openTab(page, "today");
  if ((await page.locator("#today-health-banner").count()) === 0) {
    problems.push("cold-start #today-health-banner is missing");
  } else {
    await page.click("#btn-today-open-doctor");
    await wait(page, "#doctor-health-card");
  }

  // 2. Creator profile opponents persist across a reload.
  await page.click("#btn-accounts-tab-style");
  await wait(page, "#creator-profile-card");
  await page.waitForTimeout(400);
  await page.fill("#profile-opponents", "甲账号,乙账号");
  await page.click("#btn-profile-save");
  await waitForText(page, "#profile-status", "已保存");
  await page.reload({ waitUntil: "domcontentloaded" });
  await wait(page, "#workspace-tabs .liquid-glass-tab");
  await openTab(page, "accounts");
  await page.click("#btn-accounts-tab-style");
  await wait(page, "#profile-opponents");
  await page
    .waitForFunction(
      () => (document.getElementById("profile-opponents")?.value ?? "").includes("甲账号"),
      undefined,
      { timeout: 5_000 },
    )
    .catch(() => undefined);
  if (!(await page.inputValue("#profile-opponents")).includes("甲账号")) {
    problems.push("#profile-opponents did not reload after save");
  }

  // 3. Idea platform picker routes the schedule to xiaohongshu.
  await openTab(page, "today");
  await page.selectOption("#idea-platform-select", "xiaohongshu");
  await page.evaluate(async () => {
    await window.creatorhub.invoke("schedule:queue-save", {
      platform: "xiaohongshu",
      timezone: "Asia/Shanghai",
      slots: [{ dayOfWeek: 1, hour: 10, minute: 0 }],
    });
  });
  await page.fill("#idea-title", "coherence-idea");
  await page.click("#btn-idea-save");
  await wait(page, "#idea-list .idea-clean-row");
  const ideaRow = page.locator("#idea-list .idea-clean-row").filter({ hasText: "coherence-idea" }).first();
  if ((await ideaRow.count()) === 0) {
    problems.push("idea inbox did not create coherence-idea");
  } else {
    await ideaRow.locator('[data-idea-action="schedule"]').click();
    await page.waitForTimeout(800);
    const items = await page.evaluate(async () => {
      const result = await window.creatorhub.invoke("schedule:list", undefined);
      return result?.ok && Array.isArray(result.data?.items) ? result.data.items : [];
    });
    if (!items.some((item) => item.platform === "xiaohongshu")) {
      const status = (await page.textContent("#idea-inbox-status")) ?? "";
      problems.push(`idea schedule did not target xiaohongshu (status: ${status.trim()})`);
    }
  }

  // 4. Command Palette recognises the added CLI domains.
  await page.keyboard.press(`${MODIFIER}+k`);
  await wait(page, "#command-palette-input");
  for (const [query, label] of [
    ["doctor", "一键环境诊断"],
    ["profile get", "查看创作者档案"],
    ["media stats", "查看临时预览缓存"],
  ]) {
    await page.fill("#command-palette-input", query);
    await page.waitForTimeout(120);
    if (!(await page.locator("#command-palette").innerText()).includes(label)) {
      problems.push(`command palette missing preset for "${query}"`);
    }
  }
  await page.keyboard.press("Escape");

  // 5. Workshop → schedule handoff and shared platform sync.
  await openTab(page, "workshop");
  await page.click("#btn-new-draft");
  await waitForText(page, "#draft-status-line", "已新建草稿");
  await page.fill("#draft-title", DRAFT_TITLE);
  await page.fill("#draft-editor", "# 三个方法省 50% 时间\n\n这是一段可读的开头正文。");
  await page.click("#btn-editor-save");
  await waitForText(page, "#editor-status", "已保存");
  await page.selectOption("#push-platform", "x");
  await page.click("#btn-rail-review");
  await wait(page, "#guardrail-platform");
  if ((await page.inputValue("#guardrail-platform")) !== "x") {
    problems.push("#guardrail-platform is not synced with #push-platform");
  }
  await page.click("#btn-rail-export");
  await wait(page, "#btn-workshop-schedule");
  await page.click("#btn-workshop-schedule");
  await waitForText(page, "#push-status", "已加入");

  // 6. Schedule 改稿 jumps back to Workshop with the draft selected.
  await openTab(page, "schedule");
  await page.click("#btn-schedule-view-list");
  await page.waitForFunction(() => document.getElementById("schedule-list-view")?.hidden === false);
  const rows = page.locator('#schedule-list .schedule-item [data-action="open-draft"]');
  if ((await rows.count()) === 0) {
    problems.push("schedule row is missing the 改稿 button");
  } else {
    await rows.last().click();
    await wait(page, "#panel-workshop:not([hidden])");
    if (!(await page.inputValue("#draft-title")).includes(DRAFT_TITLE)) {
      problems.push("改稿 did not reselect the scheduled draft");
    }
  }

  // 7. Unified review renders the 110-char hook summary.
  await page.click("#btn-rail-review");
  await wait(page, "#btn-unified-review");
  await page.click("#btn-unified-review");
  await wait(page, "#style-hook-summary", 20_000);
  const summary = (await page.textContent("#style-hook-summary")) ?? "";
  const verdict = await page.getAttribute("#style-hook-summary", "data-verdict");
  if (!verdict || !summary.includes("钩子分") || !summary.includes("张力信号")) {
    problems.push("#style-hook-summary is missing score/tension info");
  }
}

async function main() {
  if (!fsSync.existsSync(MAIN)) throw new Error("dist/electron-vite/main/index.mjs missing; run `npm run build` first.");
  const require = createRequire(import.meta.url);
  const executablePath = require("electron");
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), "mediadesk-coherence-data-"));
  const workDir = await fs.mkdtemp(path.join(os.tmpdir(), "mediadesk-coherence-cwd-"));
  const problems = [];
  let app;
  try {
    app = await electron.launch({
      executablePath,
      args: process.platform === "linux" ? ["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu", MAIN] : [MAIN],
      cwd: workDir,
      env: {
        ...process.env,
        MEDIADESK_E2E: "1",
        MEDIADESK_DATA_DIR: dataDir,
        MEDIADESK_COMPANION_PORT: "0",
        CREATORHUB_VAULT_PASSPHRASE: "coherence-vault-passphrase",
      },
      timeout: 30_000,
    });
    const page = await app.firstWindow();
    page.on("pageerror", (error) => problems.push(`page error: ${error.message}`));
    await page.reload({ waitUntil: "domcontentloaded" });
    await wait(page, "#workspace-tabs .liquid-glass-tab", 20_000);
    await runCoherenceFlow({ page, problems });
  } catch (error) {
    problems.push(error instanceof Error ? error.message : String(error));
  } finally {
    if (app) await closeElectronApp(app);
    await fs.rm(dataDir, { recursive: true, force: true });
    await fs.rm(workDir, { recursive: true, force: true });
  }
  if (problems.length > 0) {
    console.error("Coherence smoke failed:");
    for (const problem of problems) console.error(`  - ${problem}`);
    process.exitCode = 1;
    return;
  }
  console.log("Coherence smoke passed: health, profile, ideas, palette, workshop↔schedule and hook summary are wired.");
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(`Coherence smoke crashed: ${error instanceof Error ? error.stack : String(error)}`);
    process.exitCode = 1;
  });
}
