// Studio parity: ⌘K quick finder, identity-scoped search (A07), unified
// works shelf with bilingual CN/X works, and optional verification screenshots.
import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, realpath, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { assertNoOverflow, invoke, launchSmoke, resizeWindow } from "./smoke-app.mjs";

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
await writeFile(join(workDir, "作品.json"), JSON.stringify({ title: "雨天历史作品", files: ["正文.md"], schemaVersion: 1 }), "utf8");
const pages = JSON.parse(await readFile(new URL("../tests/fixtures/factory/holdout/response.txt", import.meta.url), "utf8"));
const shotDir = process.env.P6_SCREENSHOT_DIR;
const { app, page, pageErrors, consoleErrors } = await launchSmoke({ home, data, user });
const invokeIpc = (channel, payload = {}) => invoke(page, channel, payload);
const button = (name) => page.getByRole("button", { name, exact: true });
const dialog = (title) => page.locator(`.md-dialog[aria-label="${title}"]`);
const finder = () => dialog("全局搜索");
const finderInput = page.locator('.md-dialog[aria-label="全局搜索"] input[aria-label="全局关键词"]');
const MOD = process.platform === "darwin" ? "Meta" : "Control";

async function openFinder() {
  await page.keyboard.press(MOD + "+K");
  await finder().waitFor();
  await page.waitForFunction(() => document.activeElement?.getAttribute("aria-label") === "全局关键词");
}
async function closeFinder() {
  await page.keyboard.press("Escape");
  await finder().waitFor({ state: "detached" });
}
async function switchAccount(name, create = false) {
  await page.click('button[aria-label="个人信息、它了解的我与待我处理"]');
  await dialog("个人信息 · 它了解的我 · 待我处理").waitFor();
  if (create) {
    await page.fill('input[aria-label="新账号名称"]', name);
    await button("新建并切换").click();
  } else {
    const row = dialog("个人信息 · 它了解的我 · 待我处理").locator(".list-row").filter({ hasText: name });
    await row.getByRole("button", { name: "切换", exact: true }).click();
  }
  await page.waitForFunction((expected) => {
    const rows = [...document.querySelectorAll(".md-dialog .list-row")];
    return rows.some((row) => row.textContent?.includes(expected) && row.textContent?.includes("当前使用"));
  }, name);
  await page.keyboard.press("Escape");
  await dialog("个人信息 · 它了解的我 · 待我处理").waitFor({ state: "detached" });
}
async function capture(name) {
  if (!shotDir) return;
  await resizeWindow(app, page, 1280, 840);
  await page.screenshot({ path: join(shotDir, name + "-desktop.png") });
  await resizeWindow(app, page, 390, 844);
  await assertNoOverflow(page, name + " mobile");
  await page.screenshot({ path: join(shotDir, name + "-mobile.png") });
  await resizeWindow(app, page, 1280, 840);
}

try {
  await mkdir(shotDir, { recursive: true }).catch(() => undefined);
  const attached = await invokeIpc("creator:library", { op: "attach", path: folder });
  assert.ok(attached.ok, JSON.stringify(attached));
  const folderId = attached.data.folder.id;
  const created = await invokeIpc("creator:library", { op: "wiki-create", title: "雨雾题材", sources: [{ folderId, relPath: "外景/湖面.txt" }] });
  assert.ok(created.ok, JSON.stringify(created));
  const reminder = await invokeIpc("schedule:local", { op: "new", title: "雨雾题材提醒", time: new Date(Date.now() + 3_600_000).toISOString() });
  assert.ok(reminder.ok && reminder.data.some((row) => row.draftId === "雨雾题材提醒"), JSON.stringify(reminder));
  const saved = await invokeIpc("studio:works", {
    op: "bilingual-save",
    goal: "周末散步双语图文",
    edition: {
      xhs: { title: "雨天手机摄影避坑", body: "雨停后先找侧光，让人物与背景分开。", tags: ["摄影", "雨天"], pages },
      x: { text: "Weekend walk framing notes for rainy streets.", posts: ["Weekend walk framing notes for rainy streets."] },
    },
  });
  assert.ok(saved.ok, JSON.stringify(saved));
  const docId = saved.data.id;
  for (const edition of ["xhs", "x"]) {
    const approved = await invokeIpc("studio:works", { op: "bilingual-approve", id: docId, edition, revision: 1 });
    assert.ok(approved.ok, JSON.stringify(approved));
  }
  await page.reload();
  await page.waitForSelector('textarea[aria-label="对话输入"]:enabled');
  assert.equal(await page.locator(".emptyWork").count(), 1);
  await capture("01-empty-startup");

  await openFinder();
  await finderInput.fill("雨");
  const worksGroup = finder().locator(".finder-group").filter({ hasText: "作品" });
  await worksGroup.locator(".finder-item").filter({ hasText: "雨天手机摄影避坑" }).waitFor();
  await worksGroup.locator(".finder-item").filter({ hasText: "雨天历史作品" }).waitFor();
  const docsGroup = finder().locator(".finder-group").filter({ hasText: "资料与 Wiki" });
  await docsGroup.locator(".finder-item").filter({ hasText: "雨雾题材" }).waitFor();
  await docsGroup.locator(".finder-item").filter({ hasText: "街拍笔记.md" }).waitFor();
  await finder().locator(".finder-group").filter({ hasText: "任务与排期" }).filter({ hasText: "雨雾题材提醒" }).waitFor();
  assert.ok((await finder().locator(".finder-foot").innerText()).includes("仅搜索当前创作身份"));
  await finderInput.fill("api");
  const settingItem = finder().locator(".finder-group").filter({ hasText: "设置" }).locator(".finder-item").filter({ hasText: "模型 API 接入" });
  await settingItem.waitFor();
  await page.waitForFunction(() => document.querySelectorAll('.md-dialog[aria-label="全局搜索"] .finder-group').length === 1);
  await capture("03-quick-finder");
  await finderInput.press("Enter");
  await finder().waitFor({ state: "detached" });
  await dialog("API 与密钥").waitFor();
  await page.keyboard.press("Escape");
  await dialog("API 与密钥").waitFor({ state: "detached" });

  await page.keyboard.press("Control+K");
  await finder().waitFor();
  assert.equal(await finderInput.inputValue(), "");
  await closeFinder();
  await openFinder();
  await page.mouse.click(6, 6);
  await finder().waitFor({ state: "detached" });

  await openFinder();
  await finderInput.fill("薄雾");
  await finder().locator(".finder-group").filter({ hasText: "资料与 Wiki" })
    .locator(".finder-item").filter({ hasText: "湖面.txt" }).click();
  await finder().waitFor({ state: "detached" });
  await page.locator(".archive-sheet h1").filter({ hasText: "湖面.txt" }).waitFor();
  assert.match(await page.locator(".archive-sheet .prose").innerText(), /薄雾/);

  await openFinder();
  await finderInput.fill("雨雾题材");
  await finder().locator(".finder-group").filter({ hasText: "资料与 Wiki" })
    .locator(".finder-item").filter({ hasText: "雨雾题材" }).click();
  await page.locator(".archive-sheet h1").filter({ hasText: "雨雾题材" }).waitFor();
  await capture("05-sources-wiki");

  await switchAccount("摄影号", true);
  await openFinder();
  assert.equal(await finderInput.inputValue(), "");
  await finderInput.fill("雨");
  await finder().getByText("当前身份下无匹配结果").waitFor();
  assert.equal(await finder().locator(".finder-group").count(), 0);
  await closeFinder();
  await switchAccount("默认账号");
  await openFinder();
  await finderInput.fill("避坑");
  await finder().locator(".finder-item").filter({ hasText: "雨天手机摄影避坑" }).waitFor();
  await closeFinder();

  await page.locator(".md-nav button").filter({ hasText: "作品" }).click();
  await page.waitForSelector(".page-body h1");
  await page.locator(".work-row").filter({ hasText: "雨天历史作品" }).waitFor();
  const biRow = page.locator(".work-row").filter({ hasText: "雨天手机摄影避坑" });
  await biRow.waitFor();
  assert.match(await biRow.innerText(), /周末散步双语图文 · 小红书 v1 · X v1 · 4 张图卡/);
  assert.match(await biRow.innerText(), /已审核 · 待分发/);
  await page.locator(".work-row").filter({ hasText: "雨天历史作品" }).getByText(/历史单语作品/).waitFor();
  assert.deepEqual(await page.locator(".filter-tabs button").allTextContents(), ["全部", "双语版本", "图文视频"]);
  await page.locator(".filter-tabs button").filter({ hasText: "双语版本" }).click();
  assert.equal(await page.locator(".work-row").count(), 1);
  assert.match(await page.locator(".work-row").innerText(), /雨天手机摄影避坑/);
  await page.locator(".filter-tabs button").filter({ hasText: "图文视频" }).click();
  assert.equal(await page.locator(".work-row").count(), 1);
  assert.match(await page.locator(".work-row").innerText(), /雨天历史作品/);
  await page.locator(".filter-tabs button").filter({ hasText: "全部" }).click();
  assert.equal(await page.locator(".work-row").count(), 2);
  await page.locator('input[aria-label="搜索作品"]').fill("避坑");
  assert.equal(await page.locator(".work-row").count(), 1);
  await page.locator('input[aria-label="搜索作品"]').fill("");
  const star = biRow.locator(".star-btn");
  assert.equal(await star.getAttribute("aria-pressed"), "false");
  await star.click();
  assert.equal(await star.getAttribute("aria-pressed"), "true");
  await star.click();
  assert.equal(await star.getAttribute("aria-pressed"), "false");
  await capture("04-unified-works-shelf");
  await biRow.locator(".work-row-main").click();
  const detail = dialog("作品详情");
  await detail.waitFor();
  for (const label of ["小红书中文版", "X 英文版", "已审核", "引用与追溯"]) {
    await detail.getByText(label, { exact: false }).first().waitFor();
  }
  await detail.getByRole("button", { name: /进入创作编辑/ }).click();
  await detail.waitFor({ state: "detached" });
  await page.waitForSelector(".workspace .stage-xhs .paper img");
  await button("新对话").click();
  await page.waitForSelector(".emptyWork");

  const revoked = await invokeIpc("creator:library", { op: "revoke", folderId });
  assert.ok(revoked.ok, JSON.stringify(revoked));
  await openFinder();
  await finderInput.fill("薄雾");
  await finder().getByText("当前身份下无匹配结果").waitFor();
  assert.equal(await finder().locator(".finder-item").count(), 0);
  await closeFinder();

  assert.deepEqual(pageErrors, []);
  assert.deepEqual(consoleErrors, []);
  console.log("Finder + works clean-slate E2E passed: ⌘K finder, cross-source search, source focus, identity reset, filters, favorites and bilingual reopen" + (shotDir ? ", screenshots saved to " + shotDir : "."));
} finally {
  if (!page.isClosed() && !shotDir) await page.screenshot({ path: join(home, "finder-end.png") }).catch(() => undefined);
  await app.close().catch(() => undefined);
}
