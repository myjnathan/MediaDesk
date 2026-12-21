// MediaDesk L0 probe: drives the real desktop UI in an isolated profile, then reads the saved
// work independently from disk. It only observes; verdicts are produced by PAI's pai-l0.
// Env: PAI_L0_CANDIDATE, PAI_L0_WORKDIR (scenario.json), PAI_L0_EVIDENCE_DIR.
// Exit 75 = environment unavailable.
import { _electron as electron } from "playwright-core";
import { createHash } from "node:crypto";
import { chmod, copyFile, mkdtemp, mkdir, readdir, readFile, realpath, rm, writeFile, access } from "node:fs/promises";
import { join, resolve, dirname } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { buildId } from "./build-id.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const evidenceDir = process.env.PAI_L0_EVIDENCE_DIR;
const scenario = JSON.parse(await readFile(join(process.env.PAI_L0_WORKDIR, "scenario.json"), "utf8"));
const NEW_TITLE = scenario.new_title ?? "第二页新标题";
const PAGES = ["01-封面.png", "02-图文.png", "03-图文.png", "04-图文.png"];
const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
const unavailable = (why) => { console.error(why); process.exit(75); };

const appRoot = resolve(scenario.app_root ?? "");
try { await access(join(appRoot, "dist/electron-vite/main/index.mjs")); }
catch { unavailable("built app not found at the scenario app_root"); }

const home = await realpath(await mkdtemp(join(tmpdir(), "pai-l0-md-")));
const data = join(home, "data"), user = join(home, "profile");
await mkdir(data); await mkdir(user);
const shelf = join(data, "作品");
const errors = [];
const facts = { scenario: { data_source: "builtin-example", inject: scenario.inject ?? null }, ui: {}, disk: {} };

async function launch() {
  const app = await electron.launch({
    args: [appRoot, "--user-data-dir=" + user, "--disable-background-networking"],
    env: { HOME: home, PATH: process.env.PATH, TMPDIR: home, LANG: "zh_CN.UTF-8", MEDIADESK_DATA_DIR: data,
      MEDIADESK_E2E: "1", MEDIADESK_COMPANION_PORT: "0", CREATORHUB_VAULT_PASSPHRASE: "temporary-l0-fixture" },
    timeout: 30000,
  });
  const page = await app.firstWindow();
  page.setDefaultTimeout(15000);
  page.on("pageerror", (e) => errors.push(e.message));
  await page.waitForSelector("#chat-form textarea:enabled");
  return [app, page];
}

const button = (p, label) => p.locator(".story-desk button").filter({ hasText: label }).first();
const status = (p, label) => p.locator(".story-log [role=status]").filter({ hasText: label });

async function snapshot(id) {
  const dir = join(shelf, id);
  const pages = [];
  for (const name of PAGES) {
    try { pages.push(sha(await readFile(join(dir, name)))); } catch { pages.push(null); }
  }
  return { id, pages: pages.some((x) => x === null) ? null : pages };
}

async function versions() {
  return (await readdir(shelf)).filter((n) => /^\d{13}-/.test(n)).sort();
}

let app, page;
try {
  [app, page] = await launch();
} catch (e) { unavailable("cannot launch app: " + e.message.slice(0, 200)); }

try {
  await button(page, "三分构图").click();
  await status(page, "逐张回读").waitFor({ timeout: 30000 });
  const [first] = await versions();
  facts.disk.v1 = await snapshot(first);
  await page.click('[aria-label="查看第2页"]');
  await button(page, "改稿").click();
  await page.fill('[aria-label="页标题"]', NEW_TITLE);
  await button(page, "保存修改").click();
  const outcome = await Promise.race([
    status(page, "逐张回读").waitFor({ timeout: 20000 }).then(() => "ok"),
    page.locator(".story-log [role=alert]").first().waitFor({ timeout: 20000 }).then(() => "error"),
  ]).catch(() => "timeout");
  facts.ui.save_reported = outcome;
  facts.ui.edited_title_typed = NEW_TITLE;
  await app.close();

  const ids = await versions();
  facts.disk.versions = ids.length;
  facts.disk.staging_leftovers = (await readdir(data)).filter((n) => n.startsWith(".work-")).length;
  const second = ids[ids.length - 1];
  if (scenario.inject === "unreadable_v2" && ids.length > 1) await chmod(join(shelf, second), 0o000);
  facts.disk.v2 = ids.length > 1 ? await snapshot(second) : null;
  if (scenario.inject === "unreadable_v2" && ids.length > 1) await chmod(join(shelf, second), 0o700);
  facts.disk.v1_final = await snapshot(first);

  [app, page] = await launch();
  await page.click("#tab-today");
  await page.locator(".work-row").first().click();
  const viewer = page.locator("img.saved-page");
  await viewer.waitFor();
  const shown = [];
  let previous = null;
  for (let n = 0; n < 4; n++) {
    if (n > 0) {
      await page.locator('[aria-label="下一张"]').click();
      await page.waitForTimeout(700);
    }
    previous = await viewer.getAttribute("src");
    shown.push(previous?.startsWith("data:image/png;base64,") ? sha(Buffer.from(previous.split(",")[1], "base64")) : null);
  }
  facts.ui.reopen_pages = shown.some((x) => x === null) ? null : shown;
  await page.screenshot({ path: join(evidenceDir, "reopen.png") });
} catch (e) {
  errors.push("probe: " + String(e.message).split("\n")[0].slice(0, 200));
  await page?.screenshot({ path: join(evidenceDir, "failure.png") }).catch(() => undefined);
} finally {
  await app?.close().catch(() => undefined);
}

facts.ui.errors = errors;
await writeFile(join(evidenceDir, "facts.json"), JSON.stringify(facts, null, 1));
const files = [];
for (const name of await readdir(evidenceDir)) files.push({ path: name, sha256: sha(await readFile(join(evidenceDir, name))) });
const id = await buildId(appRoot);
await rm(home, { recursive: true, force: true });
console.log(JSON.stringify({ candidate: { id }, observed_at: Date.now() / 1000, facts, files }));
