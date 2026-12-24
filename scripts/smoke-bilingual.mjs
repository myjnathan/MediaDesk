import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { createSmokeHome, invoke, launchSmoke } from "./smoke-app.mjs";

const { home, data, user } = await createSmokeHome("md-bilingual-");
console.log("Isolated run", home);
const pages = JSON.parse(await readFile(resolve("tests/fixtures/factory/holdout/response.txt"), "utf8"));
const XHS = {
  title: "雨天手机摄影避坑",
  body: "雨停后先找侧光，让人物与背景分开。手机放低一点，保持地平线水平。最后擦干镜头再按快门。",
  tags: ["摄影", "手机摄影", "雨天"],
  pages,
};
const X_TEXT = "Three framing habits for rain photos: find side light, lower the camera, and wipe the lens before you shoot.";
const chatPaths = [];
let officialStoryPrompts = 0;
const requestKinds = [];
const llmServer = createServer((request, response) => {
  let body = "";
  request.on("data", (chunk) => { body += chunk; });
  request.on("end", () => {
    chatPaths.push(request.url ?? "");
    let parsed = {};
    try { parsed = JSON.parse(body); } catch { parsed = {}; }
    const messages = Array.isArray(parsed.messages) ? parsed.messages : [];
    const transcript = JSON.stringify(messages);
    const storyInstructions = messages
      .filter((message) => message.role === "user")
      .map((message) => typeof message.content === "string" ? message.content : Array.isArray(message.content) ? message.content.map((part) => part?.text ?? "").join("") : "")
      .filter((text) => text.includes("官方结构化故事助手") || text.includes("英文X版本助手") || text.includes("上次输出未通过结构校验"));
    const latestStory = storyInstructions.at(-1) ?? "";
    requestKinds.push(latestStory ? "official-story" : transcript.includes("对话路由器") ? "router" : Array.isArray(parsed.tools) ? "tools" : "plain");
    if (latestStory) {
      officialStoryPrompts += 1;
      const reply = latestStory.includes("英文X版本助手") || latestStory.includes("英文XJSON") ? JSON.stringify({ text: X_TEXT, posts: [X_TEXT] }) : JSON.stringify(XHS);
      const delta = (value, finish) => `data: ${JSON.stringify({ id: "bilingual-official", object: "chat.completion.chunk", choices: [{ index: 0, delta: value, finish_reason: finish }] })}\n\n`;
      response.writeHead(200, { "content-type": "text/event-stream" });
      response.end(delta({ role: "assistant", content: reply }, null) + delta({}, "stop") + `data: ${JSON.stringify({ id: "bilingual-official", choices: [], usage: { prompt_tokens: 2, completion_tokens: 2, total_tokens: 4 } })}\n\ndata: [DONE]\n\n`);
      return;
    }
    const hasTools = Array.isArray(parsed.tools) && parsed.tools.length > 0;
    const hasToolResult = messages.some((message) => message.role === "tool");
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

const officialEnv = {
  MEDIADESK_DSH_OFFICIAL_NODE: process.env.MEDIADESK_DSH_OFFICIAL_NODE,
  MEDIADESK_DSH_OFFICIAL_ENTRY: process.env.MEDIADESK_DSH_OFFICIAL_ENTRY,
};
const { app, page, pageErrors, consoleErrors } = await launchSmoke({ home, data, user, extraEnv: officialEnv });
const dshStatus = await invoke(page, "dsh:chat", { op: "status" });
const dialog = (title) => page.locator(`.md-dialog[aria-label="${title}"]`);
const button = (name) => page.getByRole("button", { name, exact: true });
const works = (payload) => invoke(page, "studio:works", payload);
const waitToast = (text) => page.locator(".md-toast").filter({ hasText: text }).waitFor();
const field = (label) => page.locator("label.field").filter({ hasText: label }).locator('input:not([type="checkbox"]):not([type="radio"]):not([type="range"]), textarea').first();

try {
  const configured = await invoke(page, "llm:set-config", {
    model: "bilingual-fixture",
    apiKey: "fixture-local-key",
    baseUrl: "http://127.0.0.1:" + llmPort + "/v1",
  });
  assert.ok(configured.ok, JSON.stringify(configured));

  const prompt = page.locator('textarea[aria-label="对话输入"]');
  await prompt.fill("用这份提纲做小红书中文四页和英文 X 纯文字版本");
  await prompt.press("Enter");
  await page.waitForSelector(".workspace .stage-xhs .paper img", { timeout: 30000 });
  await page.getByText(/已完成小红书四页图文与英文 X 版本/).waitFor();
  assert.equal(officialStoryPrompts, 2, "Electron story must use both official strict prompts");
  assert.equal(await page.locator(".stage-xhs .thumbs button").count(), 4);
  assert.equal(await page.locator(".conversation .result, .chat .result").count(), 1);
  const list = await works({ op: "bilingual-list" });
  assert.ok(list.ok && list.data.length === 1, JSON.stringify(list));
  const docId = list.data[0].id;
  const load = async () => {
    const result = await works({ op: "bilingual-load", id: docId });
    assert.ok(result.ok, JSON.stringify(result));
    return result.data;
  };
  const initial = await load();
  assert.equal(initial.xhs.cards.length, 4);
  assert.equal(initial.xhs.revision, 1);
  assert.equal(initial.x.revision, 1);
  assert.equal(initial.x.includeCards, false);
  const generationRequests = chatPaths.length;
  assert.equal(chatPaths.every((path) => path === "/v1/chat/completions"), true, JSON.stringify(chatPaths));

  await page.locator(".tabs [role=tab]").filter({ hasText: "X 英文" }).click();
  await page.waitForSelector(".stage-x .wordView");
  assert.equal(await page.locator(".stage-x img").count(), 0);
  assert.match(await page.locator(".stage-x .postText").first().innerText(), /Three framing habits for rain photos/);
  assert.equal(/[㐀-鿿]/.test(await page.locator(".stage-x .postText").first().innerText()), false);
  await button("编辑文字").click();
  await dialog("编辑 X 英文").waitFor();
  const updatedX = "Updated English framing post: lower the camera, find side light, wipe the lens before shooting.";
  await field("主帖").fill(updatedX);
  await page.locator('textarea[aria-label="第 1 段串帖"]').fill(updatedX);
  await button("保存修改").click();
  await dialog("编辑 X 英文").waitFor({ state: "detached" });
  await waitToast("已保存 X 英文版本");
  const afterX = await load();
  assert.equal(afterX.x.revision, 2);
  assert.equal(afterX.x.text, updatedX);
  assert.equal(afterX.x.posts[0], updatedX);
  assert.equal(afterX.xhs.revision, 1);
  assert.match(await page.locator(".stage-x .postText").first().innerText(), /Updated English framing post/);
  await button("审核当前版本").click();
  await dialog("审核 X 英文当前版本").waitFor();
  await button("确认此版").click();
  await dialog("审核 X 英文当前版本").waitFor({ state: "detached" });
  await waitToast("已核对该平台当前版本，未发布");
  assert.equal((await load()).x.approval, "approved");

  await page.locator(".tabs [role=tab]").filter({ hasText: "小红书" }).click();
  await page.waitForSelector(".stage-xhs .paper img");
  await button("编辑卡片").click();
  await dialog("编辑第 1 页").waitFor();
  await field("标题").fill("雨停后的侧光");
  await button("保存修改").click();
  await dialog("编辑第 1 页").waitFor({ state: "detached" });
  await waitToast("已保存卡片修改");
  let doc = await load();
  assert.equal(doc.xhs.cards[0].title, "雨停后的侧光");
  assert.equal(doc.xhs.revision, 2);
  assert.equal(doc.x.revision, afterX.x.revision);
  assert.equal(doc.x.approval, "approved");

  await page.locator(".md-modes button").filter({ hasText: "专注编辑" }).click();
  await page.waitForSelector('.workspace[data-mode="B"]');
  await button("锁定标题").click();
  await waitToast("已锁定该页标题");
  await page.getByRole("button", { name: "解锁标题", exact: true }).waitFor();
  doc = await load();
  assert.equal(doc.xhs.cards[0].locked, true);
  await page.locator(".md-modes button").filter({ hasText: "专注编辑" }).click();
  await page.locator(".focusTools button").filter({ hasText: "编辑当前页" }).click();
  await dialog("编辑第 1 页").waitFor();
  await field("标题").fill("手动改标题");
  await button("保存修改").click();
  await dialog("编辑第 1 页").waitFor({ state: "detached" });
  await waitToast("已保存卡片修改");
  doc = await load();
  assert.equal(doc.xhs.cards[0].title, "手动改标题");
  assert.equal(doc.xhs.cards[0].locked, true);

  const beforeOrder = doc.xhs.cards.map((card) => card.id);
  await page.locator(".focusTools button").filter({ hasText: "后移" }).click();
  await waitToast("页序已更新");
  doc = await load();
  assert.equal(doc.xhs.cards[1].id, beforeOrder[0]);
  assert.equal(doc.xhs.cards[1].locked, true);

  await page.locator(".md-modes button").filter({ hasText: "专注编辑" }).click();
  await page.locator(".md-modes button").filter({ hasText: "创作" }).first().click();
  await page.waitForSelector('.workspace[data-mode="A"]');
  const beforeRestore = await load();
  await button("历史版本").click();
  const history = page.locator('.md-dialog[aria-label^="历史版本"]');
  await history.waitFor();
  await history.locator(".historyItem").filter({ hasText: "v1" }).first().click();
  await history.waitFor({ state: "detached" });
  await waitToast("旧稿已恢复为新版本");
  doc = await load();
  assert.equal(doc.xhs.revision, beforeRestore.xhs.revision + 1);
  assert.equal(doc.xhs.approval, "unapproved");
  assert.equal(doc.x.approval, "approved");

  await page.locator(".tabs [role=tab]").filter({ hasText: "代码短片" }).click();
  await page.waitForSelector(".stage-video .theatre");
  assert.equal(await button("平台遮罩").getAttribute("aria-pressed"), "false");
  await button("平台遮罩").click();
  await page.waitForSelector(".stage-video .mask .safe");
  assert.match(await page.locator(".stage-video .mask").innerText(), /安全区/);
  await button("隐藏遮罩").click();
  assert.equal(await page.locator(".stage-video .mask").count(), 0);
  assert.equal(await button("静音预览").getAttribute("aria-pressed"), "true");
  await button("静音预览").click();
  assert.equal(await button("取消静音").getAttribute("aria-pressed"), "false");
  await button("取消静音").click();
  assert.equal(await button("静音预览").getAttribute("aria-pressed"), "true");
  await button("生成视频").click();
  await page.waitForFunction(() => {
    const video = document.querySelector(".stage-video video");
    const theatre = document.querySelector(".stage-video .theatre");
    return Boolean(video) || /FFmpeg|ffprobe/i.test(theatre?.textContent ?? "");
  }, null, { timeout: 60000 });
  const hasVideo = (await page.locator(".stage-video video").count()) > 0;
  if (hasVideo) {
    await page.waitForFunction(() => {
      const video = document.querySelector(".stage-video video");
      return video && video.videoWidth === 1080 && video.videoHeight === 1440;
    });
    const firstSrc = await page.locator(".stage-video video").getAttribute("src");
    const stored = await works({ op: "bilingual-video-read", id: docId });
    assert.ok(stored.ok && stored.data, JSON.stringify(stored));
    assert.equal(stored.data.meta.width, 1080);
    assert.equal(stored.data.meta.height, 1440);
    assert.equal(stored.data.meta.revision, (await load()).xhs.revision);

    await page.locator(".tabs [role=tab]").filter({ hasText: "小红书" }).click();
    await page.waitForSelector(".stage-xhs .paper img");
    await button("编辑卡片").click();
    await dialog("编辑第 1 页").waitFor();
    await field("标题").fill("重生成前修改");
    await button("保存修改").click();
    await dialog("编辑第 1 页").waitFor({ state: "detached" });
    await waitToast("已保存卡片修改");
    await page.locator(".tabs [role=tab]").filter({ hasText: "代码短片" }).click();
    await page.waitForSelector(".stage-video .theatre");
    await page.locator(".stage-video .theatre").filter({ hasText: /短片校验未通过/ }).waitFor();
    await button("生成视频").click();
    await page.waitForSelector(".stage-video video", { timeout: 60000 });
    await page.waitForFunction((previous) => {
      const video = document.querySelector(".stage-video video");
      return video && video.getAttribute("src") && video.getAttribute("src") !== previous;
    }, firstSrc);
    const afterVideoEdit = await load();
    assert.equal(afterVideoEdit.xhs.cards.length, 4);
    assert.equal(afterVideoEdit.xhs.cards[0].title, "重生成前修改");
  } else {
    const stored = await works({ op: "bilingual-video-read", id: docId });
    assert.ok(stored.ok && !stored.data, JSON.stringify(stored));
    console.log("Skipping video playback assertions: ffmpeg unavailable");
  }

  await page.locator(".tabs [role=tab]").filter({ hasText: "小红书" }).click();
  await page.waitForSelector(".stage-xhs .paper img");
  await button("审核").click();
  await dialog("审核小红书当前版本").waitFor();
  await button("确认此版").click();
  await dialog("审核小红书当前版本").waitFor({ state: "detached" });
  await waitToast("已核对该平台当前版本，未发布");
  doc = await load();
  assert.equal(doc.xhs.approval, "approved");
  assert.equal(doc.x.approval, "approved");
  await button("分发作品").click();
  const deliveryDrawer = dialog("多平台分发");
  await deliveryDrawer.waitFor();
  await deliveryDrawer.getByText("请先登录平台").waitFor();
  assert.equal(await deliveryDrawer.locator('input[type="checkbox"]:not(:disabled)').count(), 0);
  await deliveryDrawer.getByRole("button", { name: "关闭", exact: true }).last().click();
  await deliveryDrawer.waitFor({ state: "detached" });
  await page.locator(".tabs [role=tab]").filter({ hasText: "本地分发" }).click();
  await page.waitForSelector(".stage-delivery .deliveryView");
  const localBoxes = await page.locator(".stage-delivery .deliveryTargets input[type=checkbox]")
    .evaluateAll((nodes) => nodes.map((node) => ({ disabled: node.disabled, checked: node.checked })));
  assert.equal(localBoxes.length, 2);
  assert.ok(
    localBoxes.every((box) => box.disabled && !box.checked),
    `local delivery must gate unauthenticated targets: ${JSON.stringify(localBoxes)}`,
  );
  assert.ok((await page.locator(".stage-delivery .deliveryView").innerText()).includes("未登录"));
  const requestsBeforeHandoff = chatPaths.length;
  const batch = await works({
    op: "bilingual-deliver",
    id: docId,
    action: "handoff",
    targets: ["xiaohongshu-cn", "x-en"],
  });
  assert.ok(batch.ok, JSON.stringify(batch));
  assert.equal(batch.data.results.length, 2);
  assert.ok(batch.data.results.every((row) => row.state === "done"));
  const status = await works({ op: "bilingual-deliver", id: docId, action: "status" });
  assert.ok(status.ok, JSON.stringify(status));
  assert.equal(status.data.journal.targets["xiaohongshu-cn"].state, "done");
  assert.equal(status.data.journal.targets["x-en"].state, "done");
  assert.equal(chatPaths.length, requestsBeforeHandoff, "local handoff must not call any external service");
  assert.equal(chatPaths.length, generationRequests);

  assert.deepEqual(pageErrors, []);
  assert.deepEqual(consoleErrors, []);
  await page.screenshot({ path: `${home}/bilingual.png` });
  console.log("Bilingual clean-slate E2E passed: CN/X preview, edit isolation, lock, reorder, restore, 3:4 video mask/mute, local handoff and login gating.");
} finally {
  console.error("officialStoryDiagnostic", JSON.stringify({ officialStoryPrompts, chatCalls: chatPaths.length, requestKinds, dshAvailable: dshStatus?.data?.available, dshError: dshStatus?.data?.error, pageErrors, consoleErrors }));
  if (!page.isClosed()) await page.screenshot({ path: `${home}/end.png` }).catch(() => undefined);
  await app.close().catch(() => undefined);
  llmServer.close();
}
