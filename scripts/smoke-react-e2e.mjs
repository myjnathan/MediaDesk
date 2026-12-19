import { checkCardZip } from "./check-card-zip.mjs";
import fs from "node:fs/promises";
import fsSync from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { _electron as electron } from "playwright-core";
import { BAD_KEY, closeElectronApp, GOOD_KEY, startLlmStub } from "./smoke-llm-stub.mjs";
import { runChatFlow } from "./smoke-chat-flow.mjs";
import { runMcpPullOnlyFlow } from "./smoke-mcp-flow.mjs";
import { runScheduleFlow } from "./smoke-schedule-flow.mjs";
import { runQueueFlow } from "./smoke-queue-flow.mjs";
import { runFeedPlanFlow } from "./smoke-feed-plan-flow.mjs";
import { runWorkshopFlows } from "./smoke-workshop-flows.mjs";
import { runPhase2Flow } from "./smoke-phase2-flow.mjs";
import { collectIpcFailures } from "./smoke-ipc-audit.mjs";
import { waitForFile, waitForText } from "./smoke-helpers.mjs";
import {
  runSqliteRuntimeCheck,
  seedLegacyDraft,
  verifyAppMigration,
} from "./smoke-sqlite-runtime.mjs";

const ROOT = path.resolve(fileURLToPath(new URL("..", import.meta.url)));
const MAIN = path.join(ROOT, "dist/electron-vite/main/index.mjs");
const TABS = ["today", "workshop", "schedule", "accounts"];
const SHORTCUTS = ["1", "2", "3", "4"];
const MODIFIER = process.platform === "darwin" ? "Meta" : "Control";
const BANNED_ORANGE = /#(?:ff9500|ff9f0a|ff8c00|f97316|ea580c|d94e28)\b|rgba?\(\s*255\s*,\s*(?:149|159|140|115)\s*,/i;

async function main() {
  const startedAt = Date.now();
  const logStage = (name) => console.log(`[e2e +${Math.round((Date.now() - startedAt) / 1000)}s] ${name}`);
  if (!fsSync.existsSync(MAIN)) throw new Error("dist/electron-vite/main/index.mjs is missing; run `npm run build` first.");
  const require = createRequire(import.meta.url);
  const executablePath = require("electron");
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), "mediadesk-react-e2e-data-"));
  const workDir = await fs.mkdtemp(path.join(os.tmpdir(), "mediadesk-react-e2e-cwd-"));
  const exportDir = path.join(workDir, "export-out");
  const problems = [];
  let app;
  let stub;

  try {
    logStage("sqlite-check");
    problems.push(...(await runSqliteRuntimeCheck()).problems);
    const legacyDraftId = await seedLegacyDraft(dataDir);
    logStage("launch");
    stub = await startLlmStub();
    app = await electron.launch({
      executablePath,
      args: process.platform === "linux" ? ["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu", MAIN] : [MAIN],
      cwd: workDir,
      env: {
        ...process.env,
        MEDIADESK_E2E: "1",
        MEDIADESK_E2E_PHASE2_FIXTURE: "1",
        MEDIADESK_DATA_DIR: dataDir,
        MEDIADESK_E2E_EXPORT_DIR: exportDir,
        MEDIADESK_MUSE_INACTIVITY_MS: "8000",
        MEDIADESK_COMPANION_PORT: "0",
        CREATORHUB_VAULT_PASSPHRASE: "e2e-vault-passphrase",
      },
      timeout: 30_000,
    });

    const page = await app.firstWindow();
    page.on("console", (message) => {
      if (message.type() === "error") problems.push(`console error: ${message.text()}`);
    });
    page.on("pageerror", (error) => problems.push(`page error: ${error.message}`));

    await page.reload({ waitUntil: "domcontentloaded" });
    await page.waitForSelector("#workspace-tabs .liquid-glass-tab", { timeout: 20_000 });
    problems.push(...verifyAppMigration(dataDir, legacyDraftId));

    const bridge = await page.evaluate(() => typeof window.creatorhub?.invoke);
    if (bridge !== "function") problems.push("preload bridge window.creatorhub.invoke is unavailable");

    const tabCount = await page.locator(".liquid-glass-tab").count();
    if (tabCount !== TABS.length) problems.push(`expected ${TABS.length} Liquid Glass tabs, found ${tabCount}`);
    const labels = await page.locator(".liquid-glass-tab .tab-label").allTextContents();
    if (labels.join(",") !== "今日,工坊,排期,账号") problems.push(`unexpected tab labels: ${labels.join(",")}`);

    const glass = await page.evaluate(() => {
      const tabbar = document.querySelector(".shell-tabbar");
      const titlebar = document.querySelector(".shell-titlebar");
      const surface = document.querySelector(".liquid-surface");
      if (!tabbar || !titlebar || !surface) return null;
      const root = getComputedStyle(document.documentElement);
      const body = getComputedStyle(document.body);
      const nested = document.querySelectorAll(".liquid-surface .liquid-surface, .shell-panel .shell-panel").length;
      const nestedCards = document.querySelectorAll(
        ".bento-card .bento-card, .platform-card .platform-card, .session-card .session-card, .studio-section .studio-section",
      ).length;
      const sheets = [...document.styleSheets]
        .flatMap((sheet) => {
          try {
            return [...sheet.cssRules].map((rule) => rule.cssText);
          } catch {
            return [];
          }
        })
        .join("\n");
      return {
        graphite900: root.getPropertyValue("--graphite-900").trim().toLowerCase(),
        brandBlue: root.getPropertyValue("--brand-blue").trim().toLowerCase(),
        primaryInk: root.getPropertyValue("--primary-ink").trim().toLowerCase(),
        fontFamily: body.fontFamily,
        nested,
        nestedCards,
        sheets,
      };
    });
    if (!glass) problems.push("Liquid Glass shell elements are missing");
    else {
      if (glass.graphite900 !== "#1d1d1f") problems.push(`--graphite-900 token is not #1d1d1f`);
      if (glass.brandBlue !== "#0095ff") problems.push(`--brand-blue token is not #0095ff`);
      if (glass.primaryInk !== "#3c3b41") problems.push(`--primary-ink token is not #3c3b41`);
      if (glass.nested > 0) problems.push(`found ${glass.nested} nested glass surfaces`);
      if (glass.nestedCards > 0) problems.push(`found ${glass.nestedCards} nested card surfaces`);
      if (BANNED_ORANGE.test(glass.sheets)) problems.push("banned orange detected in loaded stylesheets");
    }

    for (const [index, key] of SHORTCUTS.entries()) {
      await page.keyboard.press(`${MODIFIER}+${key}`);
      await page.waitForFunction(
        (id) => document.getElementById(`tab-${id}`)?.getAttribute("aria-selected") === "true",
        TABS[index],
        { timeout: 10_000 },
      );
    }

    logStage("today");
    await page.click("#tab-today");
    await page.waitForSelector("#panel-today:not([hidden])", { timeout: 10_000 });
    for (const id of ["today-goals", "idea-inbox", "viral-topics", "today-recent-drafts"]) {
      if ((await page.locator(`#${id}`).count()) === 0) problems.push(`Today pane is missing #${id}`);
    }

    await page.click("#btn-today-media");
    await page.waitForSelector("#btn-media-import", { timeout: 10_000 });
    await page.click("#tab-today");
    if (await page.locator("#btn-today-resume").count()) {
      await page.click("#btn-today-resume");
      await page.waitForSelector("#btn-render-card", { timeout: 10_000 });
    }
    logStage("workshop");
    await page.click("#tab-workshop");
    await page.waitForSelector("#panel-workshop:not([hidden])", { timeout: 10_000 });
    await page.click("#btn-new-draft");
    await waitForText(page, "#draft-status-line", "已新建草稿");
    await page.waitForSelector("#draft-list .draft-select", { timeout: 10_000 });
    await page.fill("#draft-title", "E2E 卡片草稿");
    await page.fill("#draft-editor", "# E2E 标题\n\n第一段正文。\n\n---\n\n第二页正文。");
    await page.click("#tab-today");
    await page.click("#btn-today-resume");
    if ((await page.inputValue("#draft-title")) !== "E2E 卡片草稿") throw new Error("Resume lost unsaved title");
    await page.click("#btn-editor-save");
    await waitForText(page, "#editor-status", "已保存");

    logStage("card-export");
    await page.click("#btn-render-card");
    await waitForText(page, "#card-status", "共 ");
    if ((await page.getAttribute("#card-status", "data-tone")) === "error") {
      problems.push(`card render failed: ${await page.textContent("#card-status")}`);
    }
    await page.click("#btn-export-zip");
    await waitForText(page, "#export-status", "已导出", 30_000);
    const zipFile = await waitForFile(exportDir, /-cards\.zip$/);
    if (!zipFile) throw new Error("ZIP export missing");
    checkCardZip(await fs.readFile(zipFile), 2, 1080, 1440);
    // Delete only the previous test artifact so stale UI status cannot pass a retry.
    for (let attempt = 2; attempt <= 3; attempt++) {
      await fs.unlink(zipFile);
      await page.click("#btn-export-zip");
      await waitForText(page, "#export-status", "已导出", 30_000);
      checkCardZip(await fs.readFile(zipFile), 2, 1080, 1440);
    }

    logStage("workshop-flows");
    const workshopFlow = await runWorkshopFlows({ page, app, problems, stub });

    logStage("phase2");
    await runPhase2Flow({ page, problems });

    logStage("schedule");
    await page.click("#tab-schedule");
    await page.waitForSelector("#panel-schedule:not([hidden])", { timeout: 10_000 });
    const weekDays = await page.locator("#schedule-week-grid .schedule-day").count();
    if (weekDays !== 7) problems.push(`expected 7 week day cells, found ${weekDays}`);
    await page.click("#btn-schedule-toggle-create");
    await page.waitForFunction(() => Boolean(document.getElementById("schedule-draft")?.value), undefined, {
      timeout: 10_000,
    });
    await page.click("#btn-schedule-save-draft");
    await waitForText(page, "#schedule-status-line", "已保存为排期草稿");
    await page.click("#btn-schedule-view-list");
    await page.waitForFunction(() => document.getElementById("schedule-list-view")?.hidden === false);
    await page.waitForSelector("#schedule-list .schedule-item", { timeout: 10_000 });

    await runScheduleFlow({ page, app, problems });
    const queueFlow = await runQueueFlow({ page, app, problems });
    await runFeedPlanFlow({ page, app, problems });

    logStage("accounts");
    await page.click("#tab-accounts");
    await page.waitForSelector("#panel-accounts:not([hidden])", { timeout: 10_000 });
    const expectedPlatforms = await page.evaluate(async () => {
      const result = await window.creatorhub.invoke("platforms:list", undefined);
      return result?.ok && Array.isArray(result.data) ? result.data.length : 0;
    });
    await page.waitForFunction(
      (expected) =>
        document.querySelectorAll("#platform-grid .platform-card").length === expected &&
        document.querySelectorAll("#session-grid .session-card").length === expected,
      expectedPlatforms,
      { timeout: 15_000 },
    );

    await page.click("#btn-accounts-tab-ai");
    await page.waitForSelector("#llm-form", { timeout: 10_000 });
    await page.click("#llm-preset-deepseek");
    await page.waitForFunction(() => document.getElementById("llm-model")?.value === "deepseek-chat");
    await page.fill("#llm-api-key", "sk-e2e-test");
    await page.click("#llm-form button[type=submit]");
    await waitForText(page, "#llm-status", "已配置");

    await page.click("#btn-accounts-tab-style");
    await page.waitForSelector("#style-input", { timeout: 10_000 });
    await page.fill("#style-input", "保持简洁、具体的写作风格。");
    await page.click("#btn-style-save");
    await waitForText(page, "#style-status", "已保存");

    logStage("chat");
    await runChatFlow({ page, stub, goodKey: GOOD_KEY, badKey: BAD_KEY, problems });

    logStage("cc-switch-hub");
    await page.click("#tab-accounts");
    await page.waitForSelector("#panel-accounts:not([hidden])", { timeout: 10_000 });
    await page.click("#btn-accounts-tab-ai");
    await page.waitForSelector("#llm-switcher-hub", { timeout: 10_000 });
    await page.click("#btn-llm-open-import");
    await page.waitForSelector("#llm-import-input", { timeout: 10_000 });
    await page.fill(
      "#llm-import-input",
      `ccswitch://v1/import?resource=provider&app=openai&name=StubRelay&endpoint=${encodeURIComponent(stub.baseUrl)}&apiKey=${GOOD_KEY}&model=stub-chat-pro`,
    );
    await page.click("#btn-llm-import-parse");
    await page.waitForFunction(
      () => document.getElementById("llm-provider-name")?.value === "StubRelay",
      undefined,
      { timeout: 10_000 },
    );
    await page.click("#llm-speedtest-panel > summary");
    await page.click("#btn-llm-speedtest-run");
    await waitForText(page, "#llm-test-status", "测速完成");
    await page.click("#btn-llm-fetch-models");
    await page.waitForSelector('#llm-fetched-model-list [data-model-id="stub-writer-fast"]', {
      timeout: 10_000,
    });
    await page.click('[data-use-model="stub-writer-fast"]');
    await page.waitForFunction(
      () => document.getElementById("llm-model")?.value === "stub-writer-fast",
      undefined,
      { timeout: 10_000 },
    );
    await page.click("#llm-form button[type=submit]");
    await waitForText(page, "#llm-status", "StubRelay");
    const providerCards = await page.locator("#llm-provider-list .llm-provider-card").count();
    if (providerCards < 2) {
      problems.push(`expected >= 2 saved providers in CC Switch hub, found ${providerCards}`);
    }
    const inactiveBtn = page.locator('#llm-provider-list .llm-provider-card [data-provider-action="activate"]').first();
    await inactiveBtn.click();
    await waitForText(page, "#llm-test-status", "已切换至");

    logStage("tailremote");
    await page.click("#btn-accounts-tab-remote");
    await page.waitForSelector("#tailremote-panel", { timeout: 10_000 });
    await page.waitForSelector("#tailremote-run-badge", { timeout: 10_000 });
    for (const id of ["tailremote-direct-port", "tailremote-wake-target", "btn-tailremote-wake"]) {
      if ((await page.locator(`#${id}`).count()) === 0) {
        problems.push(`TailRemote panel is missing #${id}`);
      }
    }
    await page.click("#btn-tailremote-wake");
    await waitForText(page, "#tailremote-status", "请输入要唤醒的");

    logStage("mcp");
    await runMcpPullOnlyFlow({ page, problems });

    logStage("ipc-audit");
    const ipcFailures = await app.evaluate(() => globalThis.__mediadeskIpcAudit ?? []);
    problems.push(
      ...collectIpcFailures({
        audit: ipcFailures,
        queueGuardrailRefusals: queueFlow?.guardrailRefusals ?? 0,
        assetInUseRefusals: workshopFlow?.assetInUseRefusals ?? 0,
        goalInvalidRefusals: workshopFlow?.goalInvalidRefusals ?? 0,
      }),
    );
  } catch (error) {
    const audit = app
      ? await app.evaluate(() => globalThis.__mediadeskIpcAudit ?? []).catch(() => [])
      : [];
    const detail = audit.length > 0 ? `\nIPC audit: ${JSON.stringify(audit)}` : "";
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`${message}${detail}`);
  } finally {
    if (app) await closeElectronApp(app);
    if (stub) await stub.close().catch(() => undefined);
    await fs.rm(dataDir, { recursive: true, force: true });
    await fs.rm(workDir, { recursive: true, force: true });
  }

  if (problems.length > 0) {
    console.error("React shell E2E failed:");
    for (const problem of problems) console.error(`  - ${problem}`);
    process.exitCode = 1;
    return;
  }
  console.log(
    "React shell E2E passed: streamlined 4-pane Opal Glass shell, persistent 3-skin fluffy pet + contextual Pi chat, Today 3-zone dashboard, Workshop single-drawer studio, calendar-first Schedule, unified Accounts settings, MCP pull-only import, tokens & Craft Floor clean.",
  );
}

main().catch((error) => {
  console.error(`React shell E2E crashed: ${error instanceof Error ? error.stack : String(error)}`);
  process.exitCode = 1;
});
