// Standalone high-resolution capture for the Muse 3D companion. Launches the
// real Electron app at 2x device scale, opens the Motion Studio, drives every
// mood on the live choreography deck and the three PBR finishes, and writes a
// PNG per live state plus a manifest. Run after `npm run build`:
//
//   node scripts/capture-muse-3d.mjs
//   MEDIADESK_MUSE_CAPTURE_DIR=/tmp/muse-shots node scripts/capture-muse-3d.mjs

import fs from "node:fs/promises";
import fsSync from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { _electron as electron } from "playwright-core";
import { closeElectronApp } from "./smoke-llm-stub.mjs";

const ROOT = path.resolve(fileURLToPath(new URL("..", import.meta.url)));
const MAIN = path.join(ROOT, "dist/electron-vite/main/index.mjs");
const FRAME = "[data-muse-companion]";
const CANVAS = "[data-muse-stage] canvas[data-muse-canvas]";
const MOODS = ["sleeping", "idle", "curious", "listening", "thinking", "writing", "syncing", "celebrating", "alert"];
const FINISHES = ["porcelain", "liquid-glass", "graphite"];
const MIN_WIDTH = 1200;
const MIN_HEIGHT = 800;

function pngSize(buffer) {
  const signature = buffer.subarray(0, 8);
  if (signature.readUInt32BE(0) !== 0x89504e47 || signature.readUInt32BE(4) !== 0x0d0a1a0a) {
    throw new Error("capture is not a PNG file");
  }
  return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
}

async function pixelStats(page) {
  return page.evaluate((selector) => {
    const canvas = document.querySelector(selector);
    if (!(canvas instanceof HTMLCanvasElement) || canvas.width === 0) return { ratio: 0 };
    const off = document.createElement("canvas");
    off.width = canvas.width;
    off.height = canvas.height;
    const ctx = off.getContext("2d");
    if (!ctx) return { ratio: 0 };
    ctx.drawImage(canvas, 0, 0);
    const { data } = ctx.getImageData(0, 0, off.width, off.height);
    let nonBlank = 0;
    for (let index = 0; index < data.length; index += 4) {
      if (data[index + 3] > 16) nonBlank += 1;
    }
    return { ratio: data.length === 0 ? 0 : nonBlank / (data.length / 4) };
  }, CANVAS);
}

async function waitAttribute(page, selector, name, value, timeoutMs = 8_000) {
  await page.waitForFunction(
    ({ selector: sel, name: attr, value: expected }) =>
      document.querySelector(sel)?.getAttribute(attr) === expected,
    { selector, name, value },
    { timeout: timeoutMs },
  );
}

async function capturePng(page, file, manifest, state) {
  await page.screenshot({ path: file, type: "png", scale: "device" });
  const buffer = await fs.readFile(file);
  const { width, height } = pngSize(buffer);
  if (width < MIN_WIDTH || height < MIN_HEIGHT) {
    throw new Error(`${path.basename(file)} is ${width}x${height}, below the high-res floor ${MIN_WIDTH}x${MIN_HEIGHT}`);
  }
  manifest.push({ ...state, file: path.basename(file), width, height, bytes: buffer.length });
  console.log(`  ${path.basename(file)}  ${width}x${height}  ${(buffer.length / 1024).toFixed(0)} KB`);
}

async function main() {
  if (!fsSync.existsSync(MAIN)) {
    throw new Error("dist/electron-vite/main/index.mjs is missing; run `npm run build` first.");
  }
  const require = createRequire(import.meta.url);
  const executablePath = require("electron");
  const outDir = process.env.MEDIADESK_MUSE_CAPTURE_DIR ?? path.join(ROOT, ".ai/runs/muse-3d-capture");
  await fs.mkdir(outDir, { recursive: true });
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), "mediadesk-muse-capture-data-"));
  const workDir = await fs.mkdtemp(path.join(os.tmpdir(), "mediadesk-muse-capture-cwd-"));
  const manifest = [];
  const errors = [];
  let app;

  try {
    const args = ["--force-device-scale-factor=2"];
    if (process.platform === "linux") args.push("--no-sandbox");
    args.push(MAIN);
    app = await electron.launch({
      executablePath,
      args,
      cwd: workDir,
      env: {
        ...process.env,
        MEDIADESK_E2E: "1",
        MEDIADESK_DATA_DIR: dataDir,
        // Keep the figurine awake during the whole capture run.
        MEDIADESK_MUSE_INACTIVITY_MS: "600000",
        MEDIADESK_COMPANION_PORT: "0",
        CREATORHUB_VAULT_PASSPHRASE: "muse-capture-passphrase",
      },
      timeout: 30_000,
    });

    const page = await app.firstWindow();
    page.on("console", (message) => {
      if (message.type() === "error") errors.push(`console error: ${message.text()}`);
    });
    page.on("pageerror", (error) => errors.push(`page error: ${error.message}`));

    await page.reload({ waitUntil: "domcontentloaded" });
    await page.waitForSelector("#workspace-tabs .liquid-glass-tab", { timeout: 20_000 });

    // High-res window: 2x device scale plus a wide working canvas.
    await app.evaluate(({ BrowserWindow }) => {
      const win = BrowserWindow.getAllWindows()[0];
      if (win) win.setContentSize(1440, 960);
    });
    await page.waitForTimeout(500);

    await page.click("#tab-today");
    await page.waitForSelector("#panel-today:not([hidden])", { timeout: 10_000 });
    await page.waitForSelector(`${CANVAS}[data-muse-backend]`, { timeout: 10_000 });
    await page.waitForTimeout(600);

    const backend = await page.getAttribute(CANVAS, "data-muse-backend");
    if (backend !== "webgl" && backend !== "canvas2d") {
      throw new Error(`Muse scene rendered no backend (data-muse-backend=${backend})`);
    }
    const deviceScaleFactor = await page.evaluate(() => window.devicePixelRatio);

    // 0. The Today Hero Atelier and Workshop Docked Co-Pilot stages first.
    await waitAttribute(page, FRAME, "data-muse-stage-mode", "hero");
    await page.waitForTimeout(650);
    await capturePng(page, path.join(outDir, "muse-today-hero.png"), manifest, {
      kind: "hero",
      backend,
    });

    await page.click("#tab-workshop");
    await page.waitForSelector("#panel-workshop:not([hidden])", { timeout: 10_000 });
    await waitAttribute(page, FRAME, "data-muse-stage-mode", "dock");
    await page.waitForTimeout(650);
    await capturePng(page, path.join(outDir, "muse-workshop-dock.png"), manifest, {
      kind: "dock",
      backend,
    });

    await page.click("#tab-today");
    await page.waitForSelector("#panel-today:not([hidden])", { timeout: 10_000 });
    await waitAttribute(page, FRAME, "data-muse-stage-mode", "hero");
    await page.waitForTimeout(500);

    await page.click("[data-muse-ring-toggle]");
    await page.click('[data-muse-action="studio"]');
    await page.waitForSelector("[data-muse-studio]", { timeout: 10_000 });
    await page.waitForFunction(
      () => document.querySelector("[data-muse-companion]")?.getAttribute("data-muse-stage-mode") === "studio",
      undefined,
      { timeout: 10_000 },
    );
    await page.waitForTimeout(700);

    console.log(`Muse 3D capture → ${outDir} (${backend}, devicePixelRatio ${deviceScaleFactor})`);

    // 1. Every live mood on the choreography deck.
    for (const mood of MOODS) {
      await page.click(`[data-muse-trigger="${mood}"]`);
      await waitAttribute(page, FRAME, "data-muse-live-mood", mood);
      await page.waitForTimeout(360);
      await capturePng(page, path.join(outDir, `muse-state-${mood}.png`), manifest, {
        kind: "mood",
        mood,
        backend,
      });
    }

    const stats = await pixelStats(page);
    if (stats.ratio < 0.04) {
      throw new Error(`Muse figurine canvas looks blank during capture (non-blank ratio ${stats.ratio.toFixed(3)})`);
    }

    // 2. The three finishes under a frozen reduced-motion frame.
    await page.click('[data-muse-trigger="idle"]');
    await waitAttribute(page, FRAME, "data-muse-live-mood", "idle", 9_000);
    await page.click('[data-muse-toggle="reduced-motion"]');
    await waitAttribute(page, FRAME, "data-muse-reduced-motion", "true");
    for (const finish of FINISHES) {
      await page.click(`[data-muse-finish-option="${finish}"]`);
      await waitAttribute(page, FRAME, "data-muse-finish", finish);
      await page.waitForTimeout(420);
      await capturePng(page, path.join(outDir, `muse-finish-${finish}.png`), manifest, {
        kind: "finish",
        finish,
        backend,
      });
    }

    const report = {
      generatedBy: "scripts/capture-muse-3d.mjs",
      backend,
      deviceScaleFactor,
      window: await page.evaluate(() => ({ width: window.innerWidth, height: window.innerHeight })),
      canvasNonBlankRatio: Number(stats.ratio.toFixed(3)),
      states: manifest,
    };
    await fs.writeFile(path.join(outDir, "manifest.json"), `${JSON.stringify(report, null, 2)}\n`, "utf8");
    if (errors.length > 0) {
      throw new Error(`Muse capture saw runtime errors:\n  - ${errors.join("\n  - ")}`);
    }
    console.log(`Captured ${manifest.length} high-res Muse states + manifest.json`);
    return outDir;
  } finally {
    if (app) await closeElectronApp(app);
    await fs.rm(dataDir, { recursive: true, force: true });
    await fs.rm(workDir, { recursive: true, force: true });
  }
}

const invokedPath = process.argv[1] ? path.resolve(process.argv[1]) : "";
if (invokedPath === path.resolve(fileURLToPath(import.meta.url))) {
  main().catch((error) => {
    console.error(`Muse 3D capture failed: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  });
}
