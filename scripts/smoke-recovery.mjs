import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createSmokeHome, invoke, launchSmoke } from "./smoke-app.mjs";

const { home, data, user } = await createSmokeHome("md-recovery-");
console.log("Isolated run", home);
const materialDir = join(home, "恢复素材");
await mkdir(materialDir, { recursive: true });
await writeFile(join(materialDir, "雨天补充.md"), "雨天侧光与倒影是本次核验过的现场要点。", "utf8");
const pages = JSON.parse(await (await import("node:fs/promises")).readFile(new URL("../tests/fixtures/factory/holdout/response.txt", import.meta.url), "utf8"));
const XHS = {
  title: "雨天手机摄影避坑",
  body: "雨停后先找侧光，让人物与背景分开。手机放低一点，保持地平线水平。最后擦干镜头再按快门。",
  tags: ["摄影", "手机摄影", "雨天"], pages,
};
const X_TEXT = "Three framing habits for rain photos: find side light, lower the camera, and wipe the lens before you shoot.";
let mode = "normal";
const paths = [];
let requestStarted = null;
let routerRequests = 0;
const directModelRequests = () => paths.length - routerRequests;
const server = createServer((request, response) => {
  let body = "";
  request.on("data", (chunk) => { body += chunk; });
  request.on("end", () => {
    paths.push(request.url ?? "");
    let parsed = {};
    try { parsed = JSON.parse(body); } catch { parsed = {}; }
    const messages = Array.isArray(parsed.messages) ? parsed.messages : [];
    const hasTools = Array.isArray(parsed.tools) && parsed.tools.length > 0;
    const hasToolResult = messages.some((message) => message.role === "tool");
    const agent = hasTools && parsed.tools.some((tool) => tool?.function?.name === "story_generate");
    const router = messages.some((message) => String(message.content ?? "").includes("对话路由器"));
    const routed = router || agent;
    if (mode === "hang" && !routed) {
      requestStarted?.();
      return;
    }
    if (mode === "network" && !routed) {
      requestStarted?.();
      request.socket.destroy();
      return;
    }
    response.writeHead(200, { "content-type": "application/json" });
    if (agent) {
      routerRequests += 1;
      const user = [...messages].reverse().find((message) => message.role === "user")?.content ?? "";
      response.end(JSON.stringify({ choices: [{ message: { role: "assistant", content: null, tool_calls: [{ id: "story_1", type: "function", function: { name: "story_generate", arguments: JSON.stringify({ goal: String(user) }) } }] } }] }));
    } else if (routed) {
      routerRequests += 1;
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
await new Promise((done) => server.listen(0, "127.0.0.1", done));
const port = server.address().port;
const goal = "用这份提纲做小红书中文四页和英文 X 纯文字版本";

let session = await launchSmoke({ home, data, user });
let { app, page } = session;
try {
  const configured = await invoke(page, "llm:set-config", { model: "recovery-fixture", apiKey: "fixture-local-key", baseUrl: "http://127.0.0.1:" + port + "/v1" });
  assert.ok(configured.ok, JSON.stringify(configured));
  const prompt = page.locator('textarea[aria-label="对话输入"]');
  await prompt.fill(goal);
  await prompt.press("Enter");
  await page.waitForSelector(".workspace .stage-xhs .paper img", { timeout: 30000 });
  const savedList = await invoke(page, "studio:works", { op: "bilingual-list" });
  assert.ok(savedList.ok && savedList.data.length === 1, JSON.stringify(savedList));
  const docId = savedList.data[0].id;
  const revisionBefore = savedList.data[0].xhs.revision;
  const pathsBefore = paths.length;

  mode = "hang";
  const started = new Promise((resolve) => { requestStarted = resolve; });
  await prompt.fill("为街拍初学者做一组留白取景图文，正文180字以内");
  await prompt.press("Enter");
  await Promise.race([
    started,
    new Promise((_, reject) => setTimeout(() => reject(new Error("model request did not start")), 15000)),
  ]);
  const proc = app.process();
  const exited = new Promise((resolve) => proc.once("exit", resolve));
  proc.kill("SIGKILL");
  await exited;
  console.log("Interrupted mid-generation after request", paths.length - pathsBefore);
  session = await launchSmoke({ home, data, user });
  ({ app, page } = session);

  const stored = await invoke(page, "studio:works", { op: "bilingual-list" });
  assert.ok(stored.ok && stored.data.length === 1 && stored.data[0].id === docId, JSON.stringify(stored));
  assert.equal(stored.data[0].xhs.revision, revisionBefore);
  await page.waitForSelector(".savedList button");
  await page.locator(".savedList button").filter({ hasText: "雨天手机摄影避坑" }).click();
  await page.waitForSelector(".workspace .stage-xhs .paper img");
  await page.click('button[aria-label="新对话"]');
  await page.waitForSelector(".emptyWork");

  mode = "normal";
  const directBeforeRetry = directModelRequests();
  const retryPrompt = page.locator('textarea[aria-label="对话输入"]');
  await retryPrompt.fill("为街拍初学者做一组留白取景图文，正文180字以内");
  await retryPrompt.press("Enter");
  await page.locator(".chat .reply p").filter({ hasText: /上次模型请求结果未知|避免重复扣费/ }).waitFor();
  assert.equal(directModelRequests(), directBeforeRetry, "unknown checkpoint must block duplicate model calls");
  const retryGroup = page.getByRole("group", { name: "确认重试生成" });
  await retryGroup.waitFor();
  const acknowledge = page.getByRole("checkbox", { name: /我已核对模型用量/ });
  const confirmButton = page.getByRole("button", { name: "确认重试", exact: true });
  assert.equal(await acknowledge.isChecked(), false);
  assert.equal(await confirmButton.isDisabled(), true, "retry must stay disabled until explicit acknowledgment");
  await page.screenshot({ path: `${home}/recovery-confirm-retry-disabled.png` });
  await acknowledge.check();
  assert.equal(await confirmButton.isEnabled(), true);
  await page.screenshot({ path: `${home}/recovery-confirm-retry.png` });
  assert.equal(directModelRequests(), directBeforeRetry, "checking acknowledgment alone must not send a request");
  await confirmButton.click();
  await page.locator(".chat .reply p").filter({ hasText: /已完成小红书四页图文与英文 X 版本/ }).waitFor({ timeout: 30000 });
  assert.ok(directModelRequests() > directBeforeRetry, "confirmed retry must call the model again");
  assert.equal(await retryGroup.count(), 0, "success must remove the confirmation controls");
  assert.equal(await page.locator(".chat .user").count(), 1, "confirmed retry must not append another user bubble");
  const afterConfirm = await invoke(page, "studio:works", { op: "bilingual-list" });
  assert.ok(afterConfirm.ok && afterConfirm.data.length === 2, JSON.stringify(afterConfirm));
  assert.ok(afterConfirm.data.some((item) => item.id !== docId), "confirmed retry must save a new work");
  const after = await invoke(page, "studio:works", { op: "bilingual-list" });
  assert.ok(after.ok, JSON.stringify(after));
  const original = after.data.find((item) => item.id === docId);
  assert.ok(original, "original saved work must remain");
  assert.equal(original.xhs.revision, revisionBefore);
  await page.screenshot({ path: `${home}/recovery-confirm-retry-after.png` });

  const nav = (name) => page.locator(".md-nav button").filter({ hasText: name }).click();
  const uiButton = (name) => page.getByRole("button", { name, exact: true });
  await nav("资料");
  await page.waitForSelector(".archive-shell");
  await page.locator(".archive-rail button").filter({ hasText: "接入文件夹" }).click();
  const attachDialog = page.locator('.md-dialog[aria-label="接入文件夹"]');
  await attachDialog.waitFor();
  await attachDialog.getByRole("textbox", { name: "文件夹路径" }).fill(materialDir);
  await attachDialog.getByRole("button", { name: "接入", exact: true }).click();
  await attachDialog.waitFor({ state: "detached" });
  await page.locator(".md-toast").filter({ hasText: "已只读接入《恢复素材》" }).waitFor();
  await page.locator(".archive-item").filter({ hasText: "雨天补充.md" }).click();
  await page.locator(".archive-sheet h1").filter({ hasText: "雨天补充.md" }).waitFor();
  await uiButton("引用到对话").click();
  const materialChip = page.locator(".md-ref-chip").filter({ hasText: "雨天补充.md" });
  await materialChip.waitFor();

  mode = "network";
  const failStarted = new Promise((resolve) => { requestStarted = resolve; });
  const promptAfterAttach = page.locator('textarea[aria-label="对话输入"]');
  await promptAfterAttach.fill("为街拍初学者做一组雨天反光构图图文，正文180字以内");
  const sendAfterAttach = page.locator(".composer button.send");
  await sendAfterAttach.waitFor();
  assert.equal(await sendAfterAttach.isEnabled(), true, "new pending-revoke request must be enabled");
  await sendAfterAttach.click();
  await Promise.race([
    failStarted,
    new Promise((_, reject) => setTimeout(() => reject(new Error("network failure request did not start")), 15000)),
  ]);
  await retryGroup.waitFor({ timeout: 30000 });
  assert.equal(await acknowledge.isChecked(), false);
  assert.equal(await confirmButton.isDisabled(), true);
  const requestsAfterFailure = paths.length;

  await nav("资料");
  await page.waitForSelector(".archive-shell");
  await page.locator(".archive-rail button").filter({ hasText: "来源与授权" }).click();
  await page.locator(".archive-answer-item").filter({ hasText: "恢复素材" }).click();
  await uiButton("撤销授权").click();
  await page.locator(".md-toast").filter({ hasText: "已撤销文件夹授权" }).waitFor();
  await materialChip.waitFor({ state: "detached" });
  assert.equal(await page.locator(".md-ref-chip").count(), 0, "revoked material must leave the composer");
  assert.equal(await retryGroup.count(), 0, "invalidated pending confirm must disappear");
  assert.match(await page.locator(".chat").innerText(), /引用资料授权已变更|原待确认目标已失效/);
  assert.equal(paths.length, requestsAfterFailure, "revocation must not send another model request");
  assert.deepEqual(session.pageErrors, []);
  assert.deepEqual(session.consoleErrors, []);
  console.log("Recovery clean-slate E2E passed: saved work survives SIGKILL, unknown blocks automatic paid replay, explicit confirmation reuses the same goal, and revoking a pending material removes its chip and invalidates the retry group.");
} catch (error) {
  if (page && !page.isClosed()) {
    const chat = await page.locator(".chat").innerText().catch(() => "");
    console.log("RECOVERY FAILURE chat", chat.slice(-800), "body", await page.locator("body").innerText().then((text) => text.slice(-800)).catch(() => ""), session.pageErrors);
  }
  throw error;
} finally {
  server.close();
  if (app) await app.close().catch(() => undefined);
}
