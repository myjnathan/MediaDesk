import assert from "node:assert/strict";
import { createServer } from "node:http";
import { createSmokeHome, invoke, launchSmoke } from "./smoke-app.mjs";

const { home, data, user } = await createSmokeHome("md-recovery-");
console.log("Isolated run", home);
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
    if (mode === "hang") {
      requestStarted?.();
      return;
    }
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
  const pathsBeforeRetry = paths.length;
  const retryPrompt = page.locator('textarea[aria-label="对话输入"]');
  await retryPrompt.fill("为街拍初学者做一组留白取景图文，正文180字以内");
  await retryPrompt.press("Enter");
  await page.locator(".chat .reply p").filter({ hasText: /上次模型请求结果未知|避免重复扣费/ }).waitFor();
  assert.equal(paths.length, pathsBeforeRetry, "unknown checkpoint must block duplicate model calls");
  const after = await invoke(page, "studio:works", { op: "bilingual-list" });
  assert.ok(after.ok && after.data.length === 1 && after.data[0].id === docId, JSON.stringify(after));
  assert.equal(after.data[0].xhs.revision, revisionBefore);
  assert.deepEqual(session.pageErrors, []);
  assert.deepEqual(session.consoleErrors, []);
  console.log("Recovery clean-slate E2E passed: saved work survives SIGKILL, reopens, and unknown checkpoint blocks duplicate paid model calls.");
} catch (error) {
  if (page && !page.isClosed()) {
    console.log("RECOVERY FAILURE", await page.locator("body").innerText().then((text) => text.slice(-800)).catch(() => ""), session.pageErrors);
  }
  throw error;
} finally {
  server.close();
  if (app) await app.close().catch(() => undefined);
}
