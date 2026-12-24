/**
 * C1 isolated probe: official shipped DSH Web profile in a temporary HOME and
 * an Electron WebContentsView in a throwaway session. Never prints auth URLs,
 * cookies, provider keys or child logs. No application wiring is changed.
 */
const { app, BrowserWindow, WebContentsView, session: electronSession } = require("electron");
const { execFileSync, spawn } = require("node:child_process");
const { createHash, randomUUID } = require("node:crypto");
const { mkdtemp, rm, writeFile } = require("node:fs/promises");
const { appendFileSync } = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const node = path.join(root, "apps/desktop/resources/dsh/runtime/node/node_modules/node/bin/node");
const entry = path.join(root, "apps/desktop/resources/dsh/runtime/dsh/node_modules/@deepseek-ai/dsh/lib/bin.js");
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const outputIndex = process.argv.indexOf("--output");
const outputPath = outputIndex >= 0 ? process.argv[outputIndex + 1] : "";
function progress(stage) {
  if (outputPath) try { appendFileSync(`${outputPath}.progress`, `${stage}\n`, { encoding: "utf8", mode: 0o600 }); } catch { /* probe must continue without progress file */ }
}
progress("module-loaded");
app.disableHardwareAcceleration();

let temp = "";
let child;
let childClosed = false;
let win;
let view;
let authUrl = "";
let tokenValues = [];
let origin = "";
let blocked = 0;
let allowed = 0;

function killGroup(signal) {
  if (!child?.pid) return;
  try { process.kill(-child.pid, signal); } catch (error) { if (error?.code !== "ESRCH") throw error; }
}

function visibleOutput(value) {
  let output = "";
  for (let index = 0; index < value.length; index += 1) {
    if (value.charCodeAt(index) === 27 && value[index + 1] === "[") {
      index += 2;
      while (index < value.length && (value.charCodeAt(index) < 64 || value.charCodeAt(index) > 126)) index += 1;
    } else if (value.charCodeAt(index) >= 32 && value.charCodeAt(index) !== 127) output += value[index];
  }
  return output;
}

async function startOfficial() {
  temp = await mkdtemp(path.join(os.tmpdir(), "md-c1-web-"));
  const env = { ...process.env };
  for (const key of Object.keys(env)) {
    if (key.startsWith("DSH_") || key.startsWith("MEDIADESK_") || key.startsWith("DEEPSEEK_") || key.startsWith("OPENAI_")
      || key.startsWith("ANTHROPIC_") || key.startsWith("GEMINI_") || key.startsWith("GOOGLE_")) delete env[key];
  }
  Object.assign(env, {
    HOME: path.join(temp, "home"), XDG_CONFIG_HOME: path.join(temp, "home/.config"),
    XDG_DATA_HOME: path.join(temp, "home/.local/share"), DSH_HOME: path.join(temp, "dsh-home"),
    DO_NOT_TRACK: "1", OPENSPEC_TELEMETRY: "0",
  });
  child = spawn(node, [entry, "--profile", "web", "--no-open", "--host", "127.0.0.1", "--port", "0"], {
    cwd: temp, env, detached: true, stdio: ["ignore", "pipe", "pipe"],
  });
  child.once("exit", () => { childClosed = true; });
  return new Promise((resolve, reject) => {
    let buffered = "";
    const timer = setTimeout(() => reject(Object.assign(new Error(), { code: "START_TIMEOUT" })), 20_000);
    const inspect = chunk => {
      buffered += chunk.toString("utf8");
      const plain = visibleOutput(buffered);
      const match = /(https?:\/\/127\.0\.0\.1:\d+[^\s]*)/.exec(plain);
      if (!match) return;
      clearTimeout(timer);
      authUrl = match[1];
      try {
        const parsed = new URL(authUrl);
        origin = parsed.origin;
        tokenValues = [...parsed.searchParams.values(), ...parsed.pathname.split("/")].filter(value => value.length >= 16);
        if (!origin.startsWith("http://127.0.0.1:") || tokenValues.length === 0) throw new Error();
        resolve();
      } catch { reject(Object.assign(new Error(), { code: "UNEXPECTED_ENTRY_URL" })); }
    };
    child.stdout.on("data", inspect);
    child.stderr.on("data", inspect);
    child.once("exit", code => { clearTimeout(timer); reject(Object.assign(new Error(), { code: `EARLY_EXIT_${code}` })); });
  });
}

async function inspectView() {
  const partition = `c1-temp-${randomUUID()}`;
  const session = electronSession.fromPartition(partition, { cache: false });
  session.webRequest.onBeforeRequest({ urls: ["*://*/*"] }, (details, callback) => {
    try {
      const parsed = new URL(details.url);
      if (parsed.origin === origin) { allowed += 1; callback({}); }
      else { blocked += 1; callback({ cancel: true }); }
    } catch { blocked += 1; callback({ cancel: true }); }
  });
  session.setPermissionRequestHandler((_webContents, _permission, callback) => callback(false));
  win = new BrowserWindow({ show: false, width: 1280, height: 820, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false } });
  view = new WebContentsView({ webPreferences: { partition, sandbox: true, contextIsolation: true, nodeIntegration: false, webSecurity: true } });
  win.contentView.addChildView(view);
  view.setBounds({ x: 0, y: 0, width: 1280, height: 820 });
  view.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  await Promise.race([
    view.webContents.loadURL(authUrl),
    delay(20_000).then(() => { throw Object.assign(new Error(), { code: "LOAD_TIMEOUT" }); }),
  ]);
  await delay(750);
  const finalUrl = view.webContents.getURL();
  const parsed = new URL(finalUrl);
  const dom = await view.webContents.executeJavaScript(
    "({ ready: document.readyState, bodyTextLength: document.body?.innerText?.length ?? 0, controls: document.querySelectorAll('button,input,textarea,a').length })",
  );
  const image = await view.webContents.capturePage();
  const png = image.toPNG();
  const cookies = await session.cookies.get({ url: origin });
  return {
    finalOrigin: parsed.origin,
    finalPath: parsed.pathname.replace(/[a-f0-9-]{16,}/gi, ":id").slice(0, 80),
    queryCleared: parsed.search === "" && parsed.hash === "",
    tokenStillInUrl: tokenValues.some(value => finalUrl.includes(value)),
    dom, cookieCount: cookies.length, screenshotBytes: png.byteLength,
    screenshotSha256: createHash("sha256").update(png).digest("hex"),
    requests: { sameOriginAllowed: allowed, externalBlocked: blocked },
  };
}

async function stopOfficial() {
  if (!child) return { exited: true, code: childClosed ? child.exitCode : null, forced: false };
  const groupAlive = () => {
    try {
      const table = execFileSync("ps", ["-axo", "pid=,pgid=,stat="], { encoding: "utf8", timeout: 2_000 });
      return table.split("\n").some(line => {
        const match = /^\s*(\d+)\s+(\d+)\s+(\S+)/.exec(line);
        return match !== null && Number(match[2]) === child.pid && !match[3].startsWith("Z");
      });
    } catch { return true; }
  };
  const waitGroupGone = async ms => { for (let i = 0; i < ms / 50 && groupAlive(); i += 1) await delay(50); };
  if (groupAlive()) killGroup("SIGTERM");
  await waitGroupGone(5_000);
  let forced = false;
  if (groupAlive()) { killGroup("SIGKILL"); forced = true; await waitGroupGone(5_000); }
  return { exited: childClosed, code: child.exitCode, forced, groupGone: !groupAlive() };
}

app.whenReady().then(async () => {
  progress("app-ready");
  let report;
  try {
    await startOfficial();
    progress("official-started");
    const page = await inspectView();
    progress("view-inspected");
    const shutdown = await stopOfficial();
    progress("official-stopped");
    report = { schema: "mediadesk-dsh-webview-spike/v1", officialWebStarted: true, viewLoaded: page.queryCleared,
      officialVersion: "0.3.0-rc.4", ...page, shutdown };
  } catch (error) {
    progress(`failed:${typeof error?.code === "string" ? error.code : error?.name ?? "unknown"}`);
    report = { schema: "mediadesk-dsh-webview-spike/v1", ok: false, code: typeof error?.code === "string" ? error.code : "PROBE_FAILED" };
  } finally {
    try { if (child && !childClosed) await stopOfficial(); } catch { /* report below is already unknown */ }
    if (temp) await rm(temp, { recursive: true, force: true }).catch(() => undefined);
  }
  report.ok = report.officialWebStarted === true && report.viewLoaded === true && report.dom?.ready === "complete"
    && report.shutdown?.exited === true && !report.shutdown?.forced;
  const serialized = `${JSON.stringify(report, null, 2)}\n`;
  if (tokenValues.some(value => serialized.includes(value)) || serialized.includes(authUrl)) {
    if (outputPath) await writeFile(outputPath, '{"ok":false,"code":"REDACTION_FAILED"}\n', { encoding: "utf8", mode: 0o600 }).catch(() => undefined);
    process.stdout.write('{"ok":false,"code":"REDACTION_FAILED"}\n');
    app.exit(1);
    return;
  }
  if (outputIndex >= 0) {
    if (!outputPath) app.exit(2);
    await writeFile(outputPath, serialized, { encoding: "utf8", mode: 0o600 });
  } else process.stdout.write(serialized);
  app.exit(report.ok ? 0 : 1);
}).catch(error => {
  progress(`unhandled:${error?.name ?? "unknown"}`);
  const failed = '{"ok":false,"code":"PROBE_FAILED"}\n';
  if (outputPath) { try { require("node:fs").writeFileSync(outputPath, failed); } catch { /* no secret in fallback */ } }
  process.stdout.write(failed); app.exit(1);
});
