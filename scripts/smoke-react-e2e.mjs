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
import { runEvergreenFlow } from "./smoke-evergreen-flow.mjs";
import { runContentMixFlow } from "./smoke-content-mix-flow.mjs";
import { runBulkImportFlow } from "./smoke-bulk-import-flow.mjs";
import { runAnalyticsFlow } from "./smoke-analytics-flow.mjs";
import { runFeedPlanFlow } from "./smoke-feed-plan-flow.mjs";
import { runLibraryFlow } from "./smoke-library-flow.mjs";
import { runWorkshopFlows } from "./smoke-workshop-flows.mjs";
import { runCompanionFlow, stopCompanion } from "./smoke-companion-flow.mjs";
import { runPwaFlow } from "./smoke-pwa-flow.mjs";
import { runPhase2Flow } from "./smoke-phase2-flow.mjs";
import { collectIpcFailures } from "./smoke-ipc-audit.mjs";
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
async function waitForFile(dir, pattern, timeoutMs = 15_000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    try {
      const names = await fs.readdir(dir);
      const match = names.find((name) => pattern.test(name));
      if (match) return path.join(dir, match);
    } catch {
      // The export directory is created by the handler on first export.
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  return null;
}
async function waitForText(page, selector, needle, timeoutMs = 10_000) {
  try {
    await page.waitForFunction(
      ({ selector: target, needle: text }) =>
        (document.querySelector(target)?.textContent || "").includes(text),
      { selector, needle },
      { timeout: timeoutMs },
    );
  } catch {
    const actual = await page.textContent(selector).catch(() => "<missing>");
    throw new Error(`waitForText(${selector}, "${needle}") timed out; actual: "${actual}"`);
  }
}
async function main() {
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
    problems.push(...(await runSqliteRuntimeCheck()).problems);
    const legacyDraftId = await seedLegacyDraft(dataDir);
    stub = await startLlmStub();
    app = await electron.launch({
      executablePath,
      args: process.platform === "linux" ? ["--no-sandbox", MAIN] : [MAIN],
      cwd: workDir,
      env: {
        ...process.env,
        MEDIADESK_E2E: "1",
        MEDIADESK_E2E_PHASE2_FIXTURE: "1",
        MEDIADESK_DATA_DIR: dataDir,
        MEDIADESK_E2E_EXPORT_DIR: exportDir, MEDIADESK_MUSE_INACTIVITY_MS: "8000",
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

    const svgCount = await page.locator(".liquid-glass-tab svg").count();
    if (svgCount !== TABS.length) problems.push(`expected ${TABS.length} Lucide vector icons, found ${svgCount}`);

    const labels = await page.locator(".liquid-glass-tab .tab-label").allTextContents();
    if (labels.join(",") !== "今日,工坊,排期,账号") problems.push(`unexpected tab labels: ${labels.join(",")}`);
    for (const label of labels) {
      if (!/^[一-鿿]+$/.test(label.trim())) problems.push(`tab label is not crisp CJK text: ${label}`);
    }

    const glass = await page.evaluate(() => {
      const tabbar = document.querySelector(".shell-tabbar");
      const titlebar = document.querySelector(".shell-titlebar");
      const surface = document.querySelector(".liquid-surface");
      if (!tabbar || !titlebar || !surface) return null;
      const blur = (element) => getComputedStyle(element).backdropFilter || getComputedStyle(element).webkitBackdropFilter || "";
      const root = getComputedStyle(document.documentElement);
      const body = getComputedStyle(document.body);
      const nested = document.querySelectorAll(".liquid-surface .liquid-surface, .shell-panel .shell-panel").length;
      const CARD_SELECTOR = ".bento-card, .platform-card, .session-card, .studio-section";
      const nestedCards = [...document.querySelectorAll(CARD_SELECTOR)].filter(
        (card) =>
          card.closest(".liquid-surface") !== null ||
          (card.parentElement !== null && card.parentElement.closest(CARD_SELECTOR) !== null),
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
        tabbarBlur: blur(tabbar),
        titlebarBlur: blur(titlebar),
        surfaceBlur: blur(surface),
        radius: getComputedStyle(tabbar).borderRadius,
        brandBlueStrong: root.getPropertyValue("--brand-blue-strong").trim(),
        brandBlue: root.getPropertyValue("--brand-blue").trim(),
        graphite900: root.getPropertyValue("--graphite-900").trim(),
        fontFamily: body.fontFamily,
        nested,
        nestedCards,
        sheets,
      };
    });
    if (!glass) {
      problems.push("Liquid Glass shell elements are missing");
    } else {
      for (const key of ["tabbarBlur", "titlebarBlur", "surfaceBlur"]) {
        if (!String(glass[key]).includes("blur")) problems.push(`${key} does not use a liquid glass blur`);
      }
      if (!glass.radius || glass.radius === "0px") problems.push("tab bar does not use the glass pill radius");
      if (glass.brandBlueStrong.toLowerCase() !== "#007aff") problems.push("--brand-blue-strong token is not #007aff");
      if (glass.brandBlue.toLowerCase() !== "#0095ff") problems.push("--brand-blue token is not #0095ff");
      if (glass.graphite900.toLowerCase() !== "#1d1d1f") problems.push("--graphite-900 token is not #1d1d1f");
      if (!glass.fontFamily.includes("PingFang SC")) problems.push("CJK typography stack is missing PingFang SC");
      if (glass.nested !== 0) problems.push(`Craft Floor violation: ${glass.nested} nested card surfaces`);
      if (glass.nestedCards !== 0) {
        problems.push(`Craft Floor violation: ${glass.nestedCards} Bento/Platform/Session/Studio cards nested in a surface`);
      }
      if (BANNED_ORANGE.test(glass.sheets)) problems.push("design-token violation: banned orange color in stylesheets");
    }

    for (const [index, tab] of TABS.entries()) {
      await page.click(`#tab-${tab}`);
      await page.waitForFunction(
        (id) => {
          const button = document.getElementById(`tab-${id}`);
          const panel = document.getElementById(`panel-${id}`);
          return Boolean(button) && button.getAttribute("aria-selected") === "true" && Boolean(panel) && panel.hidden === false;
        },
        tab,
        { timeout: 10_000 },
      );
      if (index === 0) {
        await page.keyboard.press(`${MODIFIER}+3`);
        await page.waitForFunction(
          () => document.getElementById("tab-schedule")?.getAttribute("aria-selected") === "true",
          undefined,
          { timeout: 10_000 },
        );
      }
    }

    for (const [index, key] of SHORTCUTS.entries()) {
      await page.keyboard.press(`${MODIFIER}+${key}`);
      await page.waitForFunction(
        (id) => document.getElementById(`tab-${id}`)?.getAttribute("aria-selected") === "true",
        TABS[index],
        { timeout: 10_000 },
      );
    }

    // --- Today pane: briefing, subagent strip and STYLE.md controls
    await page.click("#tab-today");
    await page.waitForSelector("#panel-today:not([hidden])", { timeout: 10_000 });
    for (const id of [
      "today-date",
      "billing-status",
      "today-quota",
      "today-snapshot-count",
      "btn-briefing",
      "briefing-output",
      "subagent-count",
      "btn-subagent-toggle",
      "subagent-list",
      "style-capsule",
      "style-editor",
      "style-input",
      "style-count",
      "btn-style-save",
      "style-status",
    ]) {
      if ((await page.locator(`#${id}`).count()) === 0) problems.push(`Today pane is missing #${id}`);
    }
    await page.click("#btn-subagent-toggle");
    await page.waitForFunction(() => document.getElementById("subagent-list")?.hidden === false);
    await page.click("#style-capsule");
    await page.waitForFunction(() => document.getElementById("style-editor")?.hidden === false);
    await page.fill("#style-input", "保持简洁、具体的写作风格。");

    // --- Workshop: create/edit/save a draft, MCP drawer and Studio card export
    await page.click("#tab-workshop");
    await page.waitForSelector("#panel-workshop:not([hidden])", { timeout: 10_000 });
    await page.click("#btn-new-draft");
    await waitForText(page, "#draft-status-line", "已新建草稿");
    await page.waitForSelector("#draft-list .draft-select", { timeout: 10_000 });
    await page.fill("#draft-title", "E2E 卡片草稿");
    await page.fill("#draft-editor", "# E2E 标题\n\n第一段正文。\n\n---\n\n第二页正文。");
    await page.click("#btn-editor-save");
    await waitForText(page, "#editor-status", "已保存");

    await page.click("#mcp-drawer > summary");
    await page.waitForFunction(() => document.getElementById("mcp-drawer")?.hasAttribute("open"));
    await page.waitForSelector("#mcp-preset-list .draft-select", { timeout: 10_000 });
    for (const id of [
      "btn-open-mcp-workshop",
      "mcp-json-input",
      "btn-mcp-import-json",
      "mcp-preset-form",
      "mcp-server-list",
      "mcp-tool-list",
    ]) {
      if ((await page.locator(`#${id}`).count()) === 0) problems.push(`MCP drawer is missing #${id}`);
    }

    await page.click("#btn-render-card");
    await waitForText(page, "#card-status", "共 ");
    if ((await page.getAttribute("#card-status", "data-tone")) === "error") {
      problems.push(`card render failed: ${await page.textContent("#card-status")}`);
    }
    const previewPages = await page
      .locator("#card-preview .card-page, #card-preview .card-page-placeholder")
      .count();
    if (previewPages === 0) problems.push("card preview rendered no pages");

    await page.click("#btn-export-zip");
    await waitForText(page, "#export-status", "已导出", 30_000);
    if ((await page.getAttribute("#export-status", "data-tone")) === "error") {
      problems.push(`card export failed: ${await page.textContent("#export-status")}`);
    }
    const zipFile = await waitForFile(exportDir, /-cards\.zip$/);
    if (!zipFile) problems.push(`ZIP export was not written under ${exportDir}`);
    const workshopFlow = await runWorkshopFlows({ page, app, problems, exportDir, stub });

    // --- Phase-2 creators: single + batch draft dispatch through the page drivers
    await runPhase2Flow({ page, problems });

    // --- Schedule: save a draft-only item and switch week/list views
    await page.click("#tab-schedule");
    await page.waitForSelector("#panel-schedule:not([hidden])", { timeout: 10_000 });
    await page.waitForFunction(() => Boolean(document.getElementById("schedule-draft")?.value), undefined, {
      timeout: 10_000,
    });
    await page.click("#btn-schedule-save-draft");
    await waitForText(page, "#schedule-status-line", "已保存为排期草稿");
    const weekDays = await page.locator("#schedule-week-grid .schedule-day").count();
    if (weekDays !== 7) problems.push(`expected 7 week day cells, found ${weekDays}`);
    await page.click("#btn-schedule-view-list");
    await page.waitForFunction(() => document.getElementById("schedule-list-view")?.hidden === false);
    await page.waitForSelector("#schedule-list .schedule-item", { timeout: 10_000 });

    await runScheduleFlow({ page, app, problems });
    const queueFlow = await runQueueFlow({ page, app, problems });
    await runEvergreenFlow({ page, app, problems });
    await runContentMixFlow({ page, app, problems });
    await runBulkImportFlow({ page, app, problems });
    await runAnalyticsFlow({ page, app, problems });
    await runFeedPlanFlow({ page, app, problems });
    await runLibraryFlow({ page, app, problems });

    // --- Accounts: platforms, live sessions, BYOK LLM config and local API keys
    await page.click("#tab-accounts");
    await page.waitForSelector("#panel-accounts:not([hidden])", { timeout: 10_000 });
    const expectedPlatforms = await page.evaluate(async () => {
      const result = await window.creatorhub.invoke("platforms:list", undefined);
      return result?.ok && Array.isArray(result.data) ? result.data.length : 0;
    });
    if (expectedPlatforms === 0) problems.push("platforms:list returned no platforms");
    try {
      await page.waitForFunction(
        (expected) =>
          document.querySelectorAll("#platform-grid .platform-card").length === expected &&
          document.querySelectorAll("#session-grid .session-card").length === expected,
        expectedPlatforms,
        { timeout: 15_000 },
      );
    } catch {
      const state = await page.evaluate(() => ({
        platforms: document.querySelectorAll("#platform-grid .platform-card").length,
        sessions: document.querySelectorAll("#session-grid .session-card").length,
        status: document.getElementById("status-line")?.textContent ?? "",
      }));
      throw new Error(`Accounts grid not ready: ${JSON.stringify(state)}`);
    }
    for (const id of [
      "platform-grid",
      "session-grid",
      "session-alert",
      "btn-sync-all",
      "btn-open-mcp-accounts",
      "llm-form",
      "btn-llm-test",
      "api-key-create",
    ]) {
      if ((await page.locator(`#${id}`).count()) === 0) problems.push(`Accounts pane is missing #${id}`);
    }

    await page.locator("summary", { hasText: "BYOK LLM 配置" }).click();
    await page.waitForFunction(() => document.getElementById("llm-form")?.closest("details")?.open === true);
    await page.click("#llm-preset-deepseek");
    await page.waitForFunction(() => document.getElementById("llm-model")?.value === "deepseek-chat");
    await page.fill("#llm-api-key", "sk-e2e-test");
    await page.click("#llm-form button[type=submit]");
    await waitForText(page, "#llm-status", "已配置");

    await page.locator("summary", { hasText: "本地 Open API Key" }).click();
    await page.waitForFunction(() => document.getElementById("api-key-create")?.closest("details")?.open === true);
    await page.click("#api-key-create");
    await page.waitForSelector("#api-key-list .key-item", { timeout: 10_000 });

    // --- Companion: safe bind, one-time QR pairing and immediate device revocation
    const companion = await runCompanionFlow({ page, problems });

    // --- Live LLM dialogue: structured bad-key alert and paragraph-level diff accept/reject
    await runChatFlow({ page, stub, goodKey: GOOD_KEY, badKey: BAD_KEY, problems });

    // --- Live MCP Pull-Only: 4-in-1 paste import, tools/list blocking and draft import
    await runMcpPullOnlyFlow({ page, problems });

    // --- iPhone PWA: 390x844 shell, pairing, live rewrite preview, offline degradation
    await runPwaFlow({ app, page, baseUrl: companion.baseUrl, problems });
    await stopCompanion(page);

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
    "React shell E2E passed: 4 panes, MCP drawer, live pull-only import (stdio FS + HTTP Notion), Studio card export, Phase-2 single + batch draft dispatch (sspai/woshipm/uisdc/wechat-channels), 链接追踪 (per-platform UTM presets with editable campaign/term/content, before/after link preview preserves ref + #top, tagged X copy carries utm_source + percent-encoded campaign while the editor stays unchanged, edit-and-resave keeps term/content, disabling drops the params, no push IPC), local image material library (import dedupe, tag/search filtering, caret insert, in-use delete guard), 本地 导入文章 (paste + .html file → deterministic markdown/counts/warnings with zero http(s) requests, data: image import with content-hash dedupe, 远程图片·不下载, 新建草稿 matches the preview, no push IPC), WeChat cover composer (2.35:1 + 1:1 focal crops, save-only media library), multi-image 图文拼版 (2–9 images, 九宫格 3×2 preview, gutter + PNG export + 拼版 save only), screenshot 截图样机 (browser/iPhone/MacBook/X/WeChat frames on square/XHS/story/link canvases, focal crop, PNG export + 截图样机 dedupe save only, no push IPC), X thread composer (smart split, edit + reorder, copy whole thread, no push IPC), document outline (indented heading tree, click-to-jump exact span, drag reorder, no push IPC), on-device 智能配图 (per-section keyword + aspect ranking, keyword reason chip, 换一张 rotation, section-boundary asset:// insert, no push IPC), local draft version history (newest-first snapshots, paragraph diff preview, reversible restore with 恢复前 checkpoint, no push IPC), schedule wake catch-up + guardrail attention badge, per-platform queue slots (next-slot one-click + queue-full guardrail), local performance log + weekly takeaways (heatmap buckets, 采纳时段 queue merge, no push IPC), home-feed planner (profile 3-column grid, drag plannedAt swap, cover override persistence, no push IPC), WeChat interactive blocks (2-image scroll-snap 滑动图集, click-to-reveal begin=click SVG, per-draft persistence, no push IPC), companion QR pairing + revocation, iPhone PWA (390x844 safe-area, pairing, live rewrite preview, offline degradation), draft template library (save from draft, 从模板新建 with resolved title/date + caret, mid-paragraph insert, unknown-variable warning, no push IPC), CSV 批量卡片 (3-row import + 标题/正文/署名 column map, 3:4 preview grid, deterministic ZIP of 3×1080x1440 PNGs + manifest.json, no push IPC), 数据图表 (CSV parse → 3 bars + month labels → 3 pie slices + legend → 图表卡片 PNG save + dedupe, no push/schedule IPC), 内容配比 (targets 40/30/20/10, tag drafts, over/under share bars, 补充建议 under-represented category, fill open slot creates scheduled item, no push IPC), 批量排期 (Markdown 3-row preview all ok, auto-queue fills 3 weekly slots, 3 scheduled items render under week cells, next-slot preview advances past them, no push IPC), WeChat 链接转脚注 (external links → [n] superscript refs + 引用链接 list, duplicate URL reuses its number, mp.weixin articles stay clickable anchors, per-draft toggle persistence, no push IPC), Pi Agent chat (propose_draft_edit tool-trace chip, review-only paragraph hunks accept/reject, new-session reset, abort in-flight turn), BYOK provider presets (DeepSeek/OpenAI/Anthropic Claude/Google Gemini/Ollama defaults), Muse 3D hero (WebGL figurine non-blank pixels, pointer gaze tracking, 360° drag-orbit with spring return, animated chest core + pedestal ring), Muse workspace bridge (poke/pet, editor typing, Studio ZIP export, alert expiry restores writing, real Pi Agent thinking/abort, 60 s inactivity sleep), Muse cross-pane stage (one persistent figurine spring-morphing hero→dock→corner with mood preserved, radial ring 4 s mood previews/pet/poke/Motion Studio expand/dock-minimize cycle, Craft Floor clean), local idea inbox (capture with tag in Today, 转为草稿 opens the prefilled Workshop editor, 排期 fills the next open queue slot, no push IPC), 自动化流程 (草稿保存 trigger runs 文风检查 + 生成 3:4 金句卡片, run log lists both 完成, PNG lands in 素材库, schedule unchanged, zero push IPC), 品牌资料 (seed a multi-colour logo into 素材库 → extract its dominant palette in the Workshop panel → save + apply a readable kit → the rendered quote PNG's dominant colour is the kit background and the kit accent is present → UI chrome keeps design-tokens → a low-contrast apply warns and leaves storage/active untouched until confirmed, no push/schedule IPC), 话题标签 (save a 小红书 set, insert it twice so each tag lands exactly once after a blank line, audit shows the tag count + a duplicate warning in design-token styling, the local library persists across a draft switch, no push/schedule IPC), 本地校对 (context-guarded 在次→再次 / 登陆公众号→登录 / 帐号→账号 findings with byte-exact spans, clicking a finding selects its source text, 应用 rewrites only that hunk and rescans to 2, 忽略 hides 登陆 for that draft leaving 1, no push/schedule IPC), tokens & Craft Floor clean.",
  );
}

main().catch((error) => {
  console.error(`React shell E2E crashed: ${error instanceof Error ? error.stack : String(error)}`);
  process.exitCode = 1;
});
