import assert from "node:assert/strict";
import { createServer } from "node:http";
import { chmod, mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createSmokeHome, invoke, launchSmoke } from "./smoke-app.mjs";
const { home, data, user } = await createSmokeHome("md-continuity-");
console.log("Isolated run", home);
const pages = JSON.parse(await readFile(new URL("../tests/fixtures/factory/holdout/response.txt", import.meta.url), "utf8"));
const XHS = { title: "雨天手机摄影避坑", body: "雨停后先找侧光，让人物与背景分开。手机放低一点，保持地平线水平。最后擦干镜头再按快门。", tags: ["摄影", "手机摄影", "雨天"], pages };
const X_TEXT = "Three framing habits for rain photos: find side light, lower the camera, wipe the lens before shooting.";
const folder = join(home, "素材库"), root = join(data, "双语作品");
await mkdir(join(folder, "外景"), { recursive: true });
await writeFile(join(folder, "街拍笔记.md"), "# 街拍笔记\n雨天的街角有反光，适合练习三分构图。\n", "utf8");
await writeFile(join(folder, "外景", "湖面.txt"), "清晨的湖面有薄雾，远山层次变淡。", "utf8");
let mode = "normal", hangRes = null, hangBody = "", hangResolve = null;
const requestBodies = [];
function respond(response, body) {
  let parsed = {};
  try { parsed = JSON.parse(body); } catch (error) { console.warn("mock parse failed", String(error)); }
  const messages = Array.isArray(parsed.messages) ? parsed.messages : [];
  const hasTools = Array.isArray(parsed.tools) && parsed.tools.length > 0;
  const hasToolResult = messages.some((message) => message.role === "tool"), agent = hasTools && parsed.tools.some((tool) => tool?.function?.name === "story_generate");
  const router = messages.some((message) => String(message.content ?? "").includes("对话路由器")), user = [...messages].reverse().find((message) => message.role === "user")?.content ?? "";
  const latestStory = messages
    .filter((message) => message.role === "user")
    .map((message) => typeof message.content === "string" ? message.content : Array.isArray(message.content) ? message.content.map((part) => part?.text ?? "").join("") : "")
    .filter((text) => text.includes("官方结构化故事助手") || text.includes("英文X版本助手") || text.includes("上次输出未通过结构校验")).at(-1) ?? "";
  if (latestStory) {
    const english = latestStory.includes("英文X版本助手") || latestStory.includes("英文XJSON");
    const content = english ? JSON.stringify({ text: X_TEXT, posts: [X_TEXT] }) : JSON.stringify(XHS);
    const delta = (value, finish) => `data: ${JSON.stringify({ id: "continuity-strict", object: "chat.completion.chunk", choices: [{ index: 0, delta: value, finish_reason: finish }] })}\n\n`;
    response.writeHead(200, { "content-type": "text/event-stream" });
    response.end(delta({ role: "assistant", content }, null) + delta({}, "stop")
      + `data: ${JSON.stringify({ id: "continuity-strict", choices: [], usage: { prompt_tokens: 5, completion_tokens: 6, total_tokens: 11 } })}\n\ndata: [DONE]\n\n`);
    return;
  }
  const payload = router
    ? { choices: [{ message: { role: "assistant", content: JSON.stringify({ action: "story.generate", goal: String(user).split("用户消息：\n").pop() }) } }] }
    : agent ? { choices: [{ message: { role: "assistant", content: null, tool_calls: [{ id: "story_1", type: "function", function: { name: "story_generate", arguments: JSON.stringify({ goal: String(user) }) } }] } }] }
    : hasTools && !hasToolResult
    ? { choices: [{ message: { role: "assistant", content: null, tool_calls: [{ id: "call_1", type: "function", function: { name: "research", arguments: JSON.stringify({ query: "雨天手机摄影" }) } }] } }] }
    : hasTools ? { choices: [{ message: { role: "assistant", content: JSON.stringify(XHS) } }] }
      : { choices: [{ message: { role: "assistant", content: JSON.stringify({ text: X_TEXT, posts: [X_TEXT] }) } }] };
  response.writeHead(200, { "content-type": "application/json" });
  response.end(JSON.stringify(payload));
}
const server = createServer((request, response) => {
  let body = "";
  request.on("data", (chunk) => { body += chunk; });
  request.on("end", () => {
    requestBodies.push(body);
    if (mode === "hang" && !hangRes) { hangRes = response; hangBody = body; hangResolve?.(); return; }
    respond(response, body);
  });
});
await new Promise((done) => server.listen(0, "127.0.0.1", done));
const port = server.address().port;
function releaseHang() {
  if (!hangRes) return;
  const response = hangRes, body = hangBody;
  hangRes = null; hangBody = ""; mode = "normal";
  respond(response, body);
}
const { app, page, pageErrors, consoleErrors } = await launchSmoke({ home, data, user });
const dialog = (title) => page.locator(`.md-dialog[aria-label="${title}"]`);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const nav = (name) => page.locator(".md-nav button").filter({ hasText: name }).click();
const toast = (text) => page.locator(".md-toast").filter({ hasText: text }).waitFor();
const rail = (text) => page.locator(".archive-rail button").filter({ hasText: text });
const item = (text) => page.locator(".archive-item").filter({ hasText: text });
const fillField = (scope, label, value) => scope.locator("label.field").filter({ hasText: label }).locator("input").first().fill(value);
const modelLabel = (needle) => page.waitForFunction((text) => document.querySelector("button.model")?.textContent?.includes(text), needle, { timeout: 15000 });
const failures = [], problems = [];
const soft = (condition, message) => { if (!condition) problems.push(message); };
async function ensureDocHome() {
  await nav("创作"); await page.waitForSelector(".workspace, .emptyWork", { timeout: 15000 });
  if (await page.locator(".workspace .tabs [role=tab]").count() > 0) await page.locator(".workspace .tabs [role=tab]").filter({ hasText: "小红书" }).click();
  else { const saved = page.locator(".emptyWork .savedList button").first(); await saved.waitFor({ timeout: 10000 }); await saved.click(); }
  await page.waitForSelector(".stage-xhs .paper img", { timeout: 15000 });
}
async function recover() {
  for (let i = 0; i < 5 && await page.locator(".md-dialog").count() > 0; i += 1) await page.locator('.md-dialog button[aria-label="关闭"]').last().click({ timeout: 900 }).catch(() => undefined);
  if (await page.locator(".md-dialog").count() > 0) {
    await page.reload(); await page.waitForSelector('textarea[aria-label="对话输入"]:enabled', { timeout: 15000 }).catch(() => undefined);
  }
  await nav("创作").catch(() => undefined); await sleep(150);
}
async function openSettingsApi() {
  await page.click('button[aria-label="设置"]'); await dialog("设置").waitFor();
  await page.locator(".md-dialog button.drawer-row").filter({ hasText: "模型 API 接入" }).click();
  const api = dialog("API 与密钥"); await api.waitFor(); return api;
}
async function generationDone(before) {
  await page.waitForFunction((count) => document.querySelectorAll(".chat .reply").length > count && !document.querySelector('textarea[aria-label="对话输入"]')?.disabled, before, { timeout: 30000 });
  await sleep(220);
}
async function openFirstWorkDetail() {
  await nav("作品"); await page.waitForSelector(".work-row"); await page.locator(".work-row-main").first().click();
  const detail = dialog("作品详情"); await detail.waitFor(); return detail;
}
async function check(name, fn) {
  problems.length = 0;
  try { await fn(); if (problems.length > 0) throw Error(problems.join("; ")); console.log("PASS", name); }
  catch (error) {
    const message = error instanceof Error ? error.message.split("\n")[0] : String(error);
    console.log("RED", name, "::", message); failures.push(`${name} :: ${message}`); await recover();
  }
}
try {
  const configured = await invoke(page, "llm:set-config", { model: "continuity-fixture", apiKey: "fixture-local-key", baseUrl: `http://127.0.0.1:${port}/v1` });
  assert.ok(configured.ok, JSON.stringify(configured));
  const prompt = page.locator('textarea[aria-label="对话输入"]');
  await prompt.fill("用这份提纲做小红书中文四页和英文 X 纯文字版本"); await prompt.press("Enter");
  await page.waitForSelector(".workspace .stage-xhs .paper img", { timeout: 30000 });
  await page.getByText(/已完成小红书四页图文与英文 X 版本/).waitFor();
  await check("E01 (F01) API config save/delete keeps composer model label in sync", async () => {
    await ensureDocHome();
    const api = await openSettingsApi();
    assert.match(await page.locator("button.model").innerText(), /continuity-fixture/);
    await api.getByRole("button", { name: "新增供应商", exact: true }).click();
    await fillField(api, "名称", "第二供应商"); await fillField(api, "模型 ID", "continuity-second");
    await fillField(api, "Base URL", `http://127.0.0.1:${port}/v1`); await fillField(api, "API Key", "fixture-second-key");
    await api.getByRole("button", { name: "保存配置", exact: true }).click(); await toast("已保存 API 配置"); await modelLabel("continuity-second");
    await api.locator(".detail-block").filter({ hasText: "第二供应商" }).getByRole("button", { name: "删除", exact: true }).click();
    await api.getByRole("button", { name: "确认删除", exact: true }).click(); await toast("已删除供应商配置"); await modelLabel("continuity-fixture");
    await api.locator('button[aria-label="关闭"]').click(); await api.waitFor({ state: "detached" });
  });
  await check("E02 (F02/F15) composer API back returns to workspace and Esc pops one drawer layer", async () => {
    await ensureDocHome(); await page.locator("button.model").click();
    const api = dialog("API 与密钥"); await api.waitFor();
    await api.locator(".drawer-back").click(); await sleep(150);
    soft(await page.locator(".md-dialog").count() === 0, "composer-opened API back landed inside Settings instead of workspace");
    await recover(); await ensureDocHome();
    const sub = await openSettingsApi(); await page.keyboard.press("Escape"); await sleep(150);
    soft(await dialog("设置").count() > 0, "Esc from API sub-drawer closed the whole stack instead of returning to Settings");
    soft(await sub.count() === 0, "Esc did not close the API sub-drawer");
  });
  await check("E03 (F03/F04) attach cancel silent, citation drives generation, sources state persists", async () => {
    await nav("资料"); await page.waitForSelector(".archive-shell");
    await rail("接入文件夹").click(); const attach = dialog("接入文件夹"); await attach.waitFor();
    await attach.getByRole("button", { name: "接入", exact: true }).click(); await sleep(300);
    soft(await attach.count() === 0, "canceled folder picker left the attach dialog open");
    soft(await page.locator(".md-dialog").filter({ hasText: "未选择文件夹" }).count() === 0, "canceled folder picker showed a red error");
    if (await attach.count() > 0) await attach.getByRole("button", { name: "取消", exact: true }).click().catch(() => undefined);
    await rail("接入文件夹").click(); await attach.waitFor();
    await attach.getByRole("textbox", { name: "文件夹路径" }).fill(folder);
    await attach.getByRole("button", { name: "接入", exact: true }).click();
    await toast("已只读接入《素材库》"); await attach.waitFor({ state: "detached" });
    await item("外景").click(); await page.locator(".archive-crumbs").filter({ hasText: "外景" }).waitFor();
    await item("湖面.txt").click(); await page.locator(".archive-sheet h1").filter({ hasText: "湖面.txt" }).waitFor();
    await page.getByRole("button", { name: "引用到对话", exact: true }).click();
    await page.locator(".md-ref-chip").filter({ hasText: "湖面.txt" }).waitFor();
    await page.waitForSelector(".workspace, .emptyWork", { timeout: 5000 });
    const replyBefore = await page.locator(".chat .reply").count(), bodyMark = requestBodies.length;
    const composer = page.locator('textarea[aria-label="对话输入"]');
    await composer.fill("用这份资料做小红书中文和英文 X 图文"); await composer.press("Enter"); await generationDone(replyBefore);
    soft(await page.locator(".md-ref-chip").count() === 0, "successful generation did not clear citation chips");
    soft(requestBodies.slice(bodyMark).some((body) => body.includes("清晨的湖面有薄雾")), "generation payload did not include the cited folder text");
    await nav("资料"); await page.waitForSelector(".archive-shell"); await sleep(500);
    const headings = await page.locator(".archive-sheet h1").allTextContents().catch(() => []);
    const crumbs = await page.locator(".archive-crumbs").allTextContents().catch(() => []);
    soft(headings.some((text) => text.includes("湖面.txt")) || crumbs.some((text) => text.includes("外景")), "sources browse/file state did not persist across area navigation");
  });
  await check("E04 (F05/F06) access sheet opens file and revoking folder removes cited chip", async () => {
    await nav("资料"); await page.waitForSelector(".archive-shell");
    await rail("素材库").click(); await item("街拍笔记.md").click(); await page.waitForSelector(".archive-sheet h1");
    await page.locator(".archive-note-field textarea").fill("备注：适合片头薄雾镜头");
    await page.getByRole("button", { name: "保存说明", exact: true }).click(); await toast("已保存手动说明");
    await page.getByRole("button", { name: "引用到对话", exact: true }).click();
    await page.locator(".md-ref-chip").filter({ hasText: "街拍笔记.md" }).waitFor();
    await nav("资料"); await page.waitForSelector(".archive-shell"); await rail("来源与授权").click();
    const sheet = page.locator(".archive-sheet"); await sheet.getByRole("heading", { name: "来源与授权" }).waitFor();
    const noteRow = sheet.locator(".list-row").filter({ hasText: "街拍笔记.md" }).filter({ hasText: "备注：适合片头薄雾镜头" });
    soft(await noteRow.count() > 0, "access sheet did not list the saved manual note");
    if (await noteRow.count() > 0) {
      await noteRow.getByRole("button", { name: "打开", exact: true }).click(); await sleep(350);
      const heading = await sheet.locator("h1").first().innerText().catch(() => "");
      soft(heading.includes("街拍笔记.md"), `access sheet open stayed on "${heading}" instead of file detail`);
    }
    if (await rail("来源与授权").getAttribute("aria-pressed") !== "true") { await rail("来源与授权").click(); await sleep(200); }
    await sheet.locator(".archive-answer-item").filter({ hasText: "素材库" }).click();
    await page.getByRole("button", { name: "撤销授权", exact: true }).click(); await toast("已撤销文件夹授权"); await sleep(200);
    const chips = await page.locator(".md-ref-chip").allTextContents();
    soft(!chips.some((text) => text.includes("街拍笔记.md")), `revoked folder citation chip still attached: ${JSON.stringify(chips)}`);
  });
  await check("E05 (F07/F08/F09) new/open work resets Mode A and local delivery gates unapproved targets", async () => {
    await ensureDocHome(); await page.locator(".md-modes button").filter({ hasText: "发布前预览" }).click();
    await page.waitForSelector('.workspace[data-mode="C"]');
    const replyBefore = await page.locator(".chat .reply").count();
    const composer = page.locator('textarea[aria-label="对话输入"]');
    await composer.fill("再做一份雨天街拍小红书和英文 X 图文"); await composer.press("Enter"); await generationDone(replyBefore);
    soft(await page.locator('.workspace[data-mode="A"]').count() > 0, "new generation inherited the previous B/C mode instead of Mode A");
    await page.locator(".md-modes button").filter({ hasText: "创作" }).first().click(); await page.waitForSelector('.workspace[data-mode="A"]');
    await page.locator(".workspace .tabs [role=tab]").filter({ hasText: "本地分发" }).click();
    await page.waitForSelector(".stage-delivery .deliveryView");
    const boxes = await page.locator(".stage-delivery .deliveryTargets input[type=checkbox]").evaluateAll((nodes) => nodes.map((node) => ({ disabled: node.disabled, checked: node.checked })));
    soft(boxes.length === 2 && boxes.every((box) => box.disabled && !box.checked), `local delivery still allows selecting unapproved targets: ${JSON.stringify(boxes)}`);
    await ensureDocHome(); await page.locator(".md-modes button").filter({ hasText: "专注编辑" }).click();
    await page.waitForSelector('.workspace[data-mode="B"]');
    const detail = await openFirstWorkDetail(); await detail.getByRole("button", { name: "进入创作编辑", exact: true }).click();
    await detail.waitFor({ state: "detached" }); await page.waitForSelector(".workspace .tabs [role=tab]"); await sleep(200);
    soft(await page.locator('.workspace[data-mode="A"]').count() > 0, "reopening a work kept the previous B/C mode instead of Mode A");
    await page.locator(".md-modes button").filter({ hasText: "创作" }).first().click().catch(() => undefined);
  });
  await check("E06 (F10) avatar X pending approval lands on X 英文 tab", async () => {
    await ensureDocHome(); await page.click('button[aria-label="个人信息、它了解的我与待我处理"]');
    const avatar = dialog("个人信息 · 它了解的我 · 待我处理"); await avatar.waitFor();
    await avatar.locator(".list-row").filter({ hasText: "X 英文版" }).filter({ hasText: "去审核" }).first().getByRole("button", { name: "去审核", exact: true }).click();
    const detail = dialog("作品详情"); await detail.waitFor();
    await detail.getByRole("button", { name: "进入创作编辑", exact: true }).click();
    await page.waitForSelector(".workspace .tabs [role=tab]", { timeout: 15000 }); await sleep(200);
    const xTab = page.locator(".workspace .tabs [role=tab]").filter({ hasText: "X 英文" });
    soft(await xTab.getAttribute("aria-selected") === "true", "X pending approval → 进入创作编辑 did not select the X 英文 tab");
  });
  await check("E07 (F11) accounts drawer opened from delivery can return to the delivery modal", async () => {
    await ensureDocHome(); await page.getByRole("button", { name: "分发作品", exact: true }).click();
    const delivery = dialog("多平台分发"); await delivery.waitFor();
    await delivery.getByRole("button", { name: "去登录", exact: true }).first().waitFor({ timeout: 10000 });
    await delivery.getByRole("button", { name: "去登录", exact: true }).first().click();
    const accounts = dialog("自媒体平台账号与登录"); await accounts.waitFor();
    const back = accounts.getByRole("button", { name: /返回.*分发/ });
    if (await back.count() === 0) soft(false, `accounts drawer has no return-to-delivery path (buttons: ${JSON.stringify(await accounts.getByRole("button").allTextContents())})`);
    else { await back.first().click(); await sleep(200); soft(await dialog("多平台分发").count() > 0, "returning from accounts did not restore the delivery modal"); }
  });
  await check("E08 (F12/F13) approve inside delivery refreshes works badge and closing returns to detail", async () => {
    await nav("作品"); await page.waitForSelector(".work-row");
    const pendingRow = page.locator(".work-row").filter({ has: page.locator(".badge", { hasText: "待审核" }) }).first();
    await pendingRow.waitFor({ timeout: 15000 });
    const approvedBefore = await page.locator(".work-row .badge.ok").count();
    await pendingRow.locator(".work-row-main").click();
    const detail = dialog("作品详情"); await detail.waitFor();
    await detail.getByRole("button", { name: "多平台分发", exact: true }).click();
    const modal = dialog("多平台分发"); await modal.waitFor();
    await modal.getByRole("button", { name: "审核", exact: true }).first().waitFor({ timeout: 15000 });
    for (let i = 0; i < 2; i += 1) {
      const verdict = modal.getByRole("button", { name: "审核", exact: true }).first();
      if (await verdict.count() === 0) break;
      const before = await modal.getByRole("button", { name: "审核", exact: true }).count();
      await verdict.click();
      await page.waitForFunction((count) => {
        const node = document.querySelector('.md-dialog[aria-label="多平台分发"]');
        return Boolean(node) && [...node.querySelectorAll("button")].filter((entry) => entry.textContent?.trim() === "审核").length < count;
      }, before, { timeout: 10000 });
    }
    await modal.getByRole("button", { name: "关闭", exact: true }).last().click(); await modal.waitFor({ state: "detached" }); await sleep(250);
    const approvedAfter = await page.locator(".work-row .badge.ok").count();
    soft(approvedAfter > approvedBefore, `works list badge stayed stale after approving in delivery modal (${approvedBefore} → ${approvedAfter})`);
    soft(await dialog("作品详情").count() > 0, "closing the delivery modal did not return to the work detail");
  });
  await check("E10 (F14) works list read failure shows error and retry, not the empty state", async () => {
    await recover(); await chmod(root, 0o000);
    try {
      await page.reload(); await page.waitForSelector('textarea[aria-label="对话输入"]:enabled', { timeout: 15000 });
      await nav("作品"); await page.waitForSelector(".page-body", { timeout: 10000 }); await sleep(800);
      const bodyText = await page.locator(".page-body").innerText();
      soft(await page.locator('.page-body [role="alert"]').count() > 0, "works list read failure shows no error message");
      soft(!/还没有匹配的作品/.test(bodyText), "works list read failure is rendered as an empty list");
      soft(/重试|重新读取|重新加载|刷新/.test(bodyText), "works list read failure offers no retry entry");
    } finally { await chmod(root, 0o755); }
    await nav("创作"); await sleep(150); await nav("作品"); await page.waitForSelector(".work-row", { timeout: 10000 }).catch(() => undefined);
  });
  await check("E09 (F15) modal Esc closes, modal blocks shortcuts, finder restores drawer", async () => {
    await ensureDocHome(); await page.locator(".md-modes button").filter({ hasText: "创作" }).first().click().catch(() => undefined);
    await page.getByRole("button", { name: "编辑卡片", exact: true }).click();
    const editModal = page.locator('.md-dialog[aria-label^="编辑第"]'); await editModal.waitFor();
    await page.keyboard.press("Escape"); await sleep(180);
    soft(await editModal.count() === 0, "Esc did not close the workspace edit modal");
    if (await editModal.count() > 0) {
      await editModal.locator("h2").click().catch(() => undefined); await page.keyboard.press("2"); await sleep(150);
      soft(await page.locator('.workspace[data-mode="A"]').count() > 0, "mode shortcut 2 leaked through the open workspace modal");
      await editModal.getByRole("button", { name: "取消", exact: true }).click().catch(() => undefined);
      await editModal.waitFor({ state: "detached" }).catch(() => undefined);
    }
    await page.locator(".md-modes button").filter({ hasText: "创作" }).first().click().catch(() => undefined);
    await page.click('button[aria-label="设置"]'); await dialog("设置").waitFor();
    await page.keyboard.press(process.platform === "darwin" ? "Meta+k" : "Control+k"); await dialog("全局搜索").waitFor();
    await page.keyboard.press("Escape"); await sleep(180);
    soft(await dialog("设置").count() > 0, "closing the ⌘K finder did not restore the previous Settings drawer");
  });
  await check("E09 (F16) toast clears when switching area or starting a new chat", async () => {
    await ensureDocHome(); await page.getByRole("button", { name: "保存", exact: true }).click(); await page.locator(".md-toast").waitFor();
    await nav("作品"); await sleep(150);
    soft(await page.locator(".md-toast").count() === 0, "stale toast persisted after changing area");
    await ensureDocHome(); await page.getByRole("button", { name: "保存", exact: true }).click(); await page.locator(".md-toast").waitFor();
    await page.click('button[aria-label="新对话"]'); await sleep(180);
    soft(await page.locator(".md-toast").count() === 0, "stale toast persisted after starting a new chat");
  });
  await check("E09 (F17) switching identity while generating cannot leak into the new account", async () => {
    await ensureDocHome(); mode = "hang"; hangResolve = null;
    const hang = new Promise((resolve) => { hangResolve = resolve; });
    const secret = `old-account-secret-${Date.now()}`;
    try {
      const composer = page.locator('textarea[aria-label="对话输入"]');
      await composer.fill(secret); await composer.press("Enter");
      await Promise.race([hang, sleep(15000).then(() => { throw Error("generation never reached the mock model"); })]);
      await page.click('button[aria-label="个人信息、它了解的我与待我处理"]');
      const avatar = dialog("个人信息 · 它了解的我 · 待我处理"); await avatar.waitFor();
      await avatar.locator('input[aria-label="新账号名称"]').fill("第二身份");
      await avatar.getByRole("button", { name: "新建并切换", exact: true }).click();
      let switched = false;
      try {
        await page.waitForFunction(() => [...document.querySelectorAll(".md-dialog .list-row")].some((row) => row.textContent?.includes("第二身份") && row.textContent?.includes("当前使用")), null, { timeout: 4000 });
        switched = true;
      } catch (error) { console.warn("identity switch not applied during busy generation:", String(error)); }
      releaseHang();
      if (switched) {
        let leaked = false;
        for (let i = 0; i < 25 && !leaked; i += 1) {
          await sleep(200);
          const reply = await invoke(page, "studio:works", { op: "bilingual-list" });
          leaked = Boolean(reply.ok && reply.data.some((entry) => entry.goal === secret));
        }
        soft(!leaked, "generation started under the previous identity leaked into the newly selected identity");
      }
    } finally { releaseHang(); hangResolve = null; }
  });
  await check("E11 (F18) searchMode off error recovery and ToolsDrawer search settings persistence", async () => {
    const offRes = await invoke(page, "creator:tools", { op: "settings", searchMode: "off", searchProvider: "wiki" });
    soft(offRes.ok, `failed to set searchMode=off: ${JSON.stringify(offRes)}`);
    try {
      await nav("创作");
      await page.click('button[aria-label="新对话"]');
      await page.locator(".emptyWork").waitFor({ timeout: 10000 });
      const composer = page.locator('textarea[aria-label="对话输入"]');
      await composer.fill("搜索留白构图，做一篇小红书和英文 X");
      await composer.press("Enter");
      const alertBox = page.locator('.emptyWork [role="alert"]');
      await alertBox.waitFor({ timeout: 10000 });
      soft((await alertBox.textContent())?.includes("联网检索"), "empty-state error did not mention 联网检索");
      const recoverBtn = page.locator(".emptyWork").getByRole("button", { name: "前往开启联网检索", exact: true });
      await recoverBtn.waitFor({ timeout: 5000 });
      await recoverBtn.click();
      const tools = dialog("工具中心（Skills / MCP）");
      await tools.waitFor({ timeout: 5000 });
      const modeSelect = tools.locator('select[aria-label="检索模式"]');
      const providerSelect = tools.locator('select[aria-label="检索来源"]');
      await modeSelect.waitFor({ timeout: 5000 });
      soft(await modeSelect.inputValue() === "off", `expected modeSelect=off, got ${await modeSelect.inputValue()}`);
      await providerSelect.selectOption("deepseek");
      const keyInput = tools.locator('input[aria-label="搜索 API Key"]');
      soft(await keyInput.count() === 1, "deepseek provider must show 搜索 API Key password input");
      await providerSelect.selectOption("brave");
      soft(await keyInput.count() === 1, "brave provider must show 搜索 API Key password input");
      await providerSelect.selectOption("wiki");
      soft(await keyInput.count() === 0, "wiki provider must hide 搜索 API Key input");
      await modeSelect.selectOption("auto");
      await tools.getByRole("button", { name: "保存检索设置", exact: true }).click();
      await toast("已保存联网检索设置");
      await tools.locator('button[aria-label="关闭"]').click();
      await tools.waitFor({ state: "detached", timeout: 5000 });
      await page.click('button[aria-label="设置"]');
      await dialog("设置").waitFor({ timeout: 5000 });
      await page.locator(".md-dialog button.drawer-row").filter({ hasText: "工具中心" }).click();
      await tools.waitFor({ timeout: 5000 });
      await modeSelect.waitFor({ timeout: 5000 });
      soft(await modeSelect.inputValue() === "auto", `searchMode did not persist after reopen: ${await modeSelect.inputValue()}`);
      soft(await providerSelect.inputValue() === "wiki", `searchProvider did not persist after reopen: ${await providerSelect.inputValue()}`);
    } finally {
      await invoke(page, "creator:tools", { op: "settings", searchMode: "auto", searchProvider: "wiki" }).catch(() => undefined);
    }
  });
  await check("E12 (F19) tools returns to source and clears saved search key", async () => {
    await nav("创作"); await page.click('button[aria-label="设置"]'); await dialog("设置").waitFor();
    try {
      await page.locator(".md-dialog button.drawer-row").filter({ hasText: "工具中心" }).click();
      const tools = dialog("工具中心（Skills / MCP）"); await tools.waitFor();
      await tools.locator('select[aria-label="检索来源"]').selectOption("deepseek"); await tools.locator('input[aria-label="搜索 API Key"]').fill("fixture-search-key");
      await tools.getByRole("button", { name: "保存检索设置", exact: true }).click(); await toast("已保存联网检索设置");
      const clear = tools.getByRole("button", { name: "清除已保存密钥", exact: true }); await clear.waitFor({ timeout: 5000 }); await clear.click(); await toast("已清除已保存的搜索 API Key");
      soft(await clear.count() === 0, "clear action stayed after saved key removal");
      soft(!(await tools.textContent())?.includes("已保存密钥"), "saved-key badge remained after clearing");
      await tools.getByRole("button", { name: "返回设置", exact: true }).click(); await dialog("设置").waitFor();
      soft(await tools.count() === 0, "ToolsDrawer back from Settings did not pop one layer");
      await page.keyboard.press(process.platform === "darwin" ? "Meta+k" : "Control+k");
      const finder = dialog("全局搜索"); await finder.waitFor();
      await finder.locator('input[aria-label="全局关键词"]').fill("联网检索");
      const entry = finder.locator(".finder-item").filter({ hasText: "工具中心" }); await entry.waitFor();
      await entry.click(); await tools.waitFor();
      soft(await tools.getByRole("button", { name: "返回工作台", exact: true }).count() === 1, "Finder-sourced tools did not label workspace return");
      soft(!(await tools.textContent())?.includes("已保存密钥"), "cleared key reappeared after reopening");
      await tools.getByRole("button", { name: "返回工作台", exact: true }).click(); await sleep(150);
      soft(await page.locator(".md-dialog").count() === 0, "Finder-sourced tools back left another dialog open");
    } finally { await invoke(page, "creator:tools", { op: "settings", searchMode: "auto", searchProvider: "wiki" }).catch(() => undefined); }
  });
  if (pageErrors.length > 0) failures.push(`pageerror: ${pageErrors.join(" | ")}`);
  if (consoleErrors.length > 0) failures.push(`console error: ${consoleErrors.join(" | ")}`);
  if (failures.length > 0) {
    console.log(`CONTINUITY RED: ${failures.length} failing checks`);
    for (const line of failures) console.log(" -", line);
    process.exitCode = 1;
  } else {
    assert.deepEqual(pageErrors, []); assert.deepEqual(consoleErrors, []);
    console.log("Continuity clean-slate E2E passed: API back/Esc, library cancel/open/revoke, mode reset, delivery gating, X approval routing, login return, list refresh, works error state, modal Esc/toast/identity isolation.");
  }
} finally {
  if (!page.isClosed()) await page.screenshot({ path: join(home, "continuity-end.png") }).catch(() => undefined);
  await app.close().catch(() => undefined);
  server.close();
}
