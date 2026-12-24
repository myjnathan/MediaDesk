import { _electron as electron } from "playwright-core";
import { mkdir, mkdtemp, realpath } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { smokeDisplay, showWorkspace } from "./smoke-display.mjs";

export async function createSmokeHome(prefix) {
  const home = await realpath(await mkdtemp(join(tmpdir(), prefix)));
  const data = join(home, "data");
  const user = join(home, "profile");
  await mkdir(data, { recursive: true });
  await mkdir(user, { recursive: true });
  return { home, data, user };
}

export async function launchSmoke({ home, data, user, extraEnv = {}, timeout = 15000, waitEnabled = true }) {
  const binary = process.env.MEDIADESK_PACKAGED_BIN;
  const env = {
    ...smokeDisplay(),
    HOME: home,
    PATH: binary ? "" : process.env.PATH,
    TMPDIR: home,
    LANG: process.platform === "linux" ? "C.UTF-8" : "zh_CN.UTF-8",
    MEDIADESK_DATA_DIR: data,
    MEDIADESK_E2E: "1",
    MEDIADESK_COMPANION_PORT: "0",
    CREATORHUB_VAULT_PASSPHRASE: "temporary-smoke-fixture",
    ...(process.env.MEDIADESK_DSH_OFFICIAL_NODE ? { MEDIADESK_DSH_OFFICIAL_NODE: process.env.MEDIADESK_DSH_OFFICIAL_NODE } : {}),
    ...(process.env.MEDIADESK_DSH_OFFICIAL_ENTRY ? { MEDIADESK_DSH_OFFICIAL_ENTRY: process.env.MEDIADESK_DSH_OFFICIAL_ENTRY } : {}),
    ...extraEnv,
  };
  const app = await electron.launch({
    ...(binary ? { executablePath: binary } : {}),
    args: [...(binary ? [] : [resolve(".")]), "--user-data-dir=" + user, "--disable-background-networking"],
    env,
  });
  const page = await app.firstWindow();
  page.setDefaultTimeout(timeout);
  await showWorkspace(app, page);
  const pageErrors = [];
  const consoleErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") consoleErrors.push(message.text());
  });
  if (waitEnabled) {
    await page.waitForSelector('textarea[aria-label="对话输入"]:enabled');
  }
  return { app, page, pageErrors, consoleErrors };
}

export function invoke(page, channel, payload = {}) {
  return page.evaluate(([name, arg]) => window.creatorhub.invoke(name, arg), [channel, payload]);
}

export async function resizeWindow(app, page, width, height) {
  await app.evaluate(({ BrowserWindow }, size) => {
    const win = BrowserWindow.getAllWindows()[0];
    win.setMinimumSize(320, 480);
    win.setContentSize(size.width, size.height);
  }, { width, height });
  await page.waitForFunction((target) => Math.abs(innerWidth - target) <= 4, width);
}

export async function assertNoOverflow(page, label) {
  const dims = await page.evaluate(() => ({
    doc: document.documentElement.scrollWidth,
    body: document.body.scrollWidth,
    inner: innerWidth,
  }));
  if (dims.doc > dims.inner + 1 || dims.body > dims.inner + 1) {
    throw new Error(`${label} overflow ${JSON.stringify(dims)}`);
  }
}
