// U05 clean-slate acceptance: library/Wiki isolation, bilingual CN/X delivery,
// A07 identity reset, legacy read-only works and background delegates.
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { createServer } from "node:http";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { createSmokeHome, invoke, launchSmoke, resizeWindow, assertNoOverflow } from "./smoke-app.mjs";

const { home, data, user } = await createSmokeHome("md-u05-");
console.log("Isolated run", home);
const folder = join(home, "素材库");
await mkdir(join(folder, "外景"), { recursive: true });
await writeFile(join(folder, "街拍笔记.md"), "# 街拍笔记\n雨天的街角有反光，适合练习三分构图。\n", "utf8");
await writeFile(join(folder, "外景", "湖面.txt"), "清晨的湖面有薄雾。", "utf8");
await writeFile(join(folder, ".hidden"), "hidden", "utf8");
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
const folderBefore = await snapshot(folder), workBefore = await snapshot(workDir);
const pages = JSON.parse(await readFile(resolve("tests/fixtures/factory/holdout/response.txt"), "utf8"));
const XHS = {
  title: "雨天手机摄影避坑",
  body: "雨停后先找侧光，让人物与背景分开。手机放低一点，保持地平线水平。最后擦干镜头再按快门。",
  tags: ["摄影", "手机摄影", "雨天"], pages,
};
const X_TEXT = "Three framing habits for rain photos: find side light, lower the camera, and wipe the lens before you shoot.";
const chatPaths = [];
let delegateMode = false, holdDelegate = false, delegateRequests = 0;
const delegateWaiters = [];
const releaseWaiters = [];
function markDelegate() { delegateRequests++; for (const wake of delegateWaiters.splice(0)) wake(); }
async function waitDelegate(after) { while (delegateRequests <= after) await new Promise((wake) => delegateWaiters.push(wake)); }
function releaseDelegates() { holdDelegate = false; for (const wake of releaseWaiters.splice(0)) wake(); }
const llmServer = createServer((request, response) => {
  let body = "";
  request.on("data", (chunk) => { body += chunk; });
  request.on("end", async () => {
    chatPaths.push(request.url ?? "");
    let parsed = {};
    try { parsed = JSON.parse(body); } catch { parsed = {}; }
    const messages = Array.isArray(parsed.messages) ? parsed.messages : [];
    const hasTools = Array.isArray(parsed.tools) && parsed.tools.length > 0;
    const hasToolResult = messages.some((message) => message.role === "tool");
    let message;
    if (hasTools && !hasToolResult) {
      message = { role: "assistant", content: null, tool_calls: [{ id: "call_1", type: "function", function: { name: "research", arguments: JSON.stringify({ query: "雨天手机摄影" }) } }] };
    } else if (hasTools && hasToolResult) {
      message = { role: "assistant", content: JSON.stringify(XHS) };
    } else if (delegateMode) {
      markDelegate();
      if (holdDelegate) await new Promise((done) => {
        let settled = false;
        const finish = () => { if (settled) return; settled = true; clearTimeout(timer); done(); };
        const timer = setTimeout(finish, 10_000);
        timer.unref?.();
        releaseWaiters.push(finish);
        response.once("close", finish);
      });
      message = { role: "assistant", content: "本地候选摘要：依据授权资料整理雨天手机摄影的三个机位与避坑动作。" };
    } else {
      message = { role: "assistant", content: JSON.stringify({ text: X_TEXT, posts: [X_TEXT] }) };
    }
    if (response.writableEnded || response.destroyed) return;
    response.writeHead(200, { "content-type": "application/json" });
    response.end(JSON.stringify({ choices: [{ message }] }));
  });
});
await new Promise((done) => llmServer.listen(0, "127.0.0.1", done));
const llmPort = llmServer.address().port;

const { app, page, pageErrors, consoleErrors } = await launchSmoke({ home, data, user });
const dialog = (title) => page.locator(`.md-dialog[aria-label="${title}"]`);
const button = (name) => page.getByRole("button", { name, exact: true });
const works = (payload) => invoke(page, "studio:works", payload);
const toast = (text) => page.locator(".md-toast").filter({ hasText: text }).waitFor();
async function nav(name) { await page.locator(".md-nav button").filter({ hasText: name }).click(); }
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
  await page.waitForSelector(".emptyWork");
  assert.deepEqual(await page.locator(".md-nav button").allTextContents(), ["创作", "资料", "作品", "任务"]);
  await page.locator('textarea[aria-label="对话输入"]').fill("跨页面保留的草稿");
  await nav("资料");
  await page.waitForSelector(".archive-shell");
  assert.equal(await page.locator('textarea[aria-label="对话输入"]').inputValue(), "跨页面保留的草稿");
  await resizeWindow(app, page, 390, 844);
  await assertNoOverflow(page, "u05 narrow");
  await resizeWindow(app, page, 1280, 840);

  // Read-only folder, progressive Wiki, notes, source correction and revocation.
  await page.locator(".archive-rail button").filter({ hasText: "接入文件夹" }).click();
  await dialog("接入文件夹").waitFor();
  await dialog("接入文件夹").getByRole("textbox", { name: "文件夹路径" }).fill(folder);
  await dialog("接入文件夹").getByRole("button", { name: "接入", exact: true }).click();
  await dialog("接入文件夹").waitFor({ state: "detached" });
  await page.locator(".archive-item").filter({ hasText: "素材库" }).or(page.locator(".archive-rail button").filter({ hasText: "素材库" })).first().waitFor();
  assert.deepEqual(await snapshot(folder), folderBefore, "read-only attach must not modify originals");
  await page.locator(".archive-rail button.current").waitFor();
  await page.locator(".archive-item").filter({ hasText: "街拍笔记.md" }).waitFor();
  assert.ok(await page.locator(".archive-item").filter({ hasText: "外景" }).count() === 1);
  assert.equal(await page.locator(".archive-item").filter({ hasText: ".hidden" }).count(), 0);
  assert.equal(await page.locator(".archive-item").filter({ hasText: "湖面.txt" }).count(), 0, "browse must stay one level");
  await page.locator(".archive-item").filter({ hasText: "外景" }).click();
  await page.locator(".archive-crumbs").filter({ hasText: "外景" }).waitFor();
  await page.locator(".archive-item").filter({ hasText: "湖面.txt" }).click();
  await page.locator(".archive-sheet h1").filter({ hasText: "湖面.txt" }).waitFor();
  assert.ok((await page.locator(".archive-sheet .prose").innerText()).includes("薄雾"));
  await page.locator(".archive-note-field textarea").fill("外景备注：适合片头薄雾镜头");
  await button("保存说明").click();
  await toast("已保存手动说明");
  await button("引用到对话").click();
  await page.locator(".md-ref-chip").filter({ hasText: "湖面.txt" }).waitFor();
  await nav("资料");
  await page.locator(".archive-rail button").filter({ hasText: "专题 Wiki" }).click();
  await button("建专题").click();
  await page.locator(".archive-wiki-create input.text-input").fill("雨雾题材");
  await page.locator(".archive-wiki-create textarea").fill("初次观点");
  await page.locator(".archive-evidence").filter({ hasText: "湖面.txt" }).locator('input[type="checkbox"]').check();
  await button("保存专题").click();
  await page.locator(".archive-sheet h1").filter({ hasText: "雨雾题材" }).waitFor();
  assert.ok((await page.locator(".archive-sheet").innerText()).includes("湖面.txt"));
  await writeFile(join(folder, "外景", "湖面.txt"), "更正公告：清晨的湖面浓雾弥漫。", "utf8");
  await button("核对来源").click();
  await toast("新增 1 处来源更正");
  await page.locator(".archive-sheet .notice").filter({ hasText: "来源已更正" }).waitFor();
  await button("核对来源").click();
  await toast("来源无新增变化");
  await page.locator(".archive-sheet .archive-note-field textarea").fill("我的观点：只写现场经验。");
  await button("保存观点").click();
  await toast("已保存我的观点");

  await switchAccount("摄影号", true);
  assert.equal(await page.locator(".md-ref-chip").count(), 0, "account switch must clear references");
  await nav("资料");
  await page.locator(".archive-rail").getByText("尚未接入文件夹").waitFor();
  assert.equal(await page.locator(".archive-item").filter({ hasText: "雨雾题材" }).count(), 0);
  assert.deepEqual((await invoke(page, "creator:library", { op: "state" })).data.folders, []);
  await switchAccount("默认账号");
  await nav("资料");
  await page.waitForFunction(() => [...document.querySelectorAll(".archive-rail button")].some((item) => item.textContent?.includes("素材库")));
  await page.locator(".archive-rail button").filter({ hasText: "来源与授权" }).click();
  await page.locator(".archive-answer-item").filter({ hasText: "素材库" }).click();
  await button("撤销授权").click();
  await toast("已撤销文件夹授权");
  await page.locator(".archive-sheet").getByText("已授权 0 个文件夹").waitFor();
  await page.locator(".archive-rail button").filter({ hasText: "专题 Wiki" }).click();
  await page.locator(".archive-item").filter({ hasText: "雨雾题材" }).click();
  await page.locator(".archive-sheet h1").filter({ hasText: "雨雾题材" }).waitFor();
  assert.match(await page.locator(".archive-sheet").innerText(), /已排除 1 份因撤销授权或不可用的来源/);
  assert.ok((await page.locator(".archive-sheet textarea").inputValue()).includes("我的观点：只写现场经验。"));

  await nav("作品");
  const legacyRow = page.locator(".work-row").filter({ hasText: "历史引用作品" });
  await legacyRow.waitFor();
  await legacyRow.locator(".work-row-main").click();
  const detail = dialog("作品详情");
  await detail.waitFor();
  await detail.getByText("历史单语作品（只读）", { exact: false }).waitFor();
  assert.ok((await detail.innerText()).includes("历史作品正文：引用湖面薄雾资料。"));
  assert.equal(await detail.getByRole("button", { name: /进入创作编辑/ }).isDisabled(), true);
  await detail.getByRole("button", { name: "关闭", exact: true }).last().click();
  await detail.waitFor({ state: "detached" });
  assert.deepEqual(await snapshot(workDir), workBefore, "historical work must remain untouched");

  // Bilingual generation, approval, local handoff, video toggles and A07 reset.
  const configured = await invoke(page, "llm:set-config", { model: "u05-fixture", apiKey: "fixture-local-key", baseUrl: "http://127.0.0.1:" + llmPort + "/v1" });
  assert.ok(configured.ok, JSON.stringify(configured));
  await nav("创作");
  const prompt = page.locator('textarea[aria-label="对话输入"]');
  await prompt.fill("用这份提纲做小红书中文四页和英文 X 纯文字版本");
  await prompt.press("Enter");
  await page.waitForSelector(".workspace .stage-xhs .paper img", { timeout: 30000 });
  const list = await works({ op: "bilingual-list" });
  assert.ok(list.ok && list.data.length === 1, JSON.stringify(list));
  const docId = list.data[0].id;
  const load = async () => (await works({ op: "bilingual-load", id: docId })).data;
  await page.locator(".tabs [role=tab]").filter({ hasText: "X 英文" }).click();
  await page.waitForSelector(".stage-x .wordView");
  assert.equal(await page.locator(".stage-x img").count(), 0);
  await button("审核当前版本").click();
  await button("确认此版").click();
  await page.locator(".tabs [role=tab]").filter({ hasText: "小红书" }).click();
  await button("审核").click();
  await button("确认此版").click();
  let doc = await load();
  assert.equal(doc.x.approval, "approved");
  assert.equal(doc.xhs.approval, "approved");
  await page.locator(".tabs [role=tab]").filter({ hasText: "本地分发" }).click();
  await page.waitForSelector(".stage-delivery .deliveryView");
  const beforeHandoff = chatPaths.length;
  await button("核对并记录本地交接").click();
  await page.locator(".stage-delivery .deliveryResults").waitFor();
  const status = await works({ op: "bilingual-deliver", id: docId, action: "status" });
  assert.equal(status.data.journal.targets["xiaohongshu-cn"].state, "done");
  assert.equal(status.data.journal.targets["x-en"].state, "done");
  assert.equal(chatPaths.length, beforeHandoff, "handoff must not call external services");
  await page.locator(".tabs [role=tab]").filter({ hasText: "代码短片" }).click();
  await button("平台遮罩").click();
  await page.waitForSelector(".stage-video .mask .safe");
  await button("隐藏遮罩").click();
  assert.equal(await page.locator(".stage-video .mask").count(), 0);
  assert.equal(await button("静音预览").getAttribute("aria-pressed"), "true");
  await button("静音预览").click();
  assert.equal(await button("取消静音").getAttribute("aria-pressed"), "false");

  await switchAccount("摄影号");
  assert.equal(await page.locator(".workspace .paper img").count(), 0, "account switch must clear open work");
  assert.equal((await works({ op: "bilingual-list" })).data.length, 0);
  await switchAccount("默认账号");
  await page.waitForSelector(".savedList button");
  await page.locator(".savedList button").filter({ hasText: "雨天手机摄影避坑" }).click();
  await page.waitForSelector(".workspace .stage-xhs .paper img");

  // Tasks: reminders, delegate pause/resume and revocation through UI.
  const settings = await invoke(page, "creator:tools", { op: "settings", searchMode: "off" });
  assert.ok(settings.ok, JSON.stringify(settings));
  delegateMode = true;
  holdDelegate = true;
  await nav("任务");
  await page.waitForSelector(".task-form");
  const reminderForm = page.locator("form.task-form").filter({ hasText: "提醒标题" });
  const recent = new Date(Date.now() - 60_000);
  const pad = (value) => String(value).padStart(2, "0");
  const localTime = `${recent.getFullYear()}-${pad(recent.getMonth() + 1)}-${pad(recent.getDate())}T${pad(recent.getHours())}:${pad(recent.getMinutes())}`;
  await reminderForm.getByRole("textbox", { name: "提醒标题" }).fill("雨雾题材提醒");
  await reminderForm.locator('input[type="datetime-local"]').fill(localTime);
  await button("新建提醒").click();
  const reminderRow = page.locator(".task-row").filter({ hasText: "雨雾题材提醒" });
  await reminderRow.waitFor();
  await reminderRow.getByRole("button", { name: "完成", exact: true }).click();
  await toast("已标记本地提醒为完成");
  await page.waitForFunction(() => [...document.querySelectorAll(".task-row")]
    .some((row) => row.textContent?.includes("雨雾题材提醒") && row.textContent?.includes("已完成")));

  const delegateForm = page.locator("form.task-form").filter({ hasText: "委托主题" });
  await delegateForm.getByRole("textbox", { name: "委托主题" }).fill("雨雾后台委托");
  let seen = delegateRequests;
  await delegateForm.getByRole("button", { name: "创建委托", exact: true }).click();
  await waitDelegate(seen);
  const delegateRow = page.locator(".task-row").filter({ hasText: "雨雾后台委托" });
  await delegateRow.waitFor();
  await delegateRow.getByRole("button", { name: "暂停", exact: true }).click();
  await page.waitForFunction(() => [...document.querySelectorAll(".task-row")]
    .some((row) => row.textContent?.includes("雨雾后台委托") && row.textContent?.includes("已暂停")));
  releaseDelegates();
  await delegateRow.getByRole("button", { name: "继续", exact: true }).click();
  const deadline = Date.now() + 15000;
  let completed = false;
  while (Date.now() < deadline) {
    const live = await invoke(page, "schedule:local", { op: "delegate-list" });
    if (live.ok && live.data.some((row) => row.draftId === "雨雾后台委托" && row.status === "completed")) {
      completed = true;
      break;
    }
    await new Promise((done) => setTimeout(done, 200));
  }
  assert.equal(completed, true, "delegate must complete after resume");
  await nav("创作");
  await nav("任务");
  await page.waitForSelector(".task-row");
  await page.waitForFunction(() => [...document.querySelectorAll(".task-row")]
    .some((row) => row.textContent?.includes("雨雾后台委托") && row.textContent?.includes("已完成")), null, { timeout: 15000 });
  assert.match(await page.locator(".task-row").filter({ hasText: "雨雾后台委托" }).innerText(), /候选/);
  const delegateForm2 = page.locator("form.task-form").filter({ hasText: "委托主题" });

  holdDelegate = true;
  seen = delegateRequests;
  await delegateForm2.getByRole("textbox", { name: "委托主题" }).fill("雨雾撤权委托");
  await delegateForm2.getByRole("button", { name: "创建委托", exact: true }).click();
  await waitDelegate(seen);
  const revokeRow = page.locator(".task-row").filter({ hasText: "雨雾撤权委托" });
  await revokeRow.waitFor();
  await revokeRow.getByRole("button", { name: "撤权", exact: true }).click();
  await toast("已撤销后台委托");
  await page.waitForFunction(() => [...document.querySelectorAll(".task-row")]
    .some((row) => row.textContent?.includes("雨雾撤权委托") && row.textContent?.includes("已撤权")));
  assert.equal(await revokeRow.getByRole("button", { name: "继续", exact: true }).count(), 0);
  assert.equal(await revokeRow.getByRole("button", { name: "撤权", exact: true }).count(), 0);
  releaseDelegates();

  const finalFolder = await snapshot(folder);
  for (const [key, digest] of Object.entries(folderBefore)) {
    if (key === "外景/湖面.txt") continue;
    assert.equal(finalFolder[key], digest, `original file mutated: ${key}`);
  }
  assert.equal(Object.keys(finalFolder).length, Object.keys(folderBefore).length);
  assert.deepEqual(pageErrors, []);
  assert.deepEqual(consoleErrors, []);
  console.log("U05 clean-slate acceptance passed: library/Wiki/notes/revoke, legacy read-only, bilingual approval/handoff, video toggles, A07 reset, reminders and delegates.");
} finally {
  releaseDelegates();
  if (!page.isClosed()) await page.screenshot({ path: join(home, "u05-end.png") }).catch(() => undefined);
  await app.close().catch(() => undefined);
  llmServer.close();
}
