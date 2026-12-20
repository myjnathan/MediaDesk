import {smokeDisplay,showWorkspace} from "./smoke-display.mjs";
import { _electron as electron } from "playwright-core";
import { mkdtemp, mkdir, realpath, readdir, readFile, writeFile, stat } from "node:fs/promises";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";

const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
const home = await realpath(await mkdtemp(join(tmpdir(), "md-accounts-")));
console.log("Isolated run", home);
const data = join(home, "data"), user = join(home, "profile"), legacy = join(home, "legacy");
await mkdir(data); await mkdir(user); await mkdir(legacy);
const errors = [];

async function launch(extraEnv = {}) {
  const app = await electron.launch({
    args: [resolve("."), "--user-data-dir=" + user, "--disable-background-networking"],
    env: {
      ...smokeDisplay(), HOME: home, TMPDIR: home,
      LANG: process.platform === "linux" ? "C.UTF-8" : "zh_CN.UTF-8",
      MEDIADESK_DATA_DIR: data, MEDIADESK_E2E: "1", MEDIADESK_COMPANION_PORT: "0",
      CREATORHUB_VAULT_PASSPHRASE: "temporary-accounts-fixture", ...extraEnv,
    },
  });
  const page = await app.firstWindow();
  page.setDefaultTimeout(8500);
  await showWorkspace(app, page);
  page.on("pageerror", (error) => errors.push(error.message));
  await page.waitForSelector("#chat-form textarea:enabled");
  await page.waitForSelector("#story-current-account");
  return [app, page];
}

function png(marker) {
  const buffer = Buffer.alloc(64, marker);
  Buffer.from("89504e470d0a1a0a", "hex").copy(buffer);
  buffer.writeUInt32BE(1080, 16);
  buffer.writeUInt32BE(1440, 20);
  return buffer;
}

const WORK_A = "1766000000000-aaaaaa";
const WORK_B = "1766000000001-bbbbbb";
const WORK_BAD = "1766000000002-cccccc";
const fixtures = {};
async function writeWork(id, marker, title, text) {
  const dir = join(legacy, "作品", id);
  await mkdir(join(dir, "中文配音"), { recursive: true });
  const cover = png(marker), page = png(marker + 10);
  await writeFile(join(dir, "01-封面.png"), cover);
  await writeFile(join(dir, "02-图文.png"), page);
  await writeFile(join(dir, "正文.md"), text, "utf8");
  await writeFile(join(dir, "资料来源.txt"), "查询 · 旧库\nhttps://example.org/legacy", "utf8");
  await writeFile(join(dir, "中文配音", "字幕.srt"), "1\n00:00:00,000 --> 00:00:03,000\n旧库字幕\n", "utf8");
  const edition = sha(`${title}\n${text}\n${sha(cover)}\n${sha(page)}`);
  await writeFile(join(dir, "作品.json"), JSON.stringify({ title, files: ["01-封面.png", "02-图文.png"], edition }), "utf8");
  fixtures[id] = { title, edition, cover: sha(cover), text: sha(Buffer.from(text)) };
}
await writeWork(WORK_A, 0x11, "旧库雨天摄影", "旧库第一版正文");
await writeWork(WORK_B, 0x22, "旧库留白构图", "旧库第二版正文");
await mkdir(join(legacy, "作品", WORK_BAD), { recursive: true });
await writeFile(join(legacy, "作品", WORK_BAD, "正文.md"), "缺少作品清单", "utf8");

async function snapshot(root) {
  const out = {};
  async function walk(dir, prefix) {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
      const full = join(dir, entry.name);
      if (entry.isDirectory()) await walk(full, rel);
      else {
        const info = await stat(full);
        out[rel] = [sha(await readFile(full)), info.mtimeMs];
      }
    }
  }
  await walk(root, "");
  return out;
}
const sourceBefore = await snapshot(legacy);

let [app, p] = await launch();
const waitAccount = (name) =>
  p.waitForFunction((value) => document.querySelector("#story-current-account")?.getAttribute("data-current-account") === value, name);
const waitPanelAccount = (name) =>
  p.waitForFunction((value) => document.querySelector("#creator-account-current")?.getAttribute("data-account-current") === value, name);
const ensureSettings = async (tab) => {
  if (!(await p.locator("dialog.md-settings[open]").count())) await p.click('button[aria-label="设置"]');
  await p.waitForSelector("dialog.md-settings[open]");
  await p.locator("dialog.md-settings nav button").filter({ hasText: tab }).click();
};
const closeSettings = async () => {
  await p.keyboard.press("Escape");
  await p.waitForSelector("dialog.md-settings", { state: "hidden" });
};
const openMemory = async () => {
  await p.click('button[aria-label="扩展"]');
  await p.waitForSelector("#extension-tabs");
  await p.click("#btn-ext-tab-memory");
  await p.waitForSelector("#ext-panel-memory");
};
const closeExtensions = async () => {
  await p.click("#btn-extension-close");
  await p.waitForSelector("#extension-center", { state: "detached" });
};
const setAccount = async (name) => {
  await ensureSettings("创作账号");
  await p.locator("#creator-account-list button").filter({ hasText: name }).click();
  await waitPanelAccount(name);
  await closeSettings();
  await waitAccount(name);
};
const addMemory = async (kind, text) => {
  await p.selectOption("#ext-memory-kind", kind);
  await p.fill("#ext-memory-text", text);
  await p.click("#btn-ext-memory-add");
  await p.locator("#ext-memory-list li").filter({ hasText: text }).waitFor();
};
const migrateSource = async (path) => {
  await p.fill('[aria-label="旧库数据目录"]', path);
  await p.getByRole("button", { name: "迁移旧库副本" }).click();
  await p.waitForSelector("[data-migration-status]");
  return p.locator("[data-migration-status]").getAttribute("data-migration-status");
};

try {
  await p.waitForSelector('#story-current-account[data-current-account="默认账号"]');
  await p.click("#story-current-account");
  await p.waitForSelector("dialog.md-settings[open]");
  await p.waitForSelector("#creator-account-panel");
  assert.equal(await p.locator("#creator-account-current").getAttribute("data-account-current"), "默认账号");
  await p.fill('[aria-label="新账号名称"]', "摄影号");
  await p.getByRole("button", { name: "新建并切换" }).click();
  await waitPanelAccount("摄影号");
  await closeSettings();
  await waitAccount("摄影号");

  await openMemory();
  await p.waitForSelector('#ext-memory-account[data-memory-account="摄影号"]');
  await addMemory("profile", "我喜欢短句开头，不要标题党");
  await addMemory("note", "我每周三更新摄影号");
  await closeExtensions();

  await ensureSettings("创作账号");
  await p.fill('[aria-label="新账号名称"]', "知识号");
  await p.getByRole("button", { name: "新建并切换" }).click();
  await waitPanelAccount("知识号");
  await closeSettings();
  await waitAccount("知识号");

  await openMemory();
  await p.waitForSelector('#ext-memory-account[data-memory-account="知识号"]');
  assert.ok(!(await p.locator("#ext-panel-memory").innerText()).includes("短句开头"));
  await addMemory("profile", "我喜欢长句铺陈和完整论证");
  await addMemory("note", "我每周五更新知识号");
  await closeExtensions();

  // Correct one preference on 摄影号, forget one on 知识号.
  await setAccount("摄影号");
  await openMemory();
  await p.waitForSelector('#ext-memory-account[data-memory-account="摄影号"]');
  const profileItem = p.locator("#ext-memory-list li").filter({ hasText: "我喜欢短句开头，不要标题党" });
  const profileId = await profileItem.getAttribute("data-memory-id");
  await profileItem.getByRole("button", { name: "编辑记忆" }).click();
  const editRow = p.locator(`#ext-memory-list li[data-memory-id="${profileId}"]`);
  await editRow.locator('[aria-label="编辑记忆内容"]').fill("我喜欢短句开头和真实细节");
  await editRow.getByRole("button", { name: "保存" }).click();
  await p.locator("#ext-memory-list li").filter({ hasText: "我喜欢短句开头和真实细节" }).waitFor();
  await closeExtensions();

  await setAccount("知识号");
  await openMemory();
  await p.waitForSelector('#ext-memory-account[data-memory-account="知识号"]');
  const noteRow = p.locator("#ext-memory-list li").filter({ hasText: "我每周五更新知识号" });
  await noteRow.getByRole("button", { name: "删除记忆" }).click();
  await noteRow.waitFor({ state: "detached" });
  const knowledgeText = await p.locator("#ext-memory-list").innerText();
  assert.ok(knowledgeText.includes("我喜欢长句铺陈和完整论证"));
  assert.ok(!knowledgeText.includes("短句开头"));
  await closeExtensions();

  const registry = JSON.parse(await readFile(join(data, "creator", "accounts.json"), "utf8"));
  const photoId = registry.accounts.find((row) => row.name === "摄影号").id;
  const knowledgeId = registry.accounts.find((row) => row.name === "知识号").id;
  const photoRaw = await readFile(join(data, "creator", "accounts", photoId, "memory.json"), "utf8");
  const knowledgeRaw = await readFile(join(data, "creator", "accounts", knowledgeId, "memory.json"), "utf8");
  assert.ok(photoRaw.includes("短句开头和真实细节") && !photoRaw.includes("长句铺陈"));
  assert.ok(knowledgeRaw.includes("长句铺陈") && !knowledgeRaw.includes("短句开头") && !knowledgeRaw.includes("每周五"));

  // Legacy library copy migration: success with one recorded failure item.
  await ensureSettings("旧库迁移");
  await p.waitForSelector("#library-migration-panel");
  assert.equal(await migrateSource(legacy), "completed_with_failures");
  const panel = p.locator("[data-migration-status]");
  assert.equal(await panel.locator('[data-migration-summary="works"] strong').innerText(), "2");
  assert.equal(await panel.locator('[data-migration-summary="versions"] strong').innerText(), "2");
  assert.equal(await panel.locator('[data-migration-summary="attachments"] strong').innerText(), "12");
  assert.equal(await panel.locator('[data-migration-summary="failures"] strong').innerText(), "1");
  const failureText = await panel.locator("[data-migration-failure]").innerText();
  assert.ok(failureText.includes(WORK_BAD) && failureText.includes("作品.json"), failureText);
  assert.equal(await panel.locator("[data-migration-work-id]").count(), 2);
  assert.ok((await panel.innerText()).includes("旧库未被修改"));
  const copies = (await readdir(join(data, "迁移副本"))).filter((name) => name.startsWith("mig-"));
  assert.equal(copies.length, 1);
  const report = JSON.parse(await readFile(join(data, "迁移副本", copies[0], "迁移报告.json"), "utf8"));
  assert.equal(report.status, "completed_with_failures");
  assert.equal(report.destination, join(data, "迁移副本", copies[0]));
  assert.deepEqual(report.works.map((work) => work.id).sort(), [WORK_A, WORK_B].sort());
  for (const work of report.works) {
    const expected = fixtures[work.id];
    assert.equal(work.title, expected.title);
    assert.equal(work.version, expected.edition);
    assert.ok(work.files.some((file) => file.path === "01-封面.png" && file.sha256 === expected.cover));
    assert.ok(work.files.some((file) => file.path === "正文.md" && file.sha256 === expected.text));
    const copied = await readFile(join(report.destination, "作品", work.id, "正文.md"), "utf8");
    assert.equal(sha(Buffer.from(copied)), expected.text);
  }
  assert.equal((await readdir(data)).includes("作品"), false);
  assert.deepEqual(await snapshot(legacy), sourceBefore);
  await closeSettings();
  await app.close();

  // Restart: persisted account, switching and isolated memories; then ENOSPC migration.
  [app, p] = await launch({ MEDIADESK_E2E_MIGRATION_ENOSPC: "1" });
  await waitAccount("知识号");
  await openMemory();
  await p.waitForSelector('#ext-memory-account[data-memory-account="知识号"]');
  let list = await p.locator("#ext-memory-list").innerText();
  assert.ok(list.includes("我喜欢长句铺陈和完整论证"), list);
  assert.ok(!list.includes("短句开头") && !list.includes("每周五"), list);
  await closeExtensions();

  await setAccount("摄影号");
  await openMemory();
  await p.waitForSelector('#ext-memory-account[data-memory-account="摄影号"]');
  list = await p.locator("#ext-memory-list").innerText();
  assert.ok(list.includes("我喜欢短句开头和真实细节"), list);
  assert.ok(list.includes("我喜欢短句开头，不要标题党") && list.includes("已过期"), list);
  assert.ok(list.includes("我每周三更新摄影号"), list);
  assert.ok(!list.includes("长句铺陈"), list);
  const currentRead = await p.evaluate(() => window.creatorhub.invoke("creator:tools", { op: "read", accountId: "spoofed-account" }));
  assert.ok(currentRead.ok && currentRead.data.memories.every((row) => !row.text.includes("长句铺陈")));
  await closeExtensions();

  await ensureSettings("旧库迁移");
  assert.equal(await migrateSource(legacy), "failed");
  const failed = p.locator('[data-migration-status="failed"]');
  assert.equal(await failed.locator('[data-migration-summary="works"] strong').innerText(), "0");
  assert.equal(await failed.locator('[data-migration-summary="versions"] strong').innerText(), "0");
  assert.equal(await failed.locator('[data-migration-summary="attachments"] strong').innerText(), "0");
  const failedText = await failed.innerText();
  assert.ok(/磁盘空间不足|ENOSPC/.test(failedText), failedText);
  assert.ok(failedText.includes("旧库未被修改"), failedText);
  const failureEntries = await readdir(join(data, "迁移副本", "失败记录"));
  assert.equal(failureEntries.length, 1);
  const record = JSON.parse(await readFile(join(data, "迁移副本", "失败记录", failureEntries[0]), "utf8"));
  assert.equal(record.status, "failed");
  assert.equal(record.destination, null);
  assert.equal(record.recoverable, true);
  assert.equal(record.sourceUntouched, true);
  assert.equal((await readdir(join(data, "迁移副本"))).filter((name) => name.startsWith("mig-")).length, 1);
  assert.deepEqual(await snapshot(legacy), sourceBefore);
  assert.equal((await readdir(data)).includes("作品"), false);
  await closeSettings();
  assert.deepEqual(errors, []);
  console.log("A07 accounts + legacy copy migration UI flow passed", {
    accounts: ["摄影号", "知识号"], successBatch: copies[0], failureRecord: failureEntries[0],
  });
} catch (error) {
  if (!p.isClosed()) {
    await p.screenshot({ path: join(home, "failure.png") }).catch(() => undefined);
    console.log("Smoke failed", errors, await p.locator("body").innerText().then((text) => text.slice(-600)).catch(() => ""));
  }
  throw error;
} finally {
  await app.close().catch(() => undefined);
}
