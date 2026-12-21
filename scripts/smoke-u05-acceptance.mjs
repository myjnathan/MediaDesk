// U05 independent acceptance journey: clean workbench, library/Wiki identity
// isolation, bilingual CN/X + local handoff copy fallback, video toggles,
// simulated multi-target delivery and background delegates.
// Runs against the dev build or MEDIADESK_PACKAGED_BIN for packaged checks.
import { smokeDisplay, showWorkspace } from "./smoke-display.mjs";
import { _electron as electron } from "playwright-core";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { createServer } from "node:http";
import { mkdtemp, mkdir, readdir, readFile, realpath, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
const home = await realpath(await mkdtemp(join(tmpdir(), "md-u05-"))); console.log("Isolated run", home);
const data = join(home, "data"), user = join(home, "profile"), folder = join(home, "素材库");
await mkdir(data, { recursive: true });
await mkdir(user, { recursive: true });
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
  tags: ["摄影", "手机摄影", "雨天"],
  pages,
};
const X_TEXT = "Three framing habits for rain photos: find side light, lower the camera, and wipe the lens before you shoot.";
const updatedX = "Updated English framing post: lower the camera, find side light, wipe the lens before shooting.";
const chatPaths = [];
let delegateMode = false, holdDelegate = false, delegateRequests = 0;
const delegateWaiters = [];
function markDelegateRequest() {
  delegateRequests++;
  for (const wake of delegateWaiters.splice(0)) wake();
}
async function waitDelegateRequest(after) {
  while (delegateRequests <= after) await new Promise((wake) => delegateWaiters.push(wake));
}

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
      markDelegateRequest();
      if (holdDelegate) await new Promise((done) => {
        let settled = false;
        const finish = () => { if (settled) return; settled = true; clearTimeout(timer); done(); };
        const timer = setTimeout(finish, 10_000);
        timer.unref?.();
        response.once("close", finish);
        request.socket?.once("close", finish);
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
    CREATORHUB_VAULT_PASSPHRASE: "temporary-u05-fixture",
  },
});
const p = await app.firstWindow();
p.setDefaultTimeout(15000);
await showWorkspace(app, p);
const pageErrors = [], consoleErrors = [];
p.on("pageerror", (error) => pageErrors.push(error.message));
p.on("console", (message) => { if (message.type() === "error") consoleErrors.push(message.text()); });
const prompt = p.locator("#chat-form textarea");
const button = (name) => p.getByRole("button", { name, exact: true });
const invoke = (channel, payload = {}) => p.evaluate(([name, arg]) => window.creatorhub.invoke(name, arg), [channel, payload]);
const works = (payload) => invoke("studio:works", payload);
const waitText = (selector, text) => p.waitForFunction(
  ([sel, value]) => (document.querySelector(sel)?.textContent ?? "").includes(value), [selector, text],
);
async function resize(width, height) {
  await app.evaluate(({ BrowserWindow }, size) => {
    const win = BrowserWindow.getAllWindows()[0];
    win.setMinimumSize(320, 480); win.setContentSize(size.width, size.height);
  }, { width, height });
  await p.waitForFunction((target) => Math.abs(innerWidth - target) <= 4, width);
}
async function noOverflow(label) {
  const dims = await p.evaluate(() => ({ doc: document.documentElement.scrollWidth, body: document.body.scrollWidth, inner: innerWidth }));
  assert.ok(dims.doc <= dims.inner + 1 && dims.body <= dims.inner + 1, `${label} overflow ${JSON.stringify(dims)}`);
}
async function openSources() { await p.click("#tab-sources"); await p.waitForSelector("#panel-sources"); await p.waitForSelector("#library-folders"); }
async function closeAvatar() { await p.keyboard.press("Escape"); await p.locator(".md-avatar-menu").waitFor({ state: "detached" }); }
async function switchAccount(name) {
  await p.click("#studio-avatar");
  await p.locator(".md-avatar-menu").waitFor();
  await p.locator(".md-avatar-menu").getByRole("button", { name: "身份切换", exact: true }).click();
  await p.waitForSelector("#creator-account-panel");
  const existing = p.locator("#creator-account-list button").filter({ hasText: name });
  if (await existing.count()) await existing.first().click();
  else { await p.fill('input[aria-label="新账号名称"]', name); await button("新建并切换").click(); }
  await p.waitForFunction((expected) => document.querySelector("#creator-account-current")?.textContent?.includes(expected), name);
  await closeAvatar();
}
try {
  // 1. Clean empty-canvas launch, four-nav context preservation, 390px layout
  await p.waitForSelector("#chat-form textarea:enabled");
  assert.deepEqual(await p.locator("#workspace-tabs .liquid-glass-tab .tab-label").allTextContents(), ["创作", "资料", "作品", "任务"]);
  assert.equal(await p.locator(".md-empty").count(), 1);
  assert.equal(await p.locator(".story-board img").count(), 0, "blank launch must not preload example artwork");
  assert.equal(await p.locator(".story-strip img").count(), 0);
  await prompt.fill("跨标签保留的草稿");
  for (const [tab, panel] of [["#tab-sources", "#panel-sources"], ["#tab-today", "#panel-today"], ["#tab-schedule", "#panel-schedule"]]) {
    await p.click(tab);
    await p.waitForSelector(panel);
    assert.equal(await p.locator(".studio-conversation").isVisible(), true);
    assert.equal(await prompt.inputValue(), "跨标签保留的草稿");
  }
  await p.click("#tab-workshop");
  await p.waitForSelector("#panel-workshop:not([hidden])");
  assert.equal(await prompt.inputValue(), "跨标签保留的草稿");
  await resize(390, 844);
  await noOverflow("u05 narrow");
  await resize(1280, 840);

  // 2. Read-only folder, progressive Wiki, @ reference, identity isolation, revoke
  await openSources();
  await p.fill('input[aria-label="授权文件夹路径"]', folder);
  await p.click('.md-folder-attach button[type="submit"]');
  await p.locator("#library-folders .md-folder-row").filter({ hasText: "素材库" }).waitFor();
  assert.deepEqual(await snapshot(folder), folderBefore, "read-only attach must not modify originals");
  await p.locator("#library-folders .md-folder-row").filter({ hasText: "素材库" }).getByRole("button", { name: "打开", exact: true }).click();
  await p.waitForSelector(".md-entry-list");
  const rootEntries = await p.locator(".md-entry-row").allTextContents();
  assert.ok(rootEntries.some((text) => text.includes("街拍笔记.md")));
  assert.ok(rootEntries.some((text) => text.includes("外景")));
  assert.equal(rootEntries.some((text) => text.includes(".hidden")), false);
  assert.equal(rootEntries.some((text) => text.includes("湖面.txt")), false, "browse must stay one level");
  await p.locator(".md-entry-row").filter({ hasText: "外景" }).click();
  await p.waitForFunction(() => document.querySelector(".md-browser-path")?.textContent?.includes("外景"));
  await p.locator(".md-entry-row").filter({ hasText: "湖面.txt" }).click();
  await p.waitForSelector(".md-file-view");
  assert.ok((await p.locator(".md-file-excerpt").innerText()).includes("薄雾"));
  await button("新建专题").click();
  await p.fill("#wiki-title-input", "雨雾题材");
  const sourceLabel = p.locator(".md-wiki-source-options label").filter({ hasText: "湖面.txt" });
  await sourceLabel.waitFor();
  await sourceLabel.locator('input[type="checkbox"]').check();
  await button("保存专题").click();
  await p.waitForSelector(".md-wiki-topic");
  await p.locator('[aria-label="我的观点"] button').filter({ hasText: "编辑我的观点" }).click();
  await p.waitForSelector(".md-memory-modal");
  await p.fill("#md-memory-input", "我的观点：只写现场经验。");
  await p.click(".md-memory-actions .md-memory-primary");
  await p.locator(".md-memory-modal").waitFor({ state: "detached" });
  await p.locator(".md-wiki-opinion").filter({ hasText: "我的观点：只写现场经验。" }).waitFor();
  assert.ok((await p.locator(".md-wiki-protected").innerText()).includes("作者保留"));
  await prompt.fill("找图 @");
  await p.waitForSelector(".md-ref-picker");
  assert.equal(await prompt.inputValue(), "找图 ");
  await p.fill('input[aria-label="搜索资料引用"]', "雨雾");
  await p.locator(".md-ref-picker-item").filter({ hasText: "雨雾题材" }).click();
  await p.locator(".story-attachment").filter({ hasText: "雨雾题材" }).waitFor();
  await switchAccount("摄影号");
  await p.locator(".story-attachment").waitFor({ state: "detached" });
  assert.equal(await p.locator(".story-attachment").count(), 0, "account switch must clear attachments");
  await openSources();
  await p.getByText("尚未接入电脑文件夹", { exact: false }).waitFor();
  assert.equal(await p.locator(".md-folder-row").count(), 0);
  assert.equal(await p.locator("#wiki-panel .md-wiki-list li").count(), 0);
  await button("引用资料").click();
  await p.locator(".md-ref-picker").waitFor();
  await p.getByText("没有可引用的资料", { exact: false }).waitFor();
  assert.equal(await p.locator(".md-ref-picker-item").count(), 0);
  await p.click('button[aria-label="关闭引用选择器"]');
  await p.locator(".md-ref-picker").waitFor({ state: "detached" });
  await switchAccount("默认账号");
  await openSources();
  await button("引用资料").click();
  await p.waitForSelector(".md-ref-picker");
  await p.locator(".md-ref-picker-item").filter({ hasText: "湖面.txt" }).click();
  await p.locator(".md-ref-picker").waitFor({ state: "detached" });
  await p.locator(".story-attachment").filter({ hasText: "湖面.txt" }).waitFor();
  await p.locator("#library-folders .md-folder-row").filter({ hasText: "素材库" }).getByRole("button", { name: "撤销授权", exact: true }).click();
  await p.getByText("已撤销《素材库》的授权", { exact: false }).waitFor();
  await p.locator(".story-attachment").waitFor({ state: "detached" });
  assert.equal(await p.locator(".story-attachment").count(), 0, "revoking a folder must clear active attachments");
  assert.equal(await p.locator(".md-folder-row").count(), 0);
  await p.locator("#wiki-panel .md-wiki-list button").filter({ hasText: "雨雾题材" }).click();
  await p.waitForSelector(".md-wiki-topic");
  assert.equal(await p.locator(".md-wiki-citations li").count(), 0);
  assert.ok((await p.locator(".md-wiki-opinion").innerText()).includes("我的观点：只写现场经验。"));
  await p.click("#tab-today");
  await p.waitForSelector("#panel-today");
  await p.locator(".work-row").filter({ hasText: "历史引用作品" }).click();
  await p.locator(".work-revoked-citations").filter({ hasText: "引用目录已撤销" }).waitFor();
  assert.ok((await p.locator(".work-revoked-citations").innerText()).includes("素材库"));
  assert.deepEqual(await snapshot(workDir), workBefore, "historical work must remain untouched");

  // 3. Bilingual CN XHS + EN X pure text, copy fallback, video toggles, handoff
  await p.click("#tab-workshop");
  await p.waitForSelector("#panel-workshop:not([hidden])");
  await prompt.fill("");
  const configured = await invoke("llm:set-config", { model: "u05-fixture", apiKey: "fixture-local-key", baseUrl: "http://127.0.0.1:" + llmPort + "/v1" });
  assert.ok(configured.ok, JSON.stringify(configured));
  await p.evaluate(() => window.dispatchEvent(new CustomEvent("story-attach", {
    detail: { localText: "雨天手机摄影提纲：1. 雨停后找侧光；2. 蹲低拍倒影；3. 擦干镜头再拍。", name: "提纲.md" },
  })));
  await p.waitForSelector(".story-attachment");
  await prompt.fill("用这份提纲做小红书中文四页和英文 X 纯文字版本");
  await prompt.press("Enter");
  await p.waitForSelector(".bilingual-workspace", { timeout: 30000 });
  await p.waitForSelector('.bilingual-workspace img[alt="小红书第1张"]');
  assert.equal(await p.locator(".bl-thumbs button").count(), 4);
  const list = await works({ op: "bilingual-list" });
  assert.ok(list.ok && list.data.length === 1, JSON.stringify(list));
  const docId = list.data[0].id;
  await button("X 英文").click();
  await p.waitForSelector('.x-text-preview[data-x-mode="single"]');
  assert.equal(await p.locator(".x-text-preview img").count(), 0, "pure-text X must not force images");
  assert.match(await p.locator(".x-post p").first().innerText(), /Three framing habits/);
  assert.equal(/[㐀-鿿]/.test(await p.locator(".x-post p").first().innerText()), false);
  await button("编辑 X 文案").click();
  await p.fill('[aria-label="X 主帖"]', updatedX);
  await button("保存 X 文案").click();
  await waitText(".bl-status", "已保存当前版本的修改");
  await button("核对此版").click();
  await waitText(".bl-status", "已核对该平台当前版本");
  assert.equal(await p.locator(".x-text-preview img").count(), 0);
  await button("小红书中文").click();
  await p.waitForSelector('.bilingual-workspace img[alt="小红书第1张"]');
  await button("核对此版").click();
  await waitText(".bl-status", "已核对该平台当前版本");
  const beforeQuestion = (await works({ op: "bilingual-load", id: docId })).data;
  await prompt.fill("如果精简文案，会删掉什么？先不要改。");
  await prompt.press("Enter");
  await waitText(".story-log [role=status]", "只做讨论");
  const afterQuestion = (await works({ op: "bilingual-load", id: docId })).data;
  assert.equal(afterQuestion.x.revision, beforeQuestion.x.revision);
  assert.equal(afterQuestion.xhs.revision, beforeQuestion.xhs.revision);
  assert.equal(afterQuestion.x.text, updatedX);
  assert.equal(afterQuestion.x.approval, "approved");
  assert.equal(afterQuestion.xhs.approval, "approved");
  assert.equal(await p.locator(".bilingual-workspace").count(), 1, "consultation must keep the workspace open");
  const requestsBeforeHandoff = chatPaths.length;
  await button("本地交接").click();
  await p.waitForSelector(".bl-delivery");
  await p.locator('.bl-targets li[data-target="x-en"] button').click();
  await p.waitForSelector(".bl-preview");
  assert.match(await p.locator(".bl-preview").innerText(), /本地预览/);
  assert.match(await p.locator(".bl-preview").innerText(), /未连接平台/);
  const copyBox = p.locator(".bl-copy textarea");
  assert.equal(await copyBox.inputValue(), updatedX);
  assert.equal(await copyBox.evaluate((el) => el.readOnly), true);
  await button("复制纯文字").click();
  await p.waitForFunction(() => /已复制|剪贴板不可用|手动复制/.test(document.querySelector(".bl-copy-status")?.textContent ?? ""));
  await p.evaluate(() => Object.defineProperty(navigator, "clipboard", { value: undefined, configurable: true }));
  await button("复制纯文字").click();
  await waitText(".bl-copy-status", "手动复制");
  assert.equal(await copyBox.evaluate((el) => el.selectionEnd - el.selectionStart === el.value.length), true);
  assert.equal(chatPaths.length, requestsBeforeHandoff, "local preview and copy must not call any service");
  await p.getByLabel("模拟 X 英文回执不一致").check();
  await button("模拟交接已核对版本").click();
  await waitText(".bl-delivery-status", "完成 1/2");
  assert.equal(await p.locator('.bl-targets li[data-target="xiaohongshu-cn"]').getAttribute("data-state"), "done");
  assert.equal(await p.locator('.bl-targets li[data-target="x-en"]').getAttribute("data-state"), "rejected");
  await button("重试未完成项").click();
  await waitText(".bl-delivery-status", "完成 2/2");
  assert.equal(await p.locator('.bl-targets li[data-target="xiaohongshu-cn"]').getAttribute("data-state"), "done");
  assert.equal(await p.locator('.bl-targets li[data-target="x-en"]').getAttribute("data-state"), "done");
  assert.match(await p.locator('.bl-targets li[data-target="xiaohongshu-cn"]').innerText(), /未重复提交/);
  const deliveryStatus = await works({ op: "bilingual-deliver", id: docId, action: "status" });
  assert.ok(deliveryStatus.ok, JSON.stringify(deliveryStatus));
  assert.equal(deliveryStatus.data.journal.targets["xiaohongshu-cn"].state, "done");
  assert.equal(deliveryStatus.data.journal.targets["x-en"].state, "done");
  assert.equal(chatPaths.length, requestsBeforeHandoff, "simulated handoff must not call any external service");
  await button("代码短片").click();
  await p.waitForSelector(".video-stage");
  await button("平台遮罩").click();
  await p.waitForSelector('[data-safe-zone="simulated"]');
  assert.match(await p.locator('[data-safe-zone="simulated"]').innerText(), /模拟平台遮罩/);
  await button("隐藏遮罩").click();
  assert.equal(await p.locator('[data-safe-zone="simulated"]').count(), 0);
  await button("静音预览").click();
  assert.equal(await button("取消静音").getAttribute("aria-pressed"), "true");
  await button("取消静音").click();
  assert.equal(await button("静音预览").getAttribute("aria-pressed"), "false");
  assert.equal(chatPaths.length, requestsBeforeHandoff);

  // Account switch while a bilingual workspace is open must clear it (A07)
  await switchAccount("摄影号");
  await p.locator(".bilingual-workspace").waitFor({ state: "detached" });
  assert.equal(await p.locator(".md-empty").count(), 1);
  const isolated = await works({ op: "bilingual-list" });
  assert.ok(isolated.ok && isolated.data.length === 0, JSON.stringify(isolated));
  await switchAccount("默认账号");
  await p.waitForSelector(".bl-launcher button");
  assert.equal(await p.locator(".bl-launcher button").count(), 1);
  await p.locator(".bl-launcher button").first().click();
  await p.waitForSelector(".bilingual-workspace");
  await p.waitForSelector('.bilingual-workspace img[alt="小红书第1张"]');
  await p.locator(".bl-back").click();
  await p.locator(".bilingual-workspace").waitFor({ state: "detached" });

  // 4. Tasks/Schedule: delegate dedup, revoke and pause/resume from checkpoints
  const settings = await invoke("creator:tools", { op: "settings", searchMode: "off" });
  assert.ok(settings.ok, JSON.stringify(settings));
  await p.click("#tab-schedule");
  await p.waitForSelector("#panel-schedule");
  const recent = new Date(Date.now() - 60_000);
  const pad = (value) => String(value).padStart(2, "0");
  const localTime = `${recent.getFullYear()}-${pad(recent.getMonth() + 1)}-${pad(recent.getDate())}T${pad(recent.getHours())}:${pad(recent.getMinutes())}`;
  const scheduleRow = (title) => p.locator("#panel-schedule .md-line")
    .filter({ hasText: title }).filter({ has: button("授权后台取材") });
  const delegateRow = (title) => p.locator("#panel-schedule .md-line")
    .filter({ hasText: title }).filter({ has: button("候选提醒") });
  const addReminder = async (title) => {
    await p.fill('input[aria-label="提醒内容"]', title); await p.fill('input[aria-label="提醒时间"]', localTime);
    await button("添加提醒").click(); await scheduleRow(title).waitFor();
  };
  const hasLine = (title, status) => p.waitForFunction(([name, state]) => [...document.querySelectorAll("#panel-schedule .md-line")]
    .some((row) => row.textContent.includes(name) && row.textContent.includes(state)), [title, status]);
  delegateMode = true;
  holdDelegate = true;
  await addReminder("雨雾题材后台委托");
  let seen = delegateRequests;
  await scheduleRow("雨雾题材后台委托").getByRole("button", { name: "授权后台取材", exact: true }).click();
  await waitDelegateRequest(seen);
  await p.waitForSelector("#panel-schedule .md-line");
  await scheduleRow("雨雾题材后台委托").getByRole("button", { name: "授权后台取材", exact: true }).click();
  await p.waitForFunction((title) => [...document.querySelectorAll("#panel-schedule .md-line")]
    .filter((row) => row.textContent.includes(title)).length === 2, "雨雾题材后台委托", { timeout: 15000 });
  await delegateRow("雨雾题材后台委托").getByRole("button", { name: "撤权", exact: true }).click();
  await waitText("#panel-schedule", "已撤权");
  assert.equal(await delegateRow("雨雾题材后台委托").getByRole("button", { name: "撤权", exact: true }).count(), 0);
  assert.equal(await delegateRow("雨雾题材后台委托").getByRole("button", { name: "继续", exact: true }).count(), 0);
  await hasLine("雨雾题材后台委托", "已撤权");
  await addReminder("雨雾续做委托");
  seen = delegateRequests;
  await scheduleRow("雨雾续做委托").getByRole("button", { name: "授权后台取材", exact: true }).click();
  await waitDelegateRequest(seen);
  await hasLine("雨雾续做委托", "后台进行中");
  await delegateRow("雨雾续做委托").getByRole("button", { name: "暂停", exact: true }).click();
  await hasLine("雨雾续做委托", "已暂停");
  holdDelegate = false;
  await delegateRow("雨雾续做委托").getByRole("button", { name: "继续", exact: true }).click();
  await hasLine("雨雾续做委托", "候选已就绪");
  assert.match(await delegateRow("雨雾续做委托").innerText(), /候选/);
  assert.deepEqual(pageErrors, []);
  assert.deepEqual(consoleErrors, []);
  assert.deepEqual(await snapshot(folder), folderBefore, "authorized folder originals must remain untouched");
  console.log("U05 acceptance E2E passed: clean canvas, 4-nav, 390px, library/Wiki/@/revoke/isolation, bilingual CN/X, copy fallback, video toggles, simulated handoff retry, schedule/delegate dedup, pause/resume/revoke.");
} finally {
  if (!p.isClosed()) await p.screenshot({ path: join(home, "u05-end.png") }).catch(() => undefined);
  await app.close().catch(() => undefined);
  llmServer.close();
}
