import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { createSmokeHome, invoke, launchSmoke } from "./smoke-app.mjs";

const { home, data, user } = await createSmokeHome("md-recovery-");
console.log("Isolated run", home);
const pages = JSON.parse(await readFile(new URL("../tests/fixtures/factory/holdout/response.txt", import.meta.url), "utf8"));
const XHS = {
  title: "雨天手机摄影避坑",
  body: "雨停后先找侧光，让人物与背景分开。手机放低一点，保持地平线水平。最后擦干镜头再按快门。",
  tags: ["摄影", "手机摄影", "雨天"], pages,
};
const X_TEXT = "Three framing habits for rain photos: find side light, lower the camera, and wipe the lens before you shoot.";
let mode = "normal";
let requestStarted = null;
let officialRequests = 0;
const server = createServer((request, response) => {
  let body = "";
  request.on("data", (chunk) => { body += chunk; });
  request.on("end", () => {
    let parsed = {};
    try { parsed = JSON.parse(body); } catch { parsed = {}; }
    const messages = Array.isArray(parsed.messages) ? parsed.messages : [];
    const storyInstructions = messages
      .filter((message) => message.role === "user")
      .map((message) => typeof message.content === "string" ? message.content : Array.isArray(message.content) ? message.content.map((part) => part?.text ?? "").join("") : "")
      .filter((text) => text.includes("官方结构化故事助手") || text.includes("英文X版本助手") || text.includes("上次输出未通过结构校验"));
    const latestStory = storyInstructions.at(-1) ?? "";
    if (!latestStory) {
      response.writeHead(400, { "content-type": "application/json" });
      response.end(JSON.stringify({ error: "legacy model loop is retired; expected official strict story prompt" }));
      return;
    }
    officialRequests += 1;
    if (mode === "hang") {
      requestStarted?.();
      return;
    }
    const english = latestStory.includes("英文X版本助手") || latestStory.includes("英文XJSON");
    const content = english ? JSON.stringify({ text: X_TEXT, posts: [X_TEXT] }) : JSON.stringify(XHS);
    const delta = (value, finish) => `data: ${JSON.stringify({ id: "recovery-strict", object: "chat.completion.chunk", choices: [{ index: 0, delta: value, finish_reason: finish }] })}\n\n`;
    response.writeHead(200, { "content-type": "text/event-stream" });
    response.end(delta({ role: "assistant", content }, null) + delta({}, "stop")
      + `data: ${JSON.stringify({ id: "recovery-strict", choices: [], usage: { prompt_tokens: 5, completion_tokens: 6, total_tokens: 11 } })}\n\ndata: [DONE]\n\n`);
  });
});
await new Promise((done) => server.listen(0, "127.0.0.1", done));
const port = server.address().port;
const firstGoal = "用这份提纲做小红书中文四页和英文 X 纯文字版本";
const interruptedGoal = "为街拍初学者做一组留白取景图文，正文180字以内";
let session = await launchSmoke({ home, data, user });
let { app, page } = session;
try {
  const configured = await invoke(page, "llm:set-config", { model: "recovery-fixture", apiKey: "fixture-local-key", baseUrl: `http://127.0.0.1:${port}/v1` });
  assert.ok(configured.ok, JSON.stringify(configured));
  const prompt = page.locator('textarea[aria-label="对话输入"]');
  await prompt.fill(firstGoal);
  await prompt.press("Enter");
  await page.waitForSelector(".workspace .stage-xhs .paper img", { timeout: 30000 });
  const savedList = await invoke(page, "studio:works", { op: "bilingual-list" });
  assert.ok(savedList.ok && savedList.data.length === 1, JSON.stringify(savedList));
  const docId = savedList.data[0].id;
  const revisionBefore = savedList.data[0].xhs.revision;
  assert.equal(officialRequests, 2, "initial official strict story uses exactly XHS and X requests");

  mode = "hang";
  const started = new Promise((resolve) => { requestStarted = resolve; });
  await prompt.fill(interruptedGoal);
  await prompt.press("Enter");
  await Promise.race([
    started,
    new Promise((_, reject) => setTimeout(() => reject(new Error("official story request did not start")), 15000)),
  ]);
  const proc = app.process();
  const exited = new Promise((resolve) => proc.once("exit", resolve));
  proc.kill("SIGKILL");
  await exited;
  session = await launchSmoke({ home, data, user });
  ({ app, page } = session);

  const stored = await invoke(page, "studio:works", { op: "bilingual-list" });
  assert.ok(stored.ok && stored.data.length === 1 && stored.data[0].id === docId, JSON.stringify(stored));
  assert.equal(stored.data[0].xhs.revision, revisionBefore);
  const beforeBlocked = officialRequests;
  const blocked = await invoke(page, "studio:works", { op: "story-bilingual", goal: interruptedGoal });
  assert.equal(blocked.ok, false);
  assert.equal(blocked.error.code, "CONFIRM_RETRY_REQUIRED");
  assert.match(blocked.error.message, /结果未知|计费|重试/);
  assert.equal(officialRequests, beforeBlocked, "unknown checkpoint must block duplicate paid requests");

  mode = "normal";
  const confirmed = await invoke(page, "studio:works", { op: "story-bilingual", goal: interruptedGoal, confirmRetry: true });
  assert.ok(confirmed.ok, JSON.stringify(confirmed));
  assert.equal(officialRequests, beforeBlocked + 2, "explicit confirmation uses one XHS request and one English X request");
  const saved = await invoke(page, "studio:works", {
    op: "bilingual-save", goal: interruptedGoal, edition: confirmed.data.edition,
    notice: confirmed.data.notice ?? "", sources: confirmed.data.sources ?? [],
  });
  assert.ok(saved.ok, JSON.stringify(saved));
  const after = await invoke(page, "studio:works", { op: "bilingual-list" });
  assert.ok(after.ok && after.data.length === 2, JSON.stringify(after));
  assert.ok(after.data.some((item) => item.id !== docId), "confirmed retry saves a second work");
  const original = after.data.find((item) => item.id === docId);
  assert.ok(original && original.xhs.revision === revisionBefore, "original saved work survives unchanged");
  assert.deepEqual(session.pageErrors, []);
  assert.deepEqual(session.consoleErrors, []);
  console.log("Recovery clean-slate E2E passed: official strict story saves; SIGKILL mid-generation preserves prior work; unknown blocks replay; explicit confirmation generates and saves a second work.");
} finally {
  server.close();
  if (app) await app.close().catch(() => undefined);
}
