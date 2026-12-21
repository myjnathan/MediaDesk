import { smokeDisplay, showWorkspace } from "./smoke-display.mjs";
import { _electron as electron } from "playwright-core";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtemp, mkdir, realpath, readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";

const home = await realpath(await mkdtemp(join(tmpdir(), "md-bilingual-")));
console.log("Isolated run", home);
const data = join(home, "data"), user = join(home, "profile");
await mkdir(data);
await mkdir(user);
const pages = JSON.parse(await readFile(resolve("tests/fixtures/factory/holdout/response.txt"), "utf8"));
const XHS = {
  title: "雨天手机摄影避坑",
  body: "雨停后先找侧光，让人物与背景分开。手机放低一点，保持地平线水平。最后擦干镜头再按快门。",
  tags: ["摄影", "手机摄影", "雨天"],
  pages,
};
const X_TEXT = "Three framing habits for rain photos: find side light, lower the camera, and wipe the lens before you shoot.";
const chatPaths = [];
const llmServer = createServer((request, response) => {
  let body = "";
  request.on("data", chunk => { body += chunk; });
  request.on("end", () => {
    chatPaths.push(request.url ?? "");
    let parsed = {};
    try { parsed = JSON.parse(body); } catch { parsed = {}; }
    const messages = Array.isArray(parsed.messages) ? parsed.messages : [];
    const hasTools = Array.isArray(parsed.tools) && parsed.tools.length > 0;
    const hasToolResult = messages.some(message => message.role === "tool");
    response.writeHead(200, { "content-type": "application/json" });
    if (hasTools && !hasToolResult) {
      response.end(JSON.stringify({ choices: [{ message: { role: "assistant", content: null, tool_calls: [{ id: "call_1", type: "function", function: { name: "research", arguments: JSON.stringify({ query: "雨天手机摄影" }) } }] } }] }));
    } else if (hasTools && hasToolResult) {
      response.end(JSON.stringify({ choices: [{ message: { role: "assistant", content: JSON.stringify(XHS) } }] }));
    } else {
      response.end(JSON.stringify({ choices: [{ message: { role: "assistant", content: JSON.stringify({ text: X_TEXT, posts: [X_TEXT] }) } }] }));
    }
  });
});
await new Promise(resolveListen => llmServer.listen(0, "127.0.0.1", resolveListen));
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
    CREATORHUB_VAULT_PASSPHRASE: "temporary-bilingual-fixture",
  },
});
const p = await app.firstWindow();
p.setDefaultTimeout(15000);
await showWorkspace(app, p);
const pageErrors = [];
const consoleErrors = [];
p.on("pageerror", error => pageErrors.push(error.message));
p.on("console", message => { if (message.type() === "error") consoleErrors.push(message.text()); });

const invoke = (op, payload = {}) => p.evaluate(({ op, payload }) => window.creatorhub.invoke("studio:works", { op, ...payload }), { op, payload });
const waitStatus = (text) => p.waitForFunction((value) => (document.querySelector(".bl-status")?.textContent ?? "").includes(value), text);

try {
  await p.waitForSelector("#chat-form textarea:enabled");
  const configured = await p.evaluate(async (port) => window.creatorhub.invoke("llm:set-config", {
    model: "bilingual-fixture",
    apiKey: "fixture-local-key",
    baseUrl: "http://127.0.0.1:" + port + "/v1",
  }), llmPort);
  assert.ok(configured.ok, JSON.stringify(configured));

  await p.evaluate(() => window.dispatchEvent(new CustomEvent("story-attach", {
    detail: { localText: "雨天手机摄影提纲：1. 雨停后找侧光；2. 蹲低拍倒影；3. 擦干镜头再拍。", name: "提纲.md" },
  })));
  await p.waitForSelector(".story-attachment");
  const prompt = p.locator("#chat-form textarea");
  await prompt.fill("用这份提纲做小红书中文四页和英文 X 纯文字版本");
  await prompt.press("Enter");
  await p.waitForSelector(".bilingual-workspace", { timeout: 30000 });
  await p.waitForSelector('.bilingual-workspace img[alt="小红书第1张"]');
  assert.equal(await p.locator(".bl-thumbs button").count(), 4);
  const list = await invoke("bilingual-list");
  assert.ok(list.ok && list.data.length === 1, JSON.stringify(list));
  const docId = list.data[0].id;
  const load = async () => {
    const result = await invoke("bilingual-load", { id: docId });
    assert.ok(result.ok, JSON.stringify(result));
    return result.data;
  };
  const initial = await load();
  assert.equal(initial.xhs.cards.length, 4);
  assert.equal(initial.xhs.revision, 1);
  assert.equal(initial.x.revision, 1);
  assert.equal(initial.x.includeCards, false);
  const generationRequests = chatPaths.length;
  assert.equal(chatPaths.every(path => path === "/v1/chat/completions"), true, JSON.stringify(chatPaths));

  // Pure-text English X preview: no forced images, single post mode.
  await p.getByRole("button", { name: "X 英文", exact: true }).click();
  await p.waitForSelector('.x-text-preview[data-x-mode="single"]');
  assert.equal(await p.locator(".x-text-preview img").count(), 0);
  assert.match(await p.locator(".x-post p").first().innerText(), /Three framing habits for rain photos/);
  assert.equal(/[㐀-鿿]/.test(await p.locator(".x-post p").first().innerText()), false);
  const updatedX = "Updated English framing post: lower the camera, find side light, wipe the lens before shooting.";
  await p.getByRole("button", { name: "编辑 X 文案", exact: true }).click();
  await p.fill('[aria-label="X 主帖"]', updatedX);
  await p.getByRole("button", { name: "保存 X 文案", exact: true }).click();
  await waitStatus("已保存当前版本的修改");
  const afterX = await load();
  assert.equal(afterX.x.revision, 2);
  assert.equal(afterX.x.text, updatedX);
  assert.equal(afterX.x.posts[0], updatedX);
  assert.equal(afterX.xhs.revision, 1);
  assert.equal(afterX.xhs.cards[0].title, initial.xhs.cards[0].title);
  assert.match(await p.locator(".x-post p").first().innerText(), /Updated English framing post/);
  assert.equal(await p.locator(".x-text-preview img").count(), 0);
  await p.getByRole("button", { name: "核对此版", exact: true }).click();
  await waitStatus("已核对该平台当前版本");
  assert.equal((await load()).x.approval, "approved");

  // Localized Chinese edit is isolated from English X; locking blocks chat overwrite but allows manual edit.
  await p.getByRole("button", { name: "小红书中文", exact: true }).click();
  await p.waitForSelector('.bilingual-workspace img[alt="小红书第1张"]');
  await p.getByRole("button", { name: "编辑此卡", exact: true }).click();
  await p.fill('[aria-label="卡片标题"]', "雨停后的侧光");
  await p.getByRole("button", { name: "保存卡片", exact: true }).click();
  await waitStatus("已保存当前版本的修改");
  let doc = await load();
  assert.equal(doc.xhs.cards[0].title, "雨停后的侧光");
  assert.equal(doc.xhs.revision, 2);
  assert.equal(doc.x.revision, afterX.x.revision);
  assert.equal(doc.x.text, updatedX);
  assert.equal(doc.x.approval, "approved");

  await p.getByRole("button", { name: "锁定标题", exact: true }).click();
  await p.waitForSelector('.bilingual-workspace button[aria-pressed="true"]:has-text("已锁定")');
  await prompt.fill("第1页标题改为对话标题");
  await prompt.press("Enter");
  await p.waitForFunction(() => (document.querySelector(".bl-status")?.textContent ?? "").includes("锁定"));
  doc = await load();
  assert.equal(doc.xhs.cards[0].title, "雨停后的侧光");
  await p.getByRole("button", { name: "编辑此卡", exact: true }).click();
  await p.fill('[aria-label="卡片标题"]', "手动改标题");
  await p.getByRole("button", { name: "保存卡片", exact: true }).click();
  await waitStatus("已保存当前版本的修改");
  doc = await load();
  assert.equal(doc.xhs.cards[0].title, "手动改标题");
  assert.equal(doc.xhs.cards[0].locked, true);

  // Reorder shifts the stable card id and lock together.
  await p.getByRole("button", { name: "查看第2张", exact: true }).click();
  await p.getByRole("button", { name: "卡片后移", exact: true }).click();
  await waitStatus("页序已更新");
  doc = await load();
  assert.deepEqual(doc.xhs.cards.map(card => card.id), ["c1", "c3", "c2", "c4"]);

  // Restore creates a new version and invalidates only the XHS approval.
  await p.getByRole("button", { name: "版本记录", exact: true }).click();
  await p.getByRole("button", { name: "恢复 v2", exact: true }).click();
  await waitStatus("旧稿已恢复为新版本");
  doc = await load();
  assert.equal(doc.xhs.revision, 5);
  assert.equal(doc.xhs.cards[0].title, "雨停后的侧光");
  assert.deepEqual(doc.xhs.cards.map(card => card.id), ["c1", "c2", "c3", "c4"]);
  assert.equal(doc.xhs.approval, "unapproved");
  assert.equal(doc.x.approval, "approved");

  // Code video: local 3:4 MP4 with safe-zone mask and mute toggles.
  await p.getByRole("button", { name: "代码短片", exact: true }).click();
  await p.waitForSelector(".video-stage");
  await p.getByRole("button", { name: "生成 3:4 视频", exact: true }).click();
  let hasVideo = true;
  try {
    await p.waitForSelector(".video-stage video", { timeout: 60000 });
  } catch (error) {
    const status = await p.locator(".bl-status").innerText();
    if (/FFmpeg|ffprobe/.test(status)) {
      hasVideo = false;
      console.log("Skipping video playback assertions: ffmpeg unavailable:", status);
    } else throw error;
  }
  if (hasVideo) {
    await p.waitForFunction(() => {
      const video = document.querySelector(".video-stage video");
      return video && video.readyState >= 1 && video.videoWidth === 1080 && video.videoHeight === 1440;
    });
    await p.getByRole("button", { name: "静音预览", exact: true }).click();
    await p.waitForFunction(() => document.querySelector(".video-stage video")?.muted === true);
    assert.equal(await p.getByRole("button", { name: "取消静音", exact: true }).getAttribute("aria-pressed"), "true");
    await p.getByRole("button", { name: "取消静音", exact: true }).click();
    await p.waitForFunction(() => document.querySelector(".video-stage video")?.muted === false);
    await p.getByRole("button", { name: "平台遮罩", exact: true }).click();
    await p.waitForSelector('[data-safe-zone="simulated"]');
    assert.match(await p.locator('[data-safe-zone="simulated"]').innerText(), /模拟平台遮罩/);
    await p.getByRole("button", { name: "隐藏遮罩", exact: true }).click();
    assert.equal(await p.locator('[data-safe-zone="simulated"]').count(), 0);
    await p.locator('input[aria-label="播放位置"]').evaluate((element) => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
      setter.call(element, "3");
      element.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await p.waitForFunction(() => {
      const video = document.querySelector(".video-stage video");
      return video && Math.abs(video.currentTime - 3) < 0.3;
    });
    const firstSrc = await p.locator(".video-stage video").getAttribute("src");

    // Local edit updates the deck; re-render refreshes video without corrupting cards.
    await p.getByRole("button", { name: "小红书中文", exact: true }).click();
    await p.waitForSelector('.bilingual-workspace img[alt="小红书第1张"]');
    await p.getByRole("button", { name: "编辑此卡", exact: true }).click();
    await p.fill('[aria-label="卡片标题"]', "重生成前修改");
    await p.getByRole("button", { name: "保存卡片", exact: true }).click();
    await waitStatus("已保存当前版本的修改");
    const edited = await load();
    assert.equal(edited.xhs.cards[0].title, "重生成前修改");
    assert.equal(edited.xhs.cards.length, 4);
    await p.getByRole("button", { name: "代码短片", exact: true }).click();
    await p.waitForSelector(".video-stage");
    await p.waitForFunction(() => (document.querySelector(".video-stage-note")?.textContent ?? "").includes("源稿已更新"));
    await p.getByRole("button", { name: "重新生成", exact: true }).click();
    await waitStatus("本地 3:4 视频已生成并逐帧核对");
    await p.waitForFunction((previous) => {
      const video = document.querySelector(".video-stage video");
      return video && video.getAttribute("src") && video.getAttribute("src") !== previous;
    }, firstSrc);
    const stored = await invoke("bilingual-video-read", { id: docId });
    assert.ok(stored.ok && stored.data, JSON.stringify(stored));
    assert.equal(stored.data.meta.revision, edited.xhs.revision);
    assert.equal(stored.data.meta.width, 1080);
    assert.equal(stored.data.meta.height, 1440);
    const afterVideoEdit = await load();
    assert.equal(afterVideoEdit.xhs.cards.length, 4);
    assert.equal(afterVideoEdit.xhs.cards[0].title, "重生成前修改");
  }

  // Simulated multi-target delivery: local preview, partial failure, independent retry.
  await p.getByRole("button", { name: "小红书中文", exact: true }).click();
  await p.waitForSelector('.bilingual-workspace img[alt="小红书第1张"]');
  const beforeApprove = await load();
  if (beforeApprove.xhs.approval !== "approved") {
    await p.getByRole("button", { name: "核对此版", exact: true }).click();
    await waitStatus("已核对该平台当前版本");
  }
  doc = await load();
  assert.equal(doc.xhs.approval, "approved");
  assert.equal(doc.x.approval, "approved");
  await p.getByRole("button", { name: "本地交接", exact: true }).click();
  await p.waitForSelector(".bl-delivery");
  await p.locator('.bl-targets li[data-target="xiaohongshu-cn"] button').click();
  await p.waitForSelector(".bl-preview");
  assert.match(await p.locator(".bl-preview").innerText(), /本地预览/);
  assert.match(await p.locator(".bl-preview").innerText(), /未连接平台/);
  const requestsBeforeHandoff = chatPaths.length;
  await p.getByLabel("模拟 X 英文回执不一致").check();
  await p.getByRole("button", { name: "模拟交接已核对版本", exact: true }).click();
  await p.waitForFunction(() => (document.querySelector(".bl-delivery-status")?.textContent ?? "").includes("完成 1/2"));
  assert.equal(await p.locator('.bl-targets li[data-target="xiaohongshu-cn"]').getAttribute("data-state"), "done");
  assert.equal(await p.locator('.bl-targets li[data-target="x-en"]').getAttribute("data-state"), "rejected");
  await p.getByRole("button", { name: "重试未完成项", exact: true }).click();
  await p.waitForFunction(() => (document.querySelector(".bl-delivery-status")?.textContent ?? "").includes("完成 2/2"));
  assert.equal(await p.locator('.bl-targets li[data-target="xiaohongshu-cn"]').getAttribute("data-state"), "done");
  assert.equal(await p.locator('.bl-targets li[data-target="x-en"]').getAttribute("data-state"), "done");
  assert.match(await p.locator('.bl-targets li[data-target="xiaohongshu-cn"]').innerText(), /未重复提交/);
  assert.equal(chatPaths.length, requestsBeforeHandoff, "local handoff must not call any external service");
  const status = await invoke("bilingual-deliver", { id: docId, action: "status" });
  assert.ok(status.ok, JSON.stringify(status));
  assert.equal(status.data.journal.targets["xiaohongshu-cn"].state, "done");
  assert.equal(status.data.journal.targets["x-en"].state, "done");
  assert.equal(chatPaths.length, generationRequests);

  assert.deepEqual(pageErrors, []);
  assert.deepEqual(consoleErrors, []);
  await p.screenshot({ path: join(home, "bilingual.png") });
  console.log("Bilingual E2E passed: CN/X preview, edit isolation, lock, reorder, restore, 3:4 video mask/mute, simulated handoff retry.");
} finally {
  if (!p.isClosed()) {
    await p.screenshot({ path: join(home, "end.png") }).catch(() => undefined);
  }
  await app.close();
  llmServer.close();
}
