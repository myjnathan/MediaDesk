import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, readdir, readFile, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createSmokeHome, invoke, launchSmoke } from "./smoke-app.mjs";

const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
const { home, data, user } = await createSmokeHome("md-accounts-");
console.log("Isolated run", home);
const legacy = join(home, "legacy");
await mkdir(legacy, { recursive: true });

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

let session = await launchSmoke({ home, data, user });
let { app, page, pageErrors, consoleErrors } = session;
const dialog = (title) => page.locator(`.md-dialog[aria-label="${title}"]`);
const avatarDialog = () => dialog("个人信息 · 它了解的我 · 待我处理");
const button = (name) => page.getByRole("button", { name, exact: true }).first();
const toast = (text) => page.locator(".md-toast").filter({ hasText: text }).waitFor();
async function openAvatar() {
  await page.click('button[aria-label="个人信息、它了解的我与待我处理"]');
  await avatarDialog().waitFor();
}
async function closeAvatar() {
  await page.keyboard.press("Escape");
  await avatarDialog().waitFor({ state: "detached" });
}
async function waitCurrent(name) {
  await page.waitForFunction((expected) => {
    const rows = [...document.querySelectorAll('.md-dialog[aria-label="个人信息 · 它了解的我 · 待我处理"] .list-row')];
    return rows.some((row) => row.textContent?.includes(expected) && row.textContent?.includes("当前使用"));
  }, name);
}
async function createAccount(name) {
  await openAvatar();
  await page.fill('input[aria-label="新账号名称"]', name);
  await button("新建并切换").click();
  await toast("已切换创作身份：" + name);
  await waitCurrent(name);
  await closeAvatar();
}
async function switchAccount(name) {
  await openAvatar();
  const row = avatarDialog().locator(".list-row").filter({ hasText: name });
  await row.getByRole("button", { name: "切换", exact: true }).click();
  await waitCurrent(name);
  await closeAvatar();
}
async function openAccountAvatar(name) {
  await openAvatar();
  await waitCurrent(name);
}
async function addMemory(text) {
  await page.fill('input[aria-label="新增记忆"]', text);
  await button("记住").click();
  await toast("已记住到当前创作身份");
  await avatarDialog().locator(".list-row").filter({ hasText: text }).waitFor();
}
async function openMigration() {
  await page.click('button[aria-label="设置"]');
  await dialog("设置").waitFor();
  await page.locator(".md-dialog button.drawer-row").filter({ hasText: "资料迁移" }).click();
  const migration = dialog("资料迁移");
  await migration.waitFor();
  return migration;
}
async function migrateSource(path) {
  const migration = await openMigration();
  await migration.getByRole("textbox", { name: "旧库数据目录" }).fill(path);
  await migration.getByRole("button", { name: "开始迁移", exact: true }).click();
  await migration.locator("[data-migration-status]").waitFor();
  return { migration, status: await migration.locator("[data-migration-status]").getAttribute("data-migration-status") };
}

try {
  await openAvatar();
  await waitCurrent("默认账号");
  await closeAvatar();
  await createAccount("摄影号");
  await openAccountAvatar("摄影号");
  await addMemory("我喜欢短句开头，不要标题党");
  await addMemory("我每周三更新摄影号");
  await closeAvatar();

  await createAccount("知识号");
  await openAccountAvatar("知识号");
  await page.waitForFunction(() => !document.querySelector('.md-dialog[aria-label="个人信息 · 它了解的我 · 待我处理"]')?.textContent?.includes("短句开头"));
  await addMemory("我喜欢长句铺陈和完整论证");
  await addMemory("我每周五更新知识号");
  await closeAvatar();

  await switchAccount("摄影号");
  await openAccountAvatar("摄影号");
  await page.waitForFunction(() => {
    const text = document.querySelector('.md-dialog[aria-label="个人信息 · 它了解的我 · 待我处理"]')?.textContent ?? "";
    return text.includes("我喜欢短句开头，不要标题党") && text.includes("我每周三更新摄影号") && !text.includes("长句铺陈");
  });
  await closeAvatar();

  await switchAccount("知识号");
  await openAccountAvatar("知识号");
  await page.waitForFunction(() => {
    const text = document.querySelector('.md-dialog[aria-label="个人信息 · 它了解的我 · 待我处理"]')?.textContent ?? "";
    return text.includes("我喜欢长句铺陈和完整论证") && !text.includes("短句开头");
  });
  const noteRow = avatarDialog().locator(".list-row").filter({ hasText: "我每周五更新知识号" });
  await noteRow.getByRole("button", { name: "遗忘", exact: true }).click();
  await toast("已遗忘该条记忆");
  await noteRow.waitFor({ state: "detached" });
  await closeAvatar();

  const registry = JSON.parse(await readFile(join(data, "creator", "accounts.json"), "utf8"));
  const photoId = registry.accounts.find((row) => row.name === "摄影号").id;
  const knowledgeId = registry.accounts.find((row) => row.name === "知识号").id;
  const photoRaw = await readFile(join(data, "creator", "accounts", photoId, "memory.json"), "utf8");
  const knowledgeRaw = await readFile(join(data, "creator", "accounts", knowledgeId, "memory.json"), "utf8");
  assert.ok(photoRaw.includes("短句开头") && !photoRaw.includes("长句铺陈"));
  assert.ok(knowledgeRaw.includes("长句铺陈") && !knowledgeRaw.includes("短句开头") && !knowledgeRaw.includes("每周五"));

  const migrated = await migrateSource(legacy);
  assert.equal(migrated.status, "completed_with_failures");
  const panel = migrated.migration.locator("[data-migration-status]");
  const panelText = await panel.innerText();
  assert.ok(panelText.includes("作品 2 · 版本 2 · 附件 12 · 失败 1"), panelText);
  assert.ok(panelText.includes(WORK_BAD) && panelText.includes("作品.json"), panelText);
  assert.ok(panelText.includes("旧库未被修改"), panelText);
  assert.equal(await panel.locator("b .badge, .badge").count() > 0, true);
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
  assert.deepEqual(await readdir(join(data, "作品")).catch(() => []), [], "migration must not copy into the formal works library");
  assert.deepEqual(await snapshot(legacy), sourceBefore);
  await page.keyboard.press("Escape");
  await dialog("资料迁移").waitFor({ state: "detached" });
  assert.deepEqual(pageErrors, []);
  await app.close();

  session = await launchSmoke({ home, data, user, extraEnv: { MEDIADESK_E2E_MIGRATION_ENOSPC: "1" } });
  ({ app, page, pageErrors, consoleErrors } = session);

  await openAccountAvatar("知识号");
  await page.waitForFunction(() => {
    const text = document.querySelector('.md-dialog[aria-label="个人信息 · 它了解的我 · 待我处理"]')?.textContent ?? "";
    return text.includes("我喜欢长句铺陈和完整论证") && !text.includes("短句开头") && !text.includes("每周五");
  });
  await closeAvatar();
  await switchAccount("摄影号");
  await openAccountAvatar("摄影号");
  await page.waitForFunction(() => {
    const text = document.querySelector('.md-dialog[aria-label="个人信息 · 它了解的我 · 待我处理"]')?.textContent ?? "";
    return text.includes("短句开头") && text.includes("每周三") && !text.includes("长句铺陈");
  });
  const currentRead = await invoke(page, "creator:tools", { op: "read", accountId: "spoofed-account" });
  assert.ok(currentRead.ok && currentRead.data.memories.every((row) => !row.text.includes("长句铺陈")));
  await closeAvatar();

  const failedMigration = await migrateSource(legacy);
  assert.equal(failedMigration.status, "failed");
  const failed = failedMigration.migration.locator('[data-migration-status="failed"]');
  const failedText = await failed.innerText();
  assert.match(failedText, /磁盘空间不足|ENOSPC/);
  assert.ok(failedText.includes("旧库未被修改"), failedText);
  assert.ok(failedText.includes("作品 0 · 版本 0 · 附件 0 · 失败 2"), failedText);
  const failureEntries = await readdir(join(data, "迁移副本", "失败记录"));
  assert.equal(failureEntries.length, 1);
  const record = JSON.parse(await readFile(join(data, "迁移副本", "失败记录", failureEntries[0]), "utf8"));
  assert.equal(record.status, "failed");
  assert.equal(record.destination, null);
  assert.equal(record.recoverable, true);
  assert.equal(record.sourceUntouched, true);
  assert.equal((await readdir(join(data, "迁移副本"))).filter((name) => name.startsWith("mig-")).length, 1);
  assert.deepEqual(await snapshot(legacy), sourceBefore);
  assert.deepEqual(await readdir(join(data, "作品")).catch(() => []), [], "migration must not copy into the formal works library");
  await page.keyboard.press("Escape");
  await dialog("资料迁移").waitFor({ state: "detached" });
  assert.deepEqual(pageErrors, []);
  assert.deepEqual(consoleErrors, []);
  console.log("Clean-slate accounts + legacy copy migration UI flow passed", {
    accounts: ["摄影号", "知识号"], successBatch: copies[0], failureRecord: failureEntries[0],
  });
} catch (error) {
  if (page && !page.isClosed()) {
    await page.screenshot({ path: join(home, "failure.png") }).catch(() => undefined);
    console.log("Smoke failed", await page.locator("body").innerText().then((text) => text.slice(-800)).catch(() => ""));
  }
  throw error;
} finally {
  await app.close().catch(() => undefined);
}
