import assert from "node:assert/strict";
import crypto from "node:crypto";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createSmokeHome, invoke, launchSmoke } from "./smoke-app.mjs";

const { home, data, user } = await createSmokeHome("md-library-");
console.log("Isolated run", home);
const folder = join(home, "素材库");
await mkdir(join(folder, "外景", "晨雾"), { recursive: true });
await writeFile(join(folder, "街拍笔记.md"), "# 街拍笔记\n雨天的街角有反光，适合练习三分构图。\n", "utf8");
await writeFile(join(folder, "镜头说明.mp4"), Buffer.from("fake video bytes 00:08"));
await writeFile(join(folder, ".hidden"), "hidden", "utf8");
await writeFile(join(folder, "外景", "湖面.txt"), "清晨的湖面有薄雾。", "utf8");
await writeFile(join(folder, "外景", "晨雾", "晨雾.md"), "晨雾里远山层次变淡。", "utf8");
const workDir = join(data, "作品", "1766000000000-aaaaaa");
await mkdir(workDir, { recursive: true });
await writeFile(join(workDir, "正文.md"), "历史作品正文：引用湖面薄雾资料。", "utf8");
await writeFile(join(workDir, "资料来源.txt"), "授权文件夹《素材库》 · 外景/湖面.txt · SHA-256 0123456789ab", "utf8");
await writeFile(join(workDir, "作品.json"), JSON.stringify({ title: "历史引用作品", files: ["正文.md"], schemaVersion: 1 }), "utf8");
async function snapshot(dir) {
  const out = {};
  async function walk(cur, rel) {
    for (const entry of await readdir(cur, { withFileTypes: true })) {
      const abs = join(cur, entry.name), key = rel ? rel + "/" + entry.name : entry.name;
      if (entry.isDirectory()) await walk(abs, key);
      else out[key] = crypto.createHash("sha256").update(await readFile(abs)).digest("hex");
    }
  }
  await walk(dir, "");
  return out;
}
const originalSnapshot = await snapshot(folder);
const workSnapshot = await snapshot(workDir);

const { app, page, pageErrors, consoleErrors } = await launchSmoke({ home, data, user });
const dialog = (title) => page.locator(`.md-dialog[aria-label="${title}"]`);
const button = (name) => page.getByRole("button", { name, exact: true });
const toast = (text) => page.locator(".md-toast").filter({ hasText: text }).waitFor();
const rail = (label) => page.locator(".archive-rail button").filter({ hasText: label }).click();
async function nav(name) { await page.locator(".md-nav button").filter({ hasText: name }).click(); }
async function openSources() {
  await nav("资料");
  await page.waitForSelector(".archive-shell");
}
async function openAvatar() {
  await page.click('button[aria-label="个人信息、它了解的我与待我处理"]');
  await dialog("个人信息 · 它了解的我 · 待我处理").waitFor();
}
async function switchAccount(name, create = false) {
  await openAvatar();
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

try {
  await openSources();
  await rail("接入文件夹");
  await dialog("接入文件夹").waitFor();
  await dialog("接入文件夹").getByRole("textbox", { name: "文件夹路径" }).fill(folder);
  await dialog("接入文件夹").getByRole("button", { name: "接入", exact: true }).click();
  await dialog("接入文件夹").waitFor({ state: "detached" });
  await toast("已只读接入《素材库》");
  assert.deepEqual(await snapshot(folder), originalSnapshot, "attach must not modify originals");
  await page.locator(".archive-rail button").filter({ hasText: "素材库" }).waitFor();
  const rootEntries = await page.locator(".archive-item").allTextContents();
  assert.ok(rootEntries.some((text) => text.includes("街拍笔记.md")));
  assert.ok(rootEntries.some((text) => text.includes("外景")));
  assert.equal(rootEntries.some((text) => text.includes(".hidden")), false, "hidden file leaked");
  assert.equal(rootEntries.some((text) => text.includes("湖面.txt")), false, "listing must be one level only");
  await page.locator(".archive-item").filter({ hasText: "外景" }).click();
  await page.locator(".archive-crumbs").filter({ hasText: "外景" }).waitFor();
  await page.locator(".archive-item").filter({ hasText: "湖面.txt" }).click();
  await page.locator(".archive-sheet h1").filter({ hasText: "湖面.txt" }).waitFor();
  assert.ok((await page.locator(".archive-sheet .prose").innerText()).includes("薄雾"));
  await page.locator(".archive-note-field textarea").fill("外景备注：适合片头薄雾镜头");
  await button("保存说明").click();
  await toast("已保存手动说明");
  await page.locator(".archive-sheet").getByText("外景备注：适合片头薄雾镜头").waitFor();
  await page.locator('input[aria-label="在资料库中查找原句"]').fill("薄雾");
  await button("查找原文").click();
  await page.locator(".archive-answer").waitFor();
  assert.match(await page.locator(".archive-answer").innerText(), /薄雾/);
  await button("引用到对话").click();
  const chip = page.locator(".md-ref-chip").filter({ hasText: "湖面.txt" });
  await chip.waitFor();
  await chip.click();
  await chip.waitFor({ state: "detached" });

  await openSources();
  await rail("全部资料");
  const search = page.locator('.archive-search input[aria-label="搜索标题、来源或正文"]');
  await search.fill("薄雾");
  await page.locator(".archive-item").filter({ hasText: "湖面.txt" }).waitFor();
  await search.fill("");

  await rail("专题 Wiki");
  await button("建专题").click();
  await page.locator(".archive-wiki-create input.text-input").fill("雨雾题材");
  await page.locator(".archive-wiki-create textarea").fill("我的观点：只写现场经验。");
  await page.locator(".archive-evidence").filter({ hasText: "湖面.txt" }).locator('input[type="checkbox"]').check();
  await button("保存专题").click();
  await page.locator(".archive-sheet h1").filter({ hasText: "雨雾题材" }).waitFor();
  assert.ok((await page.locator(".archive-sheet textarea").inputValue()).includes("我的观点：只写现场经验。"));
  await page.locator(".archive-sheet .archive-answer-item").filter({ hasText: "湖面.txt" }).waitFor();
  await writeFile(join(folder, "外景", "湖面.txt"), "第二次更正：晨雾散去，只剩水面反光。", "utf8");
  await button("核对来源").click();
  await toast("新增 1 处来源更正");
  await page.locator(".archive-sheet .notice").filter({ hasText: "来源已更正" }).waitFor();
  await button("核对来源").click();
  await toast("来源无新增变化");
  assert.equal(await page.locator(".archive-sheet .notice p").count(), 1);
  assert.ok((await page.locator(".archive-sheet textarea").inputValue()).includes("我的观点：只写现场经验。"));
  await button("引用依据").click();
  const wikiChip = page.locator(".md-ref-chip").filter({ hasText: "雨雾题材" });
  await wikiChip.waitFor();
  await wikiChip.click();
  await wikiChip.waitFor({ state: "detached" });

  await switchAccount("摄影号", true);
  await openSources();
  await page.locator(".archive-rail").getByText("尚未接入文件夹").waitFor();
  assert.equal(await page.locator(".archive-item").filter({ hasText: "雨雾题材" }).count(), 0);
  const isolatedState = await invoke(page, "creator:library", { op: "state" });
  assert.deepEqual(isolatedState.data.folders, []);
  assert.equal(await page.locator(".md-ref-chip").count(), 0);
  await switchAccount("默认账号");
  await openSources();
  await page.locator(".archive-rail button").filter({ hasText: "素材库" }).waitFor();
  await rail("专题 Wiki");
  await page.locator(".archive-item").filter({ hasText: "雨雾题材" }).click();
  await page.locator(".archive-sheet h1").filter({ hasText: "雨雾题材" }).waitFor();
  await rail("来源与授权");
  await page.locator(".archive-answer-item").filter({ hasText: "素材库" }).click();
  await button("撤销授权").click();
  await toast("已撤销文件夹授权");
  await page.locator(".archive-sheet").getByText("已授权 0 个文件夹").waitFor();
  await rail("专题 Wiki");
  await page.locator(".archive-item").filter({ hasText: "雨雾题材" }).click();
  await page.locator(".archive-sheet h1").filter({ hasText: "雨雾题材" }).waitFor();
  await page.locator(".archive-sheet").getByText(/已排除 1 份因撤销授权或不可用的来源/).waitFor();
  assert.equal(await page.locator(".archive-sheet .archive-answer-item").count(), 0);
  assert.ok((await page.locator(".archive-sheet textarea").inputValue()).includes("我的观点：只写现场经验。"));
  const revokedSearch = await invoke(page, "creator:library", { op: "search", query: "薄雾" });
  assert.ok(revokedSearch.ok && revokedSearch.data.hits.length === 0, JSON.stringify(revokedSearch));

  await nav("作品");
  const historyRow = page.locator(".work-row").filter({ hasText: "历史引用作品" });
  await historyRow.waitFor();
  await historyRow.locator(".work-row-main").click();
  const detail = dialog("作品详情");
  await detail.waitFor();
  await detail.getByText("历史单语作品（只读）", { exact: false }).waitFor();
  assert.ok((await detail.locator(".detail-text").innerText()).includes("历史作品正文：引用湖面薄雾资料。"));
  await detail.getByRole("button", { name: "关闭", exact: true }).last().click();
  await detail.waitFor({ state: "detached" });
  assert.deepEqual(await snapshot(workDir), workSnapshot, "historical work must not be mutated");

  const finalSnapshot = await snapshot(folder);
  for (const [key, digest] of Object.entries(originalSnapshot)) {
    if (key === "外景/湖面.txt") continue;
    assert.equal(finalSnapshot[key], digest, `original file mutated: ${key}`);
  }
  assert.equal(Object.keys(finalSnapshot).length, Object.keys(originalSnapshot).length, "folder gained or lost files");
  assert.deepEqual(pageErrors, []);
  assert.deepEqual(consoleErrors, []);
  console.log("Library/Wiki clean-slate E2E passed: folders, notes, recall, Wiki alerts, citation chips, identity isolation, revocation and read-only legacy works.");
} finally {
  if (!page.isClosed()) await page.screenshot({ path: join(home, "library-end.png") }).catch(() => undefined);
  await app.close().catch(() => undefined);
}
