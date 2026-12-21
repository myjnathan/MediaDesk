// Studio parity: ⌘K quick finder, identity-scoped search (A07), unified
// works shelf with bilingual CN/X works, and optional verification screenshots.
import { smokeDisplay, showWorkspace } from "./smoke-display.mjs";
import { _electron as electron } from "playwright-core";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, realpath, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";

const home = await realpath(await mkdtemp(join(tmpdir(), "md-finder-")));
console.log("Isolated run", home);
const data = join(home, "data"), user = join(home, "profile"), folder = join(home, "素材库");
await mkdir(data, { recursive: true });
await mkdir(user, { recursive: true });
await mkdir(join(folder, "外景"), { recursive: true });
await writeFile(join(folder, "街拍笔记.md"), "# 街拍笔记\n雨天的街角有反光，适合练习三分构图。\n", "utf8");
await writeFile(join(folder, "外景", "湖面.txt"), "清晨的湖面有薄雾。", "utf8");
const workDir = join(data, "作品", "1766000000000-aaaaaa");
await mkdir(workDir, { recursive: true });
await writeFile(join(workDir, "正文.md"), "历史作品正文：引用湖面薄雾资料。", "utf8");
await writeFile(join(workDir, "资料来源.txt"), "授权文件夹《素材库》 · 外景/湖面.txt · SHA-256 0123456789ab", "utf8");
await writeFile(join(workDir, "作品.json"), JSON.stringify({ title: "历史引用作品", files: ["正文.md"], schemaVersion: 1 }), "utf8");
const pages = JSON.parse(await readFile(resolve("tests/fixtures/factory/holdout/response.txt"), "utf8"));
const shotDir = process.env.P6_SCREENSHOT_DIR;
const binary = process.env.MEDIADESK_PACKAGED_BIN;
const app = await electron.launch({
  ...(binary ? { executablePath: binary } : {}),
  args: [...(binary ? [] : [resolve(".")]), "--user-data-dir=" + user, "--disable-background-networking"],
  env: {
    ...smokeDisplay(),
    HOME: home,
    PATH: binary ? "" : process.env.PATH,
    TMPDIR: home,
    LANG: process.platform === "linux" ? "C.UTF-8" : "zh_CN.UTF-8",
    MEDIADESK_DATA_DIR: data,
    MEDIADESK_E2E: "1",
    MEDIADESK_COMPANION_PORT: "0",
    CREATORHUB_VAULT_PASSPHRASE: "temporary-finder-fixture",
  },
});
const p = await app.firstWindow();
p.setDefaultTimeout(15000);
await showWorkspace(app, p);
const pageErrors = [], consoleErrors = [];
p.on("pageerror", (error) => pageErrors.push(error.message));
p.on("console", (message) => { if (message.type() === "error") consoleErrors.push(message.text()); });
const invoke = (channel, payload = {}) => p.evaluate(([name, arg]) => window.creatorhub.invoke(name, arg), [channel, payload]);
const works = (payload) => invoke("studio:works", payload);
const MOD = process.platform === "darwin" ? "Meta" : "Control";
const finder = p.locator(".md-finder");
const finderInput = p.locator('.md-finder input[aria-label="全局关键词"]');

async function resize(width, height) {
  await app.evaluate(({ BrowserWindow }, size) => {
    const win = BrowserWindow.getAllWindows()[0];
    win.setMinimumSize(320, 480);
    win.setContentSize(size.width, size.height);
  }, { width, height });
  await p.waitForFunction((target) => Math.abs(innerWidth - target) <= 4, width);
}
async function noOverflow(label) {
  const dims = await p.evaluate(() => ({
    doc: document.documentElement.scrollWidth,
    body: document.body.scrollWidth,
    inner: innerWidth,
  }));
  assert.ok(dims.doc <= dims.inner + 1 && dims.body <= dims.inner + 1, label + " overflow " + JSON.stringify(dims));
}
async function settle() {
  await p.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
}
async function capture(name) {
  if (!shotDir) return;
  await mkdir(shotDir, { recursive: true });
  await resize(1280, 840);
  await settle();
  await p.screenshot({ path: join(shotDir, name + "-desktop.png") });
  await resize(390, 844);
  await settle();
  await noOverflow(name + " mobile");
  await p.screenshot({ path: join(shotDir, name + "-mobile.png") });
  await resize(1280, 840);
  await settle();
}
async function openFinder() {
  await p.keyboard.press(MOD + "+K");
  await finder.waitFor({ state: "visible" });
  await p.waitForFunction(() => document.activeElement?.getAttribute("aria-label") === "全局关键词");
}
async function closeFinderByEscape() {
  await p.keyboard.press("Escape");
  await finder.waitFor({ state: "detached" });
}
async function switchAccount(name) {
  await p.click("#studio-avatar");
  await p.locator(".md-avatar-menu").waitFor();
  await p.locator(".md-avatar-menu").getByRole("button", { name: "身份切换", exact: true }).click();
  await p.waitForSelector("#creator-account-panel");
  const existing = p.locator("#creator-account-list button").filter({ hasText: name });
  if (await existing.count()) await existing.first().click();
  else {
    await p.fill('input[aria-label="新账号名称"]', name);
    await p.getByRole("button", { name: "新建并切换", exact: true }).click();
  }
  await p.waitForFunction((expected) => document.querySelector("#creator-account-current")?.textContent?.includes(expected), name);
  await p.keyboard.press("Escape");
  await p.locator(".md-avatar-menu").waitFor({ state: "detached" });
}

try {
  // 1. Clean empty startup at desktop + mobile widths.
  await p.waitForSelector("#chat-form textarea:enabled");
  assert.equal(await p.locator(".md-empty").count(), 1);
  assert.ok(await p.locator("#studio-finder-button").isVisible());
  await capture("01-empty-startup");

  // Seed one attached folder, one Wiki topic, one schedule reminder and one bilingual document.
  const attached = await invoke("creator:library", { op: "attach", path: folder });
  assert.ok(attached.ok, JSON.stringify(attached));
  const folderId = attached.data.folder.id;
  const created = await invoke("creator:library", {
    op: "wiki-create",
    title: "雨雾题材",
    sources: [{ folderId, relPath: "外景/湖面.txt" }],
  });
  assert.ok(created.ok, JSON.stringify(created));
  const topicId = created.data.topic.id;
  const reminder = await invoke("schedule:local", {
    op: "new",
    title: "雨雾题材提醒",
    time: new Date(Date.now() + 3600_000).toISOString(),
  });
  assert.ok(reminder.ok && reminder.data.some((row) => row.draftId === "雨雾题材提醒"), JSON.stringify(reminder));
  const saved = await works({
    op: "bilingual-save",
    goal: "周末散步双语图文",
    edition: {
      xhs: {
        title: "雨天手机摄影避坑",
        body: "雨停后先找侧光，让人物与背景分开。",
        tags: ["摄影", "雨天"],
        pages,
      },
      x: {
        text: "Weekend walk framing notes for rainy streets.",
        posts: ["Weekend walk framing notes for rainy streets."],
      },
    },
  });
  assert.ok(saved.ok, JSON.stringify(saved));
  const docId = saved.data.id;
  const approved = await works({ op: "bilingual-approve", id: docId, edition: "xhs", revision: 1 });
  assert.ok(approved.ok, JSON.stringify(approved));

  // 2. Quick Finder: ⌘K/Ctrl+K opens and focuses, searches works/sources/tasks, jumps to settings.
  await openFinder();
  await finderInput.fill("雨");
  await p.locator(".md-finder-group").filter({ hasText: "作品" })
    .locator(`[data-finder-id="bilingual:${docId}"]`).waitFor();
  await p.locator(".md-finder-group").filter({ hasText: "资料与 Wiki" })
    .locator(`[data-finder-id="file:${folderId}/街拍笔记.md"]`).waitFor();
  await p.locator(".md-finder-group").filter({ hasText: "资料与 Wiki" })
    .locator(`[data-finder-id="wiki:${topicId}"]`).waitFor();
  await p.locator(".md-finder-group").filter({ hasText: "任务与排期" })
    .filter({ hasText: "雨雾题材提醒" }).waitFor();
  assert.ok((await p.locator(".md-finder-foot").innerText()).includes("仅搜索当前创作身份"));
  await capture("03-quick-finder");
  await finderInput.fill("api");
  await p.locator('[data-finder-id="setting:ai"]').waitFor();
  await finderInput.press("Enter");
  await finder.waitFor({ state: "detached" });
  await p.waitForSelector(".md-settings[open]");
  assert.equal(
    await p.locator(".md-settings .md-config nav button[aria-pressed=true]").innerText(),
    "API 与密钥",
  );
  await p.click('button[aria-label="关闭设置"]');
  await p.waitForFunction(() => !document.querySelector(".md-settings[open]"));

  // Toggle/toggle by keyboard, Escape and overlay click close the modal cleanly.
  await p.keyboard.press("Control+K");
  await finder.waitFor({ state: "visible" });
  assert.equal(await finderInput.inputValue(), "");
  await p.keyboard.press(MOD + "+K");
  await finder.waitFor({ state: "detached" });
  await openFinder();
  await closeFinderByEscape();
  await openFinder();
  await p.mouse.click(6, 6);
  await finder.waitFor({ state: "detached" });

  // Selecting a library file navigates to 资料 and opens its preview.
  await openFinder();
  await finderInput.fill("薄雾");
  await p.locator(`[data-finder-id="file:${folderId}/外景/湖面.txt"]`).click();
  await p.waitForSelector("#panel-sources");
  await p.locator(".md-file-view").filter({ hasText: "湖面.txt" }).waitFor();
  assert.match(await p.locator(".md-file-view").innerText(), /薄雾/);

  // Selecting a Wiki topic navigates to 资料 and opens the topic.
  await openFinder();
  await finderInput.fill("雨雾题材");
  await p.locator(`[data-finder-id="wiki:${topicId}"]`).click();
  await p.locator(".md-wiki-topic h4").filter({ hasText: "雨雾题材" }).waitFor();
  await capture("05-sources-wiki");

  // 3. A07: identity switch clears finder state and hides account A hits from account B.
  await switchAccount("摄影号");
  await openFinder();
  assert.equal(await finderInput.inputValue(), "");
  await finderInput.fill("雨");
  await p.waitForFunction(() => !(document.querySelector(".md-finder-results")?.textContent ?? "").includes("正在读取"));
  assert.equal(await p.locator('.md-finder [data-finder-id^="bilingual:"]').count(), 0);
  assert.equal(await p.locator('.md-finder [data-finder-id^="file:"]').count(), 0);
  assert.equal(await p.locator('.md-finder [data-finder-id^="wiki:"]').count(), 0);
  assert.equal(await p.locator('.md-finder [data-finder-id^="schedule:"]').count(), 0);
  await finderInput.fill("避坑");
  await p.locator(".md-finder-empty").filter({ hasText: "当前身份下无匹配结果" }).waitFor();
  assert.equal(await p.locator(".md-finder-group").count(), 0);
  await closeFinderByEscape();
  await switchAccount("默认账号");
  await openFinder();
  await finderInput.fill("避坑");
  await p.locator(`[data-finder-id="bilingual:${docId}"]`).waitFor();
  await closeFinderByEscape();

  // 4. Unified works shelf: standard + bilingual, segmented filters, open back into 创作.
  await p.click("#tab-today");
  await p.waitForSelector("#panel-today");
  await p.locator(`.work-row[data-work-id="1766000000000-aaaaaa"]`).filter({ hasText: "历史引用作品" }).waitFor();
  const biRow = p.locator(`.md-bilingual-row[data-bilingual-id="${docId}"]`);
  await biRow.waitFor();
  assert.match(await biRow.innerText(), /雨天手机摄影避坑/);
  assert.match(await biRow.innerText(), /小红书 v1 · X v1/);
  assert.match(await biRow.innerText(), /已核对/);
  assert.match(await biRow.innerText(), /待核对/);
  await biRow.locator(".work-badge").filter({ hasText: "模拟交接" }).waitFor();
  const historyRow = p.locator('.work-row[data-work-id="1766000000000-aaaaaa"]');
  assert.match(await historyRow.innerText(), /图文/);
  assert.deepEqual(
    await p.locator(".md-works-filter button").allTextContents(),
    ["全部", "图文视频", "双语版本"],
  );
  await p.click('[data-works-filter="media"]');
  assert.equal(await p.locator(".md-bilingual-row").count(), 0);
  assert.equal(await p.locator(".work-row").count(), 1);
  await p.click('[data-works-filter="bilingual"]');
  assert.equal(await p.locator(".work-row").count(), 0);
  assert.equal(await p.locator(".md-bilingual-row").count(), 1);
  await p.click('[data-works-filter="all"]');
  assert.equal(await p.locator(".work-row").count(), 1);
  assert.equal(await p.locator(".md-bilingual-row").count(), 1);
  await capture("04-unified-works-shelf");
  await p.locator(`.md-bilingual-row[data-bilingual-id="${docId}"] .md-bilingual-open`).click();
  await p.waitForSelector(".bilingual-workspace");
  await p.waitForSelector('.bilingual-workspace img[alt="小红书第1张"]');
  assert.equal(await p.locator("#panel-workshop:not([hidden])").count(), 1);
  await capture("02-bilingual-workspace");
  await p.click(".bl-back");
  await p.locator(".bilingual-workspace").waitFor({ state: "detached" });

  // Revoking the folder flags historical works and removes source hits from Finder.
  const revoked = await invoke("creator:library", { op: "revoke", folderId });
  assert.ok(revoked.ok, JSON.stringify(revoked));
  await p.evaluate(() => window.dispatchEvent(new Event("library-changed")));
  await p.click("#tab-today");
  await p.waitForSelector("#panel-today");
  await historyRow.locator(".work-badge").filter({ hasText: "已撤销引用" }).waitFor();
  await historyRow.click();
  await p.locator(".work-revoked-citations").filter({ hasText: "引用目录已撤销" }).waitFor();
  assert.match(await p.locator(".work-shelf .shelf-bar").innerText(), /已撤销引用/);
  await p.locator(".work-shelf .shelf-bar button").first().click();
  await openFinder();
  await finderInput.fill("薄雾");
  await p.locator(".md-finder-empty").filter({ hasText: "当前身份下无匹配结果" }).waitFor();
  assert.equal(await p.locator('.md-finder [data-finder-id^="file:"]').count(), 0);
  await closeFinderByEscape();

  assert.deepEqual(pageErrors, []);
  assert.deepEqual(consoleErrors, []);
  console.log("Finder + unified works E2E passed: ⌘K finder, cross-source search, settings jump, A07 identity reset, filters and bilingual reopen" + (shotDir ? ", screenshots saved to " + shotDir : "."));
} finally {
  if (!p.isClosed() && !shotDir) await p.screenshot({ path: join(home, "finder-end.png") }).catch(() => undefined);
  await app.close().catch(() => undefined);
}
