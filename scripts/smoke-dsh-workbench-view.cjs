/** Real-Electron smoke for the guarded controller -> native host -> assembly path. */
const { app, BrowserWindow } = require("electron");
const { createHash } = require("node:crypto");
const { mkdtempSync, readdirSync, rmSync, writeFileSync } = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const compiled = process.env.MEDIADESK_WORKBENCH_COMPILED;
const resourcesRoot = process.env.MEDIADESK_WORKBENCH_RESOURCES;
const outputIndex = process.argv.indexOf("--output");
const output = outputIndex >= 0 ? process.argv[outputIndex + 1] : "";
app.disableHardwareAcceleration();
app.on("window-all-closed", () => undefined);

async function run() {
  if (!compiled || !resourcesRoot || !output) throw Object.assign(Error("args"), { code: "SMOKE_ARGS" });
  const { DshWorkbenchController } = require(path.join(compiled, "dsh-workbench-controller.cjs"));
  const { DshWorkbenchViewAssembly } = require(path.join(compiled, "dsh-workbench-view.cjs"));
  const { createElectronWorkbenchNativeHost } = require(path.join(compiled, "dsh-workbench-electron-host.cjs"));
  const dataParent = mkdtempSync(path.join(os.tmpdir(), "md-workbench-electron-smoke-"));
  const runtime = path.join(resourcesRoot, "runtime");
  const window = new BrowserWindow({ show: false, width: 1000, height: 650, webPreferences: { sandbox: true } });
  let assembly;
  let stage = "setup";
  let report;
  try {
    const paths = {
      nodePath: path.join(runtime, "node/node_modules/node/bin/node"),
      entryPath: path.join(runtime, "dsh/node_modules/@deepseek-ai/dsh/lib/bin.js"),
      policyPath: path.join(resourcesRoot, "mediadesk-policy.patch.yml"),
      pluginPath: path.join(resourcesRoot, "plugins/mediadesk-business.mjs"),
    };
    const controller = new DshWorkbenchController({ resourcesRoot, extensionSource: path.join(resourcesRoot, "web-extension"), paths, dataParent, startupTimeoutMs: 20_000, stopTimeoutMs: 5_000 });
    const host = createElectronWorkbenchNativeHost(window, require("electron"));
    const phases = [];
    stage = "start";
    assembly = new DshWorkbenchViewAssembly({ controller, host, loadTimeoutMs: 20_000, onPresentation: value => phases.push(value.phase) });
    assembly.setBounds({ x: 0, y: 0, width: 1000, height: 650 }, { width: 1000, height: 650 });
    const started = await assembly.start();
    if (started.phase !== "ready") throw Object.assign(Error("start"), { code: `START_${started.phase}_${phases.at(-1)}` });
    stage = "mounted";
    const mounted = window.contentView.children;
    const native = mounted[0];
    if (mounted.length !== 1 || !native) throw Object.assign(Error("mount"), { code: "VIEW_NOT_MOUNTED" });
    const initialVisible = native.getVisible();
    stage = "dom";
    await new Promise(resolve => setTimeout(resolve, 750));
    const dom = await native.webContents.executeJavaScript(
      "({ ready: document.readyState, textLength: document.body?.innerText?.length ?? 0, controls: document.querySelectorAll('button,input,textarea,a').length })",
    );
    const extensionMarker = await native.webContents.executeJavaScript("document.documentElement.dataset.mediadeskExtension || ''");
    const png = (await native.webContents.capturePage()).toPNG();
    stage = "visibility";
    assembly.setVisible(false);
    const hidden = native.getVisible() === false && assembly.presentation().visible === false;
    assembly.setVisible(true);
    const restored = native.getVisible() === true && assembly.presentation().visible === true;
    stage = "health";
    const health = await controller.checkHealth();
    const entryConsumed = controller.takeEntryUrl() === null;
    stage = "dispose";
    const closed = await assembly.dispose();
    const childrenAfterDispose = window.contentView.children.length;
    const stopped = controller.view().state === "stopped";
    const dataFiles = readdirSync(dataParent).length;
    report = {
      schema: "mediadesk-dsh-workbench-view-smoke/v1", ok: started.phase === "ready" && initialVisible && hidden && restored && health.ok
        && entryConsumed && closed.phase === "idle" && childrenAfterDispose === 0 && stopped && dataFiles === 0
        && dom.ready === "complete" && dom.textLength > 0 && dom.controls > 0 && png.byteLength > 0
        && extensionMarker === "illustration_render:read-only;candidate:read-only",
      phases, mountedChildren: mounted.length, initialVisible, hidden, restored, healthOk: health.ok,
      entryConsumed, dom, extensionMarker,
      slotRegistrations: { toolCallToolview: extensionMarker.includes("illustration_render:read-only"), actionCardBody: extensionMarker.includes("candidate:read-only") },
      screenshotBytes: png.byteLength, screenshotSha256: createHash("sha256").update(png).digest("hex"),
      finalPhase: closed.phase, childrenAfterDispose, controllerState: stopped ? "stopped" : "not-stopped", dataFiles,
    };
  } catch (error) {
    report = { schema: "mediadesk-dsh-workbench-view-smoke/v1", ok: false, stage, code: typeof error?.code === "string" ? error.code : "SMOKE_FAILED" };
  } finally {
    if (assembly) await assembly.dispose().catch(() => undefined);
    if (!window.isDestroyed()) window.destroy();
    rmSync(dataParent, { recursive: true, force: true });
  }
  writeFileSync(output, `${JSON.stringify(report, null, 2)}\n`, { encoding: "utf8", mode: 0o600 });
  process.stdout.write(`${report.ok === true ? "PASS" : "FAIL"}\n`);
  app.exit(report.ok === true ? 0 : 1);
}

app.whenReady().then(run).catch(error => {
  if (output) writeFileSync(output, `${JSON.stringify({ schema: "mediadesk-dsh-workbench-view-smoke/v1", ok: false, code: typeof error?.code === "string" ? error.code : "SMOKE_FAILED" })}\n`, { encoding: "utf8", mode: 0o600 });
  app.exit(1);
});
