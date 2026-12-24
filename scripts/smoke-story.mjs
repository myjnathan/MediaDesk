import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import {
  assertNoOverflow,
  createSmokeHome,
  invoke,
  launchSmoke,
  resizeWindow,
} from "./smoke-app.mjs";

const { home, data, user } = await createSmokeHome("md-story-");
console.log("Isolated run", home);
const pages = JSON.parse(await readFile(new URL("../tests/fixtures/factory/holdout/response.txt", import.meta.url), "utf8"));
const XHS = {
  title: "雨天手机摄影避坑",
  body: "雨停后先找侧光，让人物与背景分开。手机放低一点，保持地平线水平。最后擦干镜头再按快门。",
  tags: ["摄影", "手机摄影", "雨天"], pages,
};
const X_TEXT = "Three framing habits for rain photos: find side light, lower the camera, and wipe the lens before you shoot.";
const llmServer = createServer((request, response) => {
  let body = "";
  request.on("data", (chunk) => { body += chunk; });
  request.on("end", () => {
    let parsed = {};
    try { parsed = JSON.parse(body); } catch { parsed = {}; }
    const messages = Array.isArray(parsed.messages) ? parsed.messages : [];
    const hasTools = Array.isArray(parsed.tools) && parsed.tools.length > 0;
    const hasToolResult = messages.some((message) => message.role === "tool");
    const storyInstructions = messages
      .filter((message) => message.role === "user")
      .map((message) => typeof message.content === "string" ? message.content : Array.isArray(message.content) ? message.content.map((part) => part?.text ?? "").join("") : "")
      .filter((text) => text.includes("官方结构化故事助手") || text.includes("英文X版本助手") || text.includes("上次输出未通过结构校验"));
    const latestStory = storyInstructions.at(-1) ?? "";
    if (latestStory) {
      const english = latestStory.includes("英文X版本助手") || latestStory.includes("英文XJSON");
      const content = english ? JSON.stringify({ text: X_TEXT, posts: [X_TEXT] }) : JSON.stringify(XHS);
      const delta = (value, finish) => `data: ${JSON.stringify({ id: "story-strict", object: "chat.completion.chunk", choices: [{ index: 0, delta: value, finish_reason: finish }] })}\n\n`;
      response.writeHead(200, { "content-type": "text/event-stream" });
      response.end(delta({ role: "assistant", content }, null) + delta({}, "stop")
        + `data: ${JSON.stringify({ id: "story-strict", choices: [], usage: { prompt_tokens: 5, completion_tokens: 6, total_tokens: 11 } })}\n\ndata: [DONE]\n\n`);
      return;
    }
    const agent = hasTools && parsed.tools.some((tool) => tool?.function?.name === "story_generate");
    response.writeHead(200, { "content-type": "application/json" });
    if (agent) {
      const user = [...messages].reverse().find((message) => message.role === "user")?.content ?? "";
      response.end(JSON.stringify({ choices: [{ message: { role: "assistant", content: null, tool_calls: [{ id: "story_1", type: "function", function: { name: "story_generate", arguments: JSON.stringify({ goal: String(user) }) } }] } }] }));
    } else if (messages.some((message) => String(message.content ?? "").includes("对话路由器"))) {
      const user = [...messages].reverse().find((message) => message.role === "user")?.content ?? "";
      response.end(JSON.stringify({ choices: [{ message: { role: "assistant", content: JSON.stringify({ action: "story.generate", goal: String(user).split("用户消息：\n").pop() }) } }] }));
    } else if (hasTools && !hasToolResult) {
      response.end(JSON.stringify({ choices: [{ message: { role: "assistant", content: null, tool_calls: [{ id: "call_1", type: "function", function: { name: "research", arguments: JSON.stringify({ query: "雨天手机摄影" }) } }] } }] }));
    } else if (hasTools && hasToolResult) {
      response.end(JSON.stringify({ choices: [{ message: { role: "assistant", content: JSON.stringify(XHS) } }] }));
    } else {
      response.end(JSON.stringify({ choices: [{ message: { role: "assistant", content: JSON.stringify({ text: X_TEXT, posts: [X_TEXT] }) } }] }));
    }
  });
});
await new Promise((done) => llmServer.listen(0, "127.0.0.1", done));
const llmPort = llmServer.address().port;

const { app, page, pageErrors, consoleErrors } = await launchSmoke({ home, data, user });
const dialog = (title) => page.locator(`.md-dialog[aria-label="${title}"]`);
const button = (name) => page.getByRole("button", { name, exact: true });
const toast = (text) => page.locator(".md-toast").filter({ hasText: text }).waitFor();
const field = (label) => page.locator("label.field").filter({ hasText: label }).locator('input:not([type="checkbox"]):not([type="radio"]):not([type="range"]), textarea').first();
const works = (payload) => invoke(page, "studio:works", payload);
async function nav(name) { await page.locator(".md-nav button").filter({ hasText: name }).click(); }

try {
  assert.deepEqual(await page.locator(".md-nav button").allTextContents(), ["创作", "资料", "作品", "任务"]);
  assert.equal(await page.locator(".md-aside textarea").isVisible(), true);
  assert.equal(await page.locator(".emptyWork").count(), 1);
  assert.equal(await page.locator(".stage-xhs img").count(), 0, "blank launch must not preload artwork");
  const prompt = page.locator('textarea[aria-label="对话输入"]');
  await prompt.fill("跨页面保留的草稿");
  for (const area of ["资料", "作品", "任务", "创作"]) {
    await nav(area);
    assert.equal(await prompt.inputValue(), "跨页面保留的草稿");
  }
  await nav("创作");
  await prompt.fill("");

  const configured = await invoke(page, "llm:set-config", { model: "story-fixture", apiKey: "fixture-local-key", baseUrl: "http://127.0.0.1:" + llmPort + "/v1" });
  assert.ok(configured.ok, JSON.stringify(configured));
  await prompt.fill("用这份提纲做小红书中文四页和英文 X 纯文字版本");
  await prompt.press("Enter");
  await page.waitForSelector(".workspace .stage-xhs .paper img", { timeout: 30000 });
  await page.getByText(/已完成小红书四页图文与英文 X 版本/).waitFor();
  assert.equal(await page.locator(".stage-xhs .thumbs button").count(), 4);
  assert.equal(await page.locator(".chat .result").count(), 1);
  const copy = page.locator(".stage-xhs .copy");
  assert.match(await copy.innerText(), /雨天手机摄影避坑/);
  assert.match(await copy.innerText(), /#摄影 #手机摄影 #雨天/);

  await button("下一页").click();
  await page.waitForFunction(() => document.querySelector(".stage-xhs .copy")?.innerText.includes("雨天手机摄影避坑"));
  assert.equal(await button("上一页").isDisabled(), false);
  await button("上一页").click();
  assert.equal(await button("上一页").isDisabled(), true);

  await button("编辑卡片").click();
  await dialog("编辑第 1 页").waitFor();
  await field("标题").fill("字");
  await button("保存修改").click();
  await dialog("编辑第 1 页").locator('[role="alert"]').waitFor();
  await button("取消").click();
  await dialog("编辑第 1 页").waitFor({ state: "detached" });
  await button("编辑卡片").click();
  await dialog("编辑第 1 页").waitFor();
  await field("标题").fill("雨停后的侧光");
  await button("保存修改").click();
  await dialog("编辑第 1 页").waitFor({ state: "detached" });
  await toast("已保存卡片修改");
  const list = await works({ op: "bilingual-list" });
  assert.ok(list.ok && list.data.length === 1, JSON.stringify(list));
  const docId = list.data[0].id;
  const loaded = await works({ op: "bilingual-load", id: docId });
  assert.equal(loaded.data.xhs.cards[0].title, "雨停后的侧光");
  assert.equal(loaded.data.xhs.revision, 2);
  assert.match(await page.locator(".stage-xhs .paper img").getAttribute("alt"), /雨停后的侧光/);

  await page.locator(".md-modes button").filter({ hasText: "发布前预览" }).click();
  await page.waitForSelector('.workspace[data-mode="C"] .reader');
  assert.ok((await page.locator(".workspace .reader .identity").innerText()).includes("默认账号"));
  await page.locator(".md-modes button").filter({ hasText: "专注编辑" }).click();
  await page.waitForSelector('.workspace[data-mode="B"] .focusTools');
  await button("锁定标题").click();
  await toast("已锁定该页标题");
  await button("解锁标题").click();
  await toast("已解锁该页标题");
  await page.locator(".md-modes button").filter({ hasText: "创作" }).first().click();
  await page.waitForSelector('.workspace[data-mode="A"]');

  await button("审核").click();
  await button("确认此版").click();
  await toast("已核对该平台当前版本，未发布");
  await button("保存").click();
  await toast("已核对本机保存版本");

  await nav("作品");
  const row = page.locator(".work-row").filter({ hasText: "雨天手机摄影避坑" });
  await row.waitFor();
  await row.locator(".work-row-main").click();
  const detail = dialog("作品详情");
  await detail.waitFor();
  await detail.getByText("小红书中文版").waitFor();
  await detail.getByText("X 英文版").waitFor();
  await detail.getByRole("button", { name: "关闭", exact: true }).last().click();
  await detail.waitFor({ state: "detached" });

  await nav("创作");
  await page.waitForSelector(".workspace .stage-xhs .paper img");
  await button("新对话").click();
  await page.waitForSelector(".emptyWork");

  await page.click('button[aria-label="设置"]');
  await dialog("设置").waitFor();
  const sectionRows = await page.locator(".md-dialog button.drawer-row").allTextContents();
  assert.equal(sectionRows.length, 5);
  for (const label of ["模型 API 接入", "自媒体平台账号与登录", "工具中心（Skills / MCP）", "后台运行与主动性", "外观"]) {
    assert.ok(sectionRows.some((text) => text.includes(label)), label);
  }
  assert.equal(sectionRows.some((text) => text.includes("资料迁移")), false);
  await page.locator(".md-dialog button.drawer-row").filter({ hasText: "工具中心（Skills / MCP）" }).click();
  const toolsDialog = dialog("工具中心（Skills / MCP）");
  await toolsDialog.waitFor();
  await toolsDialog.getByText("Skills 技能", { exact: true }).waitFor();
  await toolsDialog.getByText("MCP 服务器", { exact: true }).waitFor();
  assert.ok((await toolsDialog.innerText()).includes("内容源保持只读"));
  assert.equal(/sse/i.test(await toolsDialog.innerText()), false, "retired SSE transport must not be offered");
  const skillToggle = toolsDialog.locator('.list-row input[type="checkbox"]').first();
  await skillToggle.waitFor();
  const toggleBefore = await skillToggle.isChecked();
  await skillToggle.click();
  await toolsDialog.locator('.list-row input[type="checkbox"]').first().waitFor();
  await skillToggle.click();
  await page.waitForFunction((expected) => {
    const input = document.querySelector('.md-dialog .list-row input[type="checkbox"]');
    return input && !input.disabled && input.checked === expected;
  }, toggleBefore);
  await toolsDialog.getByRole("button", { name: "检查当前焦点", exact: true }).click();
  await page.waitForFunction(() => /焦点检查通过|当前窗口未满足/.test(document.querySelector(".md-dialog")?.textContent ?? ""));
  await page.keyboard.press("Escape");
  await toolsDialog.waitFor({ state: "detached" });

  await page.getByRole("button", { name: "网页", exact: true }).click();
  const sideDialog = dialog("网页侧栏 · 选段引用");
  await sideDialog.waitFor();
  await field("HTTPS 网页地址").fill("file:///etc/hosts");
  await button("打开网页").click();
  await sideDialog.getByText("请输入 HTTPS 网页地址。").waitFor();
  const article = "雨天的街角有反光，适合练习三分构图。清晨的湖面有薄雾，远山层次变淡。";
  await field("或粘贴文字").fill(article);
  await button("本地阅读").click();
  await toast("已在受控网页视图中打开");
  await sideDialog.getByText(/当前页面：/).waitFor();
  await button("读取正文摘录").click();
  const excerpt = page.locator('textarea[aria-label="正文摘录"]');
  await excerpt.waitFor();
  assert.ok((await excerpt.inputValue()).length > 0);
  await excerpt.evaluate((element) => element.setSelectionRange(0, Math.min(12, element.value.length)));
  await button("仅引用选中段").click();
  await toast("已将所选段落引用到对话");
  await page.locator(".md-ref-chip").filter({ hasText: "网页引用" }).waitFor();
  await sideDialog.getByRole("button", { name: "关闭", exact: true }).last().click();
  await sideDialog.waitFor({ state: "detached" });

  await resizeWindow(app, page, 390, 844);
  await assertNoOverflow(page, "narrow studio");
  assert.equal(await page.locator(".md-nav button").count(), 4);
  assert.equal(await page.locator('textarea[aria-label="对话输入"]').isVisible(), true);
  await nav("资料");
  await page.waitForSelector(".archive-shell");
  await assertNoOverflow(page, "narrow sources");
  await nav("创作");
  await page.waitForSelector(".emptyWork");
  await assertNoOverflow(page, "narrow workshop");

  assert.deepEqual(pageErrors, []);
  assert.deepEqual(consoleErrors, []);
  await page.screenshot({ path: `${home}/story.png` });
  console.log("Story clean-slate E2E passed: clean startup, persistent conversation, generation, paging, edit validation, modes, approval, save, works detail, side reading, settings/tools and narrow layout.");
} finally {
  if (!page.isClosed()) await page.screenshot({ path: `${home}/end.png` }).catch(() => undefined);
  await app.close().catch(() => undefined);
  llmServer.close();
}
