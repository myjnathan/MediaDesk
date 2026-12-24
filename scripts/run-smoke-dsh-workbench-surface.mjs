import { _electron as electron } from "playwright-core";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const output = process.argv[2];
if (!output) {
  process.stderr.write("用法：node scripts/run-smoke-dsh-workbench-surface.mjs <脱敏报告输出路径>\n");
  process.exitCode = 2;
} else {
  const temp = await mkdtemp(path.join(os.tmpdir(), "md-workbench-surface-smoke-"));
  let application;
  try {
    const page = path.join(root, "dist/electron-vite/renderer/workbench-status-preview.html");
    const driver = [
      'const { app, BrowserWindow } = require("electron");',
      'const { writeFileSync } = require("node:fs");',
      'app.disableHardwareAcceleration();',
      'app.whenReady().then(async () => {',
      '  const win = new BrowserWindow({ show: false, width: 1000, height: 680 });',
      '  await win.loadFile(process.env.MEDIADESK_PREVIEW_HTML);',
      '  const wc = win.webContents;',
      '  const wait = ms => new Promise(r => setTimeout(r, ms));',
      '  const snap = () => wc.executeJavaScript(`({ phase: document.querySelector(".md-workbench-surface")?.getAttribute("data-phase"), statusBusy: document.querySelector("[role=status]")?.getAttribute("aria-busy"), alert: document.querySelector("[role=alert]")?.innerText ?? null, title: document.querySelector(".md-workbench-status h2")?.innerText ?? null, retryCount: document.querySelector("[data-retry-count]")?.getAttribute("data-retry-count"), readyLabel: document.querySelector(".md-workbench-surface[data-phase=ready]")?.getAttribute("aria-label") ?? null })`);',
      '  const click = label => wc.executeJavaScript(`Array.from(document.querySelectorAll("button")).find(b => b.innerText.trim() === ${JSON.stringify(label)})?.click()`);',
      '  await wait(250); const loading = await snap();',
      '  await click("错误"); await wait(60); const error = await snap();',
      '  const png = (await wc.capturePage()).toPNG();',
      '  await click("重试官方工作台"); await wait(30); const retrying = await snap();',
      '  await wait(160); const failedAgain = await snap();',
      '  await click("就绪占位"); await wait(60); const ready = await snap();',
      '  const report = { schema: "mediadesk-dsh-workbench-surface-smoke/v1", ok: loading.phase === "loading" && loading.statusBusy === "true"',
      '    && error.phase === "error" && error.alert.includes("重试官方工作台") && error.retryCount === "0"',
      '    && retrying.phase === "loading" && retrying.retryCount === "1" && failedAgain.phase === "error" && failedAgain.alert.includes("重试官方工作台")',
      '    && ready.phase === "ready" && ready.readyLabel === "官方工作台内容区域" && ready.alert === null,',
      '    loading: { phase: loading.phase, busy: loading.statusBusy }, error: { phase: error.phase, hasRetry: error.alert.includes("重试官方工作台") },',
      '    retrying: { phase: retrying.phase, retryCount: retrying.retryCount }, failedAgain: { phase: failedAgain.phase },',
      '    ready: { phase: ready.phase, label: ready.readyLabel }, screenshotBytes: png.byteLength, screenshotSha256: require("node:crypto").createHash("sha256").update(png).digest("hex") };',
      '  writeFileSync(process.env.MEDIADESK_PREVIEW_OUTPUT, JSON.stringify(report, null, 2) + "\\n", { mode: 0o600 });',
      '  win.destroy(); app.exit(report.ok ? 0 : 1);',
      '}).catch(error => { require("node:fs").writeFileSync(process.env.MEDIADESK_PREVIEW_OUTPUT, JSON.stringify({ schema: "mediadesk-dsh-workbench-surface-smoke/v1", ok: false, code: error?.code ?? "SMOKE_FAILED" }) + "\\n"); app.exit(1); });',
    ].join("\n");
    const driverPath = path.join(temp, "driver.cjs");
    await writeFile(driverPath, driver);
    const env = { ...process.env, MEDIADESK_PREVIEW_HTML: page, MEDIADESK_PREVIEW_OUTPUT: path.resolve(output) };
    delete env.ELECTRON_RUN_AS_NODE;
    const started = Date.now();
    application = await electron.launch({ args: [driverPath], env, timeout: 15_000 });
    const child = application.process();
    const code = await new Promise(resolve => child.once("exit", resolve));
    if (Date.now() - started > 30_000 || code !== 0) throw Error("preview failed");
    const report = JSON.parse(await readFile(output, "utf8"));
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
    process.exitCode = report.ok === true ? 0 : 1;
  } catch {
    if (application) await application.close().catch(() => undefined);
    process.stderr.write("工作台状态表面 Electron 冒烟失败：REPORT_UNAVAILABLE\n");
    process.exitCode = 1;
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
}
