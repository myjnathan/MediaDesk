import { smokeDisplay, showWorkspace } from "./smoke-display.mjs";
import { _electron as electron } from "playwright-core";
import crypto from "node:crypto";
import { mkdtemp, mkdir, readdir, readFile, realpath, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import assert from "node:assert/strict";

const home = await realpath(await mkdtemp(join(tmpdir(), "md-library-")));
console.log("Isolated run", home);
const data = join(home, "data");
const user = join(home, "profile");
const folder = join(home, "素材库");
await mkdir(data, { recursive: true });
await mkdir(user, { recursive: true });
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
const workSnapshot = await snapshot(workDir);

async function snapshot(dir) {
  const out = {};
  async function walk(cur, rel) {
    for (const entry of await readdir(cur, { withFileTypes: true })) {
      const abs = join(cur, entry.name);
      const key = rel ? rel + "/" + entry.name : entry.name;
      if (entry.isDirectory()) await walk(abs, key);
      else out[key] = crypto.createHash("sha256").update(await readFile(abs)).digest("hex");
    }
  }
  await walk(dir, "");
  return out;
}
const originalSnapshot = await snapshot(folder);
const binary = process.env.MEDIADESK_PACKAGED_BIN;
const errors = [];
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
    CREATORHUB_VAULT_PASSPHRASE: "temporary-library-fixture",
  },
});
const p = await app.firstWindow();
p.setDefaultTimeout(12000);
await showWorkspace(app, p);
p.on("pageerror", (error) => errors.push("pageerror: " + error.message));
p.on("console", (message) => {
  if (message.type() === "error") errors.push("console: " + message.text());
});
const prompt = p.locator("#chat-form textarea");

async function openSources() {
  await p.click("#tab-sources");
  await p.waitForSelector("#panel-sources");
  await p.waitForSelector("#library-folders");
}
async function closeAvatar() {
  await p.keyboard.press("Escape");
  await p.locator(".md-avatar-menu").waitFor({ state: "detached" });
}
async function switchAccount(name) {
  await p.click("#studio-avatar");
  await p.locator(".md-avatar-menu").waitFor();
  await p.locator(".md-avatar-menu").getByRole("button", { name: "身份切换", exact: true }).click();
  await p.waitForSelector("#creator-account-panel");
  if (name === "摄影号") {
    await p.fill('input[aria-label="新账号名称"]', name);
    await p.getByRole("button", { name: "新建并切换", exact: true }).click();
  } else {
    await p.locator("#creator-account-list button").filter({ hasText: name }).click();
  }
  await p.waitForFunction(
    (expected) => document.querySelector("#creator-account-current")?.textContent?.includes(expected),
    name,
  );
  await closeAvatar();
}

try {
  await p.waitForSelector("#chat-form textarea:enabled");
  await openSources();

  // Authorized folder attach + progressive browsing
  await p.fill('input[aria-label="授权文件夹路径"]', folder);
  await p.click('.md-folder-attach button[type="submit"]');
  await p.locator("#library-folders .md-folder-row").filter({ hasText: "素材库" }).waitFor();
  await p.getByText("已只读授权《素材库》", { exact: false }).waitFor();
  await p.locator("#library-folders .md-folder-row").filter({ hasText: "素材库" }).getByRole("button", { name: "打开", exact: true }).click();
  await p.waitForSelector(".md-entry-list");
  const rootEntries = await p.locator(".md-entry-row").allTextContents();
  assert.ok(rootEntries.some((text) => text.includes("街拍笔记.md")), "root entry missing");
  assert.ok(rootEntries.some((text) => text.includes("外景")), "directory entry missing");
  assert.equal(rootEntries.some((text) => text.includes(".hidden")), false, "hidden file leaked");
  assert.equal(rootEntries.some((text) => text.includes("湖面.txt")), false, "listing must be one level only");
  await p.locator(".md-entry-row").filter({ hasText: "外景" }).click();
  await p.waitForFunction(() => document.querySelector(".md-browser-path")?.textContent?.includes("外景"));
  await p.locator(".md-entry-row").filter({ hasText: "湖面.txt" }).click();
  await p.waitForSelector(".md-file-view");
  assert.ok((await p.locator(".md-file-excerpt").innerText()).includes("薄雾"));
  assert.match(await p.locator(".md-file-head small").innerText(), /SHA-256 [0-9a-f]{12}/);

  // Manual media/file note persists, original untouched
  await p.getByRole("button", { name: "写素材说明", exact: true }).click();
  await p.waitForSelector(".md-memory-modal");
  await p.fill("#md-memory-input", "外景备注：适合片头薄雾镜头");
  await p.click(".md-memory-actions .md-memory-primary");
  await p.locator(".md-memory-modal").waitFor({ state: "detached" });
  await p.locator(".md-file-note").filter({ hasText: "外景备注：适合片头薄雾镜头" }).waitFor();

  // Read-only organize summary works without mutating originals
  const beforeOrganize = await snapshot(folder);
  await p.getByRole("button", { name: "整理摘要", exact: true }).click();
  await p.waitForSelector(".md-organize");
  const organizeText = await p.locator(".md-organize").innerText();
  assert.ok(organizeText.includes("按主题梳理目录") && organizeText.includes("只读"), organizeText);
  assert.ok(organizeText.includes("外景"), organizeText);
  assert.deepEqual(await snapshot(folder), beforeOrganize, "organize must not mutate originals");
  await p.locator(".md-organize").getByRole("button", { name: "收起摘要", exact: true }).click();
  await p.locator(".md-organize").waitFor({ state: "detached" });

  await p.getByRole("button", { name: "引用到对话", exact: true }).click();
  await p.locator(".story-attachment").filter({ hasText: "湖面.txt" }).waitFor();
  await p.locator(".story-attachment").click();
  await p.locator(".story-attachment").waitFor({ state: "detached" });

  // External replacement surfaces an alert while keeping the note
  await writeFile(join(folder, "外景", "湖面.txt"), "更正公告：清晨的湖面浓雾弥漫。", "utf8");
  await p.click("#tab-workshop");
  await p.waitForSelector("#panel-workshop:not([hidden])");
  await openSources();
  await p.locator(".md-library-alerts").filter({ hasText: "湖面.txt" }).waitFor();
  assert.ok((await p.locator(".md-library-alerts").innerText()).includes("手写说明已保留"));

  // Progressive Wiki with protected manual opinion and deduped source alerts
  await p.getByRole("button", { name: "新建专题", exact: true }).click();
  await p.fill("#wiki-title-input", "雨雾题材");
  const sourceLabel = p.locator(".md-wiki-source-options label").filter({ hasText: "湖面.txt" });
  await sourceLabel.waitFor();
  await sourceLabel.locator('input[type="checkbox"]').check();
  await p.getByRole("button", { name: "保存专题", exact: true }).click();
  await p.waitForSelector(".md-wiki-topic");
  assert.ok((await p.locator('[aria-label="原文依据"]').innerText()).includes("湖面.txt"));
  await p.locator('[aria-label="我的观点"] button').filter({ hasText: "编辑我的观点" }).click();
  await p.waitForSelector(".md-memory-modal");
  await p.fill("#md-memory-input", "我的观点：只写现场经验。");
  await p.click(".md-memory-actions .md-memory-primary");
  await p.locator(".md-memory-modal").waitFor({ state: "detached" });
  await p.locator(".md-wiki-opinion").filter({ hasText: "我的观点：只写现场经验。" }).waitFor();
  assert.ok((await p.locator(".md-wiki-protected").innerText()).includes("作者保留"));

  await writeFile(join(folder, "外景", "湖面.txt"), "第二次更正：晨雾散去，只剩水面反光。", "utf8");
  const refreshButton = p.locator(".md-wiki-topic-head button").filter({ hasText: "核对来源" });
  await refreshButton.click();
  await p.locator(".md-wiki-alerts").filter({ hasText: "来源已更正" }).waitFor();
  assert.equal(await p.locator(".md-wiki-alerts li").count(), 1);
  assert.ok((await p.locator(".md-wiki-opinion").innerText()).includes("我的观点：只写现场经验。"));
  await refreshButton.click();
  await p.getByText("已核对来源，暂无新的更正。", { exact: false }).waitFor();
  assert.equal(await p.locator(".md-wiki-alerts li").count(), 1, "same digest must not duplicate alert");
  await p.getByRole("button", { name: "引用 Wiki", exact: true }).click();
  await p.locator(".story-attachment").filter({ hasText: "雨雾题材" }).waitFor();
  await p.locator(".story-attachment").click();
  await p.locator(".story-attachment").waitFor({ state: "detached" });

  // + picker and @ token-boundary picker attach verifiable references
  await p.getByRole("button", { name: "引用资料", exact: true }).click();
  await p.waitForSelector(".md-ref-picker");
  await p.locator(".md-ref-picker-item").filter({ hasText: "湖面.txt" }).waitFor();
  await p.locator(".md-ref-picker-item").filter({ hasText: "雨雾题材" }).waitFor();
  await p.fill('input[aria-label="搜索资料引用"]', "街拍");
  await p.locator(".md-ref-picker-item").filter({ hasText: "街拍笔记.md" }).click();
  await p.locator(".md-ref-picker").waitFor({ state: "detached" });
  await p.locator(".story-attachment").filter({ hasText: "街拍笔记.md" }).waitFor();
  await p.locator(".story-attachment").click();
  await p.locator(".story-attachment").waitFor({ state: "detached" });

  await prompt.fill("找图 @");
  await p.waitForSelector(".md-ref-picker");
  assert.equal(await prompt.inputValue(), "找图 ", "@ trigger must be stripped at token boundary");
  await p.fill('input[aria-label="搜索资料引用"]', "雨雾");
  await p.locator(".md-ref-picker-item").filter({ hasText: "雨雾题材" }).click();
  await p.locator(".story-attachment").filter({ hasText: "雨雾题材" }).waitFor();

  // Cross-identity isolation: switching accounts clears and blocks stale attachments
  await switchAccount("摄影号");
  await p.locator(".story-attachment").waitFor({ state: "detached" });
  assert.equal(await p.locator(".story-attachment").count(), 0, "account switch must clear active attachment");
  await prompt.fill("");
  await openSources();
  await p.getByText("尚未接入电脑文件夹", { exact: false }).waitFor();
  assert.equal(await p.locator(".md-folder-row").count(), 0);
  assert.equal(await p.locator("#wiki-panel .md-wiki-list li").count(), 0);
  await p.getByRole("button", { name: "引用资料", exact: true }).click();
  await p.locator(".md-ref-picker").waitFor();
  await p.getByText("没有可引用的资料", { exact: false }).waitFor();
  assert.equal(await p.locator(".md-ref-picker-item").count(), 0);
  await p.click('button[aria-label="关闭引用选择器"]');
  await p.locator(".md-ref-picker").waitFor({ state: "detached" });

  // Back to default identity: revoke folder, active attachment and citations vanish, opinion stays
  await switchAccount("默认账号");
  await openSources();
  await p.getByRole("button", { name: "引用资料", exact: true }).click();
  await p.waitForSelector(".md-ref-picker");
  await p.locator(".md-ref-picker-item").filter({ hasText: "湖面.txt" }).click();
  await p.locator(".md-ref-picker").waitFor({ state: "detached" });
  await p.locator(".story-attachment").filter({ hasText: "湖面.txt" }).waitFor();
  await p.locator("#library-folders .md-folder-row").filter({ hasText: "素材库" }).getByRole("button", { name: "撤销授权", exact: true }).click();
  await p.getByText("已撤销《素材库》的授权", { exact: false }).waitFor();
  await p.locator(".story-attachment").waitFor({ state: "detached" });
  assert.equal(await p.locator(".story-attachment").count(), 0, "revoking a folder must clear its active attachment");
  assert.equal(await p.locator(".md-folder-row").count(), 0);
  await p.locator("#wiki-panel .md-wiki-list button").filter({ hasText: "雨雾题材" }).click();
  await p.waitForSelector(".md-wiki-topic");
  assert.equal(await p.locator(".md-wiki-citations li").count(), 0);
  await p.getByText("部分依据不可用，已排除相关引文。", { exact: false }).waitFor();
  assert.ok((await p.locator(".md-wiki-opinion").innerText()).includes("我的观点：只写现场经验。"));
  await p.getByRole("button", { name: "引用资料", exact: true }).click();
  await p.waitForSelector(".md-ref-picker");
  await p.getByText("没有可引用的资料", { exact: false }).waitFor();
  assert.equal(await p.locator(".md-ref-picker-item").filter({ hasText: "雨雾题材" }).count(), 0);
  assert.equal(await p.locator(".md-ref-picker-item").filter({ hasText: "湖面.txt" }).count(), 0);
  assert.equal(await p.locator(".md-ref-picker-item").filter({ hasText: "街拍笔记.md" }).count(), 0);
  await p.click('button[aria-label="关闭引用选择器"]');

  // Historical work citation is flagged when its authorized folder was revoked
  await p.click("#tab-today");
  await p.waitForSelector("#panel-today");
  await p.locator(".work-row").filter({ hasText: "历史引用作品" }).click();
  await p.locator(".work-revoked-citations").filter({ hasText: "引用目录已撤销" }).waitFor();
  const revokedCitation = await p.locator(".work-revoked-citations").innerText();
  assert.ok(revokedCitation.includes("素材库"), revokedCitation);
  assert.deepEqual(await snapshot(workDir), workSnapshot, "historical work must not be mutated");

  // Only the externally corrected file changed; originals never mutated
  const finalSnapshot = await snapshot(folder);
  for (const [key, digest] of Object.entries(originalSnapshot)) {
    if (key === "外景/湖面.txt") continue;
    assert.equal(finalSnapshot[key], digest, `original file mutated: ${key}`);
  }
  assert.equal(Object.keys(finalSnapshot).length, Object.keys(originalSnapshot).length, "folder gained or lost files");
  assert.deepEqual(errors, []);
  console.log("Library/Wiki E2E passed: folders, notes, alerts, Wiki, @/+ picker, isolation and revocation.");
} finally {
  if (!p.isClosed()) await p.screenshot({ path: join(home, "library-end.png") }).catch(() => undefined);
  await app.close().catch(() => undefined);
}
