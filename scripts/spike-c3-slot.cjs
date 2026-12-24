const { app, BrowserWindow, WebContentsView, session: electronSession } = require("electron");
const { execFileSync, spawn, spawnSync } = require("node:child_process");
const { createHash, randomUUID } = require("node:crypto");
const { cpSync, existsSync, readFileSync } = require("node:fs");
const { rm, writeFile } = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");

const repo = path.resolve(__dirname, "..");
const dshRoot = path.join(repo, "apps/desktop/resources/dsh");
const runtime = path.join(dshRoot, "runtime");
const node = path.join(runtime, "node/node_modules/node/bin/node");
const entry = path.join(runtime, "dsh/node_modules/@deepseek-ai/dsh/lib/bin.js");
const extension = path.join(dshRoot, "web-extension");
const officialFrontend = path.join(runtime, "dsh/node_modules/@deepseek-ai/dsh-web-frontend/dist/index.html");
const officialCards = path.join(runtime, "dsh/node_modules/@deepseek-ai/dsh-client-ui-action-cards/lib/client.js");
const outputIndex = process.argv.indexOf("--output");
const output = outputIndex >= 0 ? process.argv[outputIndex + 1] : "";
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const digest = file => createHash("sha256").update(readFileSync(file)).digest("hex");
app.disableHardwareAcceleration();

let temp = "";
let child;
let closed = false;
let win;
let tokenValues = [];

function killGroup(signal) {
  if (!child?.pid) return;
  try { process.kill(-child.pid, signal); } catch (error) { if (error?.code !== "ESRCH") throw error; }
}

async function stop() {
  if (!child) return { exited: true };
  const alive = () => {
    try {
      const table = execFileSync("ps", ["-axo", "pid=,pgid=,stat="], { encoding: "utf8", timeout: 2_000 });
      return table.split("\n").some(line => {
        const row = /^\s*(\d+)\s+(\d+)\s+(\S+)/.exec(line);
        return row && Number(row[2]) === child.pid && !row[3].startsWith("Z");
      });
    } catch { return true; }
  };
  if (alive()) killGroup("SIGTERM");
  for (let i = 0; i < 100 && alive(); i += 1) await delay(50);
  let forced = false;
  if (alive()) { killGroup("SIGKILL"); forced = true; for (let i = 0; i < 100 && alive(); i += 1) await delay(50); }
  return { exited: closed, code: child.exitCode, forced, groupGone: !alive() };
}

function prepare() {
  temp = require("node:fs").mkdtempSync(path.join(os.tmpdir(), "md-c3-slot-"));
  const env = { ...process.env };
  for (const key of Object.keys(env)) {
    if (/^(DSH_|MEDIADESK_|DEEPSEEK_|OPENAI_|ANTHROPIC_|GOOGLE_|GEMINI_)/.test(key)) delete env[key];
  }
  Object.assign(env, {
    HOME: path.join(temp, "home"), XDG_CONFIG_HOME: path.join(temp, "home/.config"),
    XDG_DATA_HOME: path.join(temp, "home/.local/share"), DSH_HOME: path.join(temp, "dsh-home"),
    DO_NOT_TRACK: "1", OPENSPEC_TELEMETRY: "0",
  });
  const init = spawnSync(node, [entry, "--profile", "web", "--help"], { cwd: temp, env, encoding: "utf8", timeout: 15_000 });
  if (init.status !== 0) throw Object.assign(new Error(), { code: "PROFILE_INIT_FAILED" });
  const profile = path.join(env.DSH_HOME, "profiles/web");
  const installed = path.join(profile, "node_modules/@mediadesk/dsh-web-extension");
  cpSync(extension, installed, { recursive: true });
  const patch = path.join(temp, "overlay.patch.yml");
  require("node:fs").writeFileSync(patch, [
    "- insert:",
    "    - id: mediadesk-web-extension",
    "      name: '@mediadesk/dsh-web-extension'",
    "      config: {}",
    "",
  ].join("\n"), { mode: 0o600 });
  if (!existsSync(path.join(installed, "lib/client.js"))) throw Object.assign(new Error(), { code: "EXTENSION_COPY_FAILED" });
  return { env, patch };
}

async function run() {
  const before = { frontend: digest(officialFrontend), cards: digest(officialCards) };
  const { env, patch } = prepare();
  child = spawn(node, [entry, "--profile", "web", "--patch", patch, "--no-open", "--host", "127.0.0.1", "--port", "0"], {
    cwd: temp, env, detached: true, stdio: ["ignore", "pipe", "pipe"],
  });
  child.once("exit", () => { closed = true; });
  let authUrl = "";
  for (let i = 0; i < 100 && !closed && !authUrl; i += 1) {
    const text = child.stdout.read()?.toString("utf8") ?? "";
    const match = /(http:\/\/127\.0\.0\.1:\d+[^\s]*)/.exec(text);
    if (match) authUrl = match[1]; else await delay(150);
  }
  if (!authUrl) throw Object.assign(new Error(), { code: "WEB_START_FAILED" });
  const parsedAuth = new URL(authUrl);
  tokenValues = [...parsedAuth.searchParams.values(), ...parsedAuth.pathname.split("/")].filter(value => value.length >= 16);
  const sess = electronSession.fromPartition(`c3-${randomUUID()}`, { cache: false });
  sess.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
  win = new BrowserWindow({ show: false, width: 1280, height: 820 });
  const view = new WebContentsView({ webPreferences: { session: sess, sandbox: true, contextIsolation: true, nodeIntegration: false } });
  win.contentView.addChildView(view);
  view.setBounds({ x: 0, y: 0, width: 1280, height: 820 });
  let consoleErrors = 0;
  view.webContents.on("console-message", (_event, level) => { if (level >= 3) consoleErrors += 1; });
  await Promise.race([view.webContents.loadURL(authUrl), delay(20_000).then(() => { throw Object.assign(new Error(), { code: "LOAD_TIMEOUT" }); })]);
  let marker = "";
  for (let i = 0; i < 100 && !marker; i += 1) {
    marker = await view.webContents.executeJavaScript("document.documentElement.dataset.mediadeskExtension || ''");
    if (!marker) await delay(100);
  }
  const finalUrl = view.webContents.getURL();
  const parsedFinal = new URL(finalUrl);
  const shutdown = await stop();
  const after = { frontend: digest(officialFrontend), cards: digest(officialCards) };
  const serializedReport = {
    schema: "mediadesk-c3-slot-spike/v1", officialWebStarted: true, viewLoaded: true,
    finalOrigin: parsedFinal.origin, queryCleared: parsedFinal.search === "" && parsedFinal.hash === "",
    tokenStillInUrl: tokenValues.some(value => finalUrl.includes(value)),
    extensionMarker: marker, slotRegistrations: { toolCallToolview: marker.includes("illustration_render:read-only"), actionCardBody: marker.includes("candidate:read-only") },
    officialBundle: { frontendSha256: after.frontend, actionCardsClientSha256: after.cards, unchanged: before.frontend === after.frontend && before.cards === after.cards },
    consoleErrorCount: consoleErrors, shutdown,
  };
  serializedReport.ok = serializedReport.queryCleared && !serializedReport.tokenStillInUrl
    && serializedReport.slotRegistrations.toolCallToolview && serializedReport.slotRegistrations.actionCardBody
    && serializedReport.officialBundle.unchanged && shutdown.exited && shutdown.groupGone && !shutdown.forced;
  return serializedReport;
}

app.whenReady().then(async () => {
  let report;
  try { report = await run(); }
  catch (error) { report = { schema: "mediadesk-c3-slot-spike/v1", ok: false, code: typeof error?.code === "string" ? error.code : "PROBE_FAILED" }; }
  finally {
    if (child && !closed) { try { await stop(); } catch { /* explicit shutdown below stays false */ } }
    if (temp) await rm(temp, { recursive: true, force: true }).catch(() => undefined);
  }
  const text = `${JSON.stringify(report, null, 2)}\n`;
  if (tokenValues.some(value => text.includes(value))) {
    const failed = '{"schema":"mediadesk-c3-slot-spike/v1","ok":false,"code":"REDACTION_FAILED"}\n';
    if (output) await writeFile(output, failed, { mode: 0o600 }).catch(() => undefined);
    process.stdout.write(failed); app.exit(1); return;
  }
  if (output) await writeFile(output, text, { mode: 0o600 });
  else process.stdout.write(text);
  app.exit(report.ok ? 0 : 1);
}).catch(() => { process.stdout.write('{"ok":false,"code":"PROBE_FAILED"}\n'); app.exit(1); });
