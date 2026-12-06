import fs from "node:fs/promises";
import fsSync from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { _electron as electron } from "playwright-core";

const ROOT = path.resolve(fileURLToPath(new URL("..", import.meta.url)));
const MAIN = path.join(ROOT, "dist/electron-vite/main/index.mjs");
const TABS = ["today", "workshop", "schedule", "accounts"];
const SHORTCUTS = ["1", "2", "3", "4"];
const MODIFIER = process.platform === "darwin" ? "Meta" : "Control";
const BANNED_ORANGE = /#(?:ff9500|ff9f0a|ff8c00|f97316|ea580c|d94e28)\b|rgba?\(\s*255\s*,\s*(?:149|159|140|115)\s*,/i;

async function main() {
  if (!fsSync.existsSync(MAIN)) {
    throw new Error("dist/electron-vite/main/index.mjs is missing; run `npm run build` first.");
  }
  const require = createRequire(import.meta.url);
  const executablePath = require("electron");
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), "mediadesk-react-e2e-data-"));
  const workDir = await fs.mkdtemp(path.join(os.tmpdir(), "mediadesk-react-e2e-cwd-"));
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
    page.on("pageerror", (error) => problems.push(`page error: ${error.message}`));

    await page.reload({ waitUntil: "domcontentloaded" });
    await page.waitForSelector("#workspace-tabs .liquid-glass-tab", { timeout: 20_000 });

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

    const ipcFailures = await app.evaluate(() => globalThis.__mediadeskIpcAudit ?? []);
    for (const failure of ipcFailures) {
      problems.push(`ipc failure: ${failure.channel} -> ${failure.code}`);
    }
  } finally {
    if (app) await app.close().catch(() => undefined);
    await fs.rm(dataDir, { recursive: true, force: true });
    await fs.rm(workDir, { recursive: true, force: true });
  }

  if (problems.length > 0) {
    console.error("React shell E2E failed:");
    for (const problem of problems) console.error(`  - ${problem}`);
    process.exitCode = 1;
    return;
  }
  console.log("React shell E2E passed: Liquid Glass tabs, Cmd+1..4, tokens & Craft Floor clean.");
}

main().catch((error) => {
  console.error(`React shell E2E crashed: ${error instanceof Error ? error.stack : String(error)}`);
  process.exitCode = 1;
});
