import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { createSmokeHome, invoke, launchSmoke } from "./smoke-app.mjs";

const { home, data, user } = await createSmokeHome("md-official-story-");
const pages = JSON.parse(await readFile(resolve("tests/fixtures/factory/holdout/response.txt"), "utf8"));
const xhs = { title: "官方分支 Electron 雨天摄影", body: "先找侧光，再放低机位，最后擦干镜头。", tags: ["摄影", "雨天"], pages };
const xText = "Find side light, lower the camera, and wipe the lens before shooting in rain.";
let prompts = 0;
const cancelMode = process.env.MEDIADESK_OFFICIAL_STORY_SCENARIO === "cancel";
const unknownMode = process.env.MEDIADESK_OFFICIAL_STORY_SCENARIO === "unknown";
let firstArrived; const firstRequest = new Promise(resolve => { firstArrived = resolve; });
const server = createServer((request, response) => {
  let body = ""; request.on("data", chunk => { body += chunk; }); request.on("end", () => {
    const transcript = JSON.stringify(JSON.parse(body).messages ?? []);
    assert.ok(transcript.includes("官方结构化故事助手"), "must reach official strict story protocol");
    prompts += 1;
    if (cancelMode && prompts === 1) { firstArrived(); return; }
    if (unknownMode) { response.writeHead(500, { "content-type": "application/json" }); response.end('{"error":{"message":"fixture upstream unknown"}}'); return; }
    const reply = transcript.includes("英文X版本助手") ? JSON.stringify({ text: xText, posts: [xText] }) : JSON.stringify(xhs);
    const delta = (value, finish) => `data: ${JSON.stringify({ id: "official-story", object: "chat.completion.chunk", choices: [{ index: 0, delta: value, finish_reason: finish }] })}\n\n`;
    response.writeHead(200, { "content-type": "text/event-stream" });
    response.end(delta({ role: "assistant", content: reply }, null) + delta({}, "stop") + `data: ${JSON.stringify({ id: "official-story", choices: [], usage: { prompt_tokens: 2, completion_tokens: 2, total_tokens: 4 } })}\n\ndata: [DONE]\n\n`);
  });
});
await new Promise(done => server.listen(0, "127.0.0.1", done));
const baseUrl = `http://127.0.0.1:${server.address().port}/v1`;
const setup = await launchSmoke({ home, data, user });
assert.ok((await invoke(setup.page, "llm:set-config", { model: "fixture-chat", apiKey: "fixture-local-not-secret", baseUrl })).ok);
await setup.app.close();
const extraEnv = { MEDIADESK_DSH_OFFICIAL_NODE: process.env.MEDIADESK_DSH_OFFICIAL_NODE, MEDIADESK_DSH_OFFICIAL_ENTRY: process.env.MEDIADESK_DSH_OFFICIAL_ENTRY };
let app; let page;
try {
  ({ app, page } = await launchSmoke({ home, data, user, extraEnv }));
  if (unknownMode) {
    const failed = await invoke(page, "studio:works", { op: "story-bilingual", goal: "上游失败可能计费的官方故事" });
    assert.equal(failed.ok, false); assert.equal(failed.error?.code, "CONFIRM_RETRY_REQUIRED", JSON.stringify(failed));
    const before = prompts; assert.ok(before >= 1);
    const again = await invoke(page, "studio:works", { op: "story-bilingual", goal: "上游失败可能计费的官方故事" });
    assert.equal(again.ok, false); assert.equal(again.error?.code, "CONFIRM_RETRY_REQUIRED"); assert.equal(prompts, before, "unconfirmed retry must not call model");
    assert.equal((await invoke(page, "studio:works", { op: "bilingual-list" })).data.length, 0);
    console.log("Official story branch Electron unknown passed: explicit confirmation required, zero automatic retry or works.");
  } else if (cancelMode) {
    const pending = invoke(page, "studio:works", { op: "story-bilingual", goal: "在途取消的官方完整故事" });
    await firstRequest;
    assert.ok((await invoke(page, "studio:works", { op: "story-stop" })).ok);
    const stopped = await pending;
    assert.equal(stopped.ok, false); assert.match(stopped.error?.message ?? "", /已停止/);
    const listed = await invoke(page, "studio:works", { op: "bilingual-list" });
    assert.ok(listed.ok && listed.data.length === 0, "cancelled official story must not save");
    console.log("Official story branch Electron cancel passed: in-flight request stopped, zero works.");
  } else {
  const generated = await invoke(page, "studio:works", { op: "story-bilingual", goal: "雨天摄影的官方完整故事" });
  assert.ok(generated.ok, JSON.stringify(generated));
  assert.equal(prompts, 2); assert.equal(generated.data.edition.xhs.pages.length, 4); assert.equal(generated.data.edition.x.revision, 1);
  const saved = await invoke(page, "studio:works", { op: "bilingual-save", goal: "雨天摄影的官方完整故事", edition: generated.data.edition, notice: generated.data.notice, sources: generated.data.sources });
  assert.ok(saved.ok, JSON.stringify(saved));
  const loaded = await invoke(page, "studio:works", { op: "bilingual-load", id: saved.data.id });
  assert.ok(loaded.ok && loaded.data.xhs.revision === 1 && loaded.data.xhs.approval !== "approved" && loaded.data.x.revision === 1, JSON.stringify(loaded));
  console.log("Official story branch Electron passed: two strict prompts, complete four-page edition, saved unapproved.");
  }
} finally { await app?.close(); server.close(); }
