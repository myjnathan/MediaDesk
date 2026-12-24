const { app, BrowserWindow, WebContentsView, session: electronSession } = require("electron");
const { execFileSync, spawn } = require("node:child_process");
const { randomUUID } = require("node:crypto");
const { mkdtempSync } = require("node:fs");
const { rm, writeFile } = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");

const repo = path.resolve(__dirname, "..");
const runtime = path.join(repo, "apps/desktop/resources/dsh/runtime");
const node = path.join(runtime, "node/node_modules/node/bin/node");
const entry = path.join(runtime, "dsh/node_modules/@deepseek-ai/dsh/lib/bin.js");
const outputIndex = process.argv.indexOf("--output");
const output = outputIndex >= 0 ? process.argv[outputIndex + 1] : "";
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
app.disableHardwareAcceleration();
// The parent BrowserWindow is deliberately hidden in this probe; closing a
// transient modal child must not terminate Electron before reopen is tested.
app.on("window-all-closed", () => undefined);
let temp = "";
let childProcess;
let childClosed = false;
let parentWindow;
let authTokens = [];

function killGroup(signal) {
  if (!childProcess?.pid) return;
  try { process.kill(-childProcess.pid, signal); } catch (error) { if (error?.code !== "ESRCH") throw error; }
}
async function stopOfficial() {
  if (!childProcess) return { exited: true };
  const alive = () => {
    try {
      const rows = execFileSync("ps", ["-axo", "pid=,pgid=,stat="], { encoding: "utf8", timeout: 2_000 });
      return rows.split("\n").some(line => {
        const m = /^\s*(\d+)\s+(\d+)\s+(\S+)/.exec(line);
        return m && Number(m[2]) === childProcess.pid && !m[3].startsWith("Z");
      });
    } catch { return true; }
  };
  if (alive()) killGroup("SIGTERM");
  for (let i = 0; i < 100 && alive(); i += 1) await delay(50);
  let forced = false;
  if (alive()) { killGroup("SIGKILL"); forced = true; for (let i = 0; i < 100 && alive(); i += 1) await delay(50); }
  return { exited: childClosed, code: childProcess.exitCode, forced, groupGone: !alive() };
}

function prepare() {
  temp = mkdtempSync(path.join(os.tmpdir(), "md-c4-modal-"));
  const env = { ...process.env };
  for (const key of Object.keys(env)) if (/^(DSH_|MEDIADESK_|DEEPSEEK_|OPENAI_|ANTHROPIC_|GOOGLE_|GEMINI_)/.test(key)) delete env[key];
  Object.assign(env, {
    HOME: path.join(temp, "home"), XDG_CONFIG_HOME: path.join(temp, "home/.config"),
    XDG_DATA_HOME: path.join(temp, "home/.local/share"), DSH_HOME: path.join(temp, "dsh-home"),
    DO_NOT_TRACK: "1", OPENSPEC_TELEMETRY: "0",
  });
  return env;
}

async function boot(env) {
  childProcess = spawn(node, [entry, "--profile", "web", "--no-open", "--host", "127.0.0.1", "--port", "0"], {
    cwd: temp, env, detached: true, stdio: ["ignore", "pipe", "pipe"],
  });
  childProcess.once("exit", () => { childClosed = true; });
  for (let i = 0; i < 120 && !childClosed; i += 1) {
    const text = childProcess.stdout.read()?.toString("utf8") ?? "";
    const match = /(http:\/\/127\.0\.0\.1:\d+[^\s]*)/.exec(text);
    if (match) return match[1];
    await delay(150);
  }
  throw Object.assign(new Error(), { code: "WEB_START_FAILED" });
}

async function modalChild(parent, sess, origin, targetUrl) {
  const child = new BrowserWindow({
    parent, modal: true, show: false, width: 640, height: 560,
    webPreferences: { session: sess, sandbox: true, contextIsolation: true, nodeIntegration: false },
  });
  let blockedExternal = 0;
  child.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  child.webContents.on("will-navigate", (event, url) => {
    try {
      if (new URL(url).origin !== origin) { event.preventDefault(); blockedExternal += 1; }
    } catch { event.preventDefault(); blockedExternal += 1; }
  });
  await Promise.race([child.loadURL(targetUrl), delay(15_000).then(() => { throw Object.assign(new Error(), { code: "CHILD_LOAD_TIMEOUT" }); })]);
  const finalUrl = child.webContents.getURL();
  const parsed = new URL(finalUrl);
  const dom = await child.webContents.executeJavaScript("({ ready: document.readyState, controls: document.querySelectorAll('button,input,a').length })");
  // Exercise a page-initiated navigation, not Electron's privileged loadURL API.
  await child.webContents.executeJavaScript("location.href = 'https://example.invalid/'").catch(() => undefined);
  await delay(250);
  const stillOrigin = new URL(child.webContents.getURL()).origin === origin;
  const closed = new Promise(resolve => child.once("closed", resolve));
  const modal = child.isModal();
  const linkedParent = child.getParentWindow() === parent;
  child.close();
  await closed;
  return {
    initialOrigin: parsed.origin, initialPath: parsed.pathname.slice(0, 60), queryCleared: parsed.search === "" && parsed.hash === "",
    dom, modal, linkedParent, externalNavigationBlocked: blockedExternal >= 1 && stillOrigin,
    closed: child.isDestroyed(),
  };
}

async function run() {
  const env = prepare();
  const authUrl = await boot(env);
  const parsedAuth = new URL(authUrl);
  authTokens = [...parsedAuth.searchParams.values(), ...parsedAuth.pathname.split("/")].filter(value => value.length >= 16);
  const origin = parsedAuth.origin;
  const sess = electronSession.fromPartition(`c4-${randomUUID()}`, { cache: false });
  sess.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
  parentWindow = new BrowserWindow({ show: false, width: 1280, height: 820, webPreferences: { session: sess, sandbox: true, contextIsolation: true, nodeIntegration: false } });
  const view = new WebContentsView({ webPreferences: { session: sess, sandbox: true, contextIsolation: true, nodeIntegration: false } });
  parentWindow.contentView.addChildView(view);
  view.setBounds({ x: 0, y: 0, width: 1280, height: 820 });
  await view.webContents.loadURL(authUrl);
  await delay(500);
  const parentUrl = view.webContents.getURL();
  const parentCookies = (await sess.cookies.get({ url: origin })).map(cookie => cookie.name).sort();
  const first = await modalChild(parentWindow, sess, origin, parentUrl);
  const second = await modalChild(parentWindow, sess, origin, parentUrl);
  const finalCookies = (await sess.cookies.get({ url: origin })).map(cookie => cookie.name).sort();
  const sameCookies = JSON.stringify(parentCookies) === JSON.stringify(finalCookies);
  const parentReady = !parentWindow.isDestroyed() && new URL(parentUrl).origin === origin && view.webContents.getURL() === parentUrl;
  const shutdown = await stopOfficial();
  const report = {
    schema: "mediadesk-c4-modal-spike/v1", officialWebStarted: true, origin,
    parent: { loaded: parentReady, cookieCount: parentCookies.length },
    childPageScope: "authenticated-official-app-shell-for-modal-host", settingsConnectorPluginRoutesExercised: false,
    first, twiceReusedSameSessionCookie: sameCookies && parentCookies.length > 0,
    reopened: second.initialOrigin === origin && second.queryCleared && second.closed,
    childAddressCarriesAuthQuery: false, shutdown,
  };
  report.childAddressCarriesAuthQuery = first.queryCleared === false || second.queryCleared === false;
  report.ok = report.parent.loaded && report.twiceReusedSameSessionCookie && report.reopened
    && first.modal && second.modal && first.linkedParent && second.linkedParent
    && first.externalNavigationBlocked && second.externalNavigationBlocked
    && !report.childAddressCarriesAuthQuery && shutdown.exited && shutdown.groupGone && !shutdown.forced;
  return report;
}

app.whenReady().then(async () => {
  let report;
  try { report = await run(); }
  catch (error) { report = { schema: "mediadesk-c4-modal-spike/v1", ok: false, code: typeof error?.code === "string" ? error.code : "PROBE_FAILED" }; }
  finally {
    try { parentWindow?.destroy(); } catch { /* already destroyed */ }
    if (childProcess && !childClosed) try { await stopOfficial(); } catch { /* report already records failure */ }
    if (temp) await rm(temp, { recursive: true, force: true }).catch(() => undefined);
  }
  const text = `${JSON.stringify(report, null, 2)}\n`;
  if (authTokens.some(value => text.includes(value))) {
    const failed = '{"schema":"mediadesk-c4-modal-spike/v1","ok":false,"code":"REDACTION_FAILED"}\n';
    if (output) await writeFile(output, failed, { mode: 0o600 }).catch(() => undefined);
    process.stdout.write(failed); app.exit(1); return;
  }
  if (output) await writeFile(output, text, { mode: 0o600 }); else process.stdout.write(text);
  app.exit(report.ok ? 0 : 1);
}).catch(() => { process.stdout.write('{"ok":false,"code":"PROBE_FAILED"}\n'); app.exit(1); });
