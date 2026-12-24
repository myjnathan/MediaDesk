import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { createSmokeHome, invoke, launchSmoke } from "./smoke-app.mjs";

const pages = JSON.parse(await readFile(resolve("tests/fixtures/factory/holdout/response.txt"), "utf8"));
const searchQueries = [];
const searchPaths = [];
const wikiServer = createServer((request, response) => {
  const url = new URL(request.url ?? "/", "http://127.0.0.1");
  searchPaths.push(url.pathname);
  const query = url.searchParams.get("srsearch") ?? "";
  if (url.pathname !== "/w/api.php") {
    response.writeHead(404);
    response.end();
    return;
  }
  searchQueries.push(query);
  if (query.includes("木星")) {
    response.writeHead(503, { "content-type": "application/json" });
    response.end(JSON.stringify({ error: "fixture wiki unavailable" }));
    return;
  }
  response.writeHead(200, { "content-type": "application/json" });
  // A local HTTP fixture, not a model stub: the app performs its normal wiki fetch and relevance filter.
  const rows = query.includes("量子计算")
    ? [
        { title: "周末热门综艺", snippet: "本期嘉宾参加户外游戏。" },
        { title: "量子计算", snippet: "量子计算研究量子比特与量子算法。" },
        { title: "科普文章", snippet: '<span class="searchmatch">量子计算</span>使用量子比特。' },
        { title: "天气预报", snippet: "明日多云转晴。" },
      ]
    : [
        { title: "周末热门综艺", snippet: "本期嘉宾参加户外游戏。" },
        { title: "天气预报", snippet: "明日多云转晴。" },
      ];
  response.end(JSON.stringify({ query: { search: rows } }));
});
await new Promise((done) => wikiServer.listen(0, "127.0.0.1", done));
const wikiPort = wikiServer.address().port;

const llmServer = createServer((request, response) => {
  let body = "";
  request.on("data", (chunk) => { body += chunk; });
  request.on("end", () => {
    let parsed = {};
    try { parsed = JSON.parse(body); } catch { parsed = {}; }
    const messages = Array.isArray(parsed.messages) ? parsed.messages : [];
    const hasTools = Array.isArray(parsed.tools) && parsed.tools.length > 0;
    const toolResults = messages.filter((message) => message.role === "tool").length;
    const agent = hasTools && parsed.tools.some((tool) => tool?.function?.name === "story_generate");
    const mars = JSON.stringify(messages).includes("火星");
    const title = mars ? "冷门火星取样返回" : "量子计算最新进展";
    const queries = mars
      ? ["冷门火星取样返回", "冷门木星取样返回", "冷门火星取样返回"]
      : ["量子计算最新进展"];
    const text = mars
      ? "Notes on the cold Mars sample return topic based on the local search fixture."
      : "Notes on quantum computing progress based on the verified local sources.";
    const latestStory = messages
      .filter((message) => message.role === "user")
      .map((message) => typeof message.content === "string" ? message.content : Array.isArray(message.content) ? message.content.map((part) => part?.text ?? "").join("") : "")
      .filter((item) => item.includes("官方结构化故事助手") || item.includes("英文X版本助手") || item.includes("上次输出未通过结构校验")).at(-1) ?? "";
    if (latestStory) {
      const english = latestStory.includes("英文X版本助手") || latestStory.includes("英文XJSON");
      const content = english ? JSON.stringify({ text, posts: [text] }) : JSON.stringify({
        title,
        body: mars
          ? "关于冷门火星取样返回的本地中文正文，仅基于检索结果并保留资料缺口说明。"
          : "关于量子计算最新进展的本地中文正文，仅基于检索结果并解释量子比特与量子算法。",
        tags: ["科普", "本地样本"],
        pages,
      });
      const delta = (value, finish) => `data: ${JSON.stringify({ id: "search-strict", object: "chat.completion.chunk", choices: [{ index: 0, delta: value, finish_reason: finish }] })}\n\n`;
      response.writeHead(200, { "content-type": "text/event-stream" });
      response.end(delta({ role: "assistant", content }, null) + delta({}, "stop")
        + `data: ${JSON.stringify({ id: "search-strict", choices: [], usage: { prompt_tokens: 5, completion_tokens: 6, total_tokens: 11 } })}\n\ndata: [DONE]\n\n`);
      return;
    }
    response.writeHead(200, { "content-type": "application/json" });
    if (agent) {
      const user = [...messages].reverse().find((message) => message.role === "user")?.content ?? "";
      response.end(JSON.stringify({ choices: [{ message: { role: "assistant", content: null, tool_calls: [{ id: "story_1", type: "function", function: { name: "story_generate", arguments: JSON.stringify({ goal: String(user) }) } }] } }] }));
      return;
    } else if (messages.some((message) => String(message.content ?? "").includes("对话路由器"))) {
      const user = [...messages].reverse().find((message) => message.role === "user")?.content ?? "";
      response.end(JSON.stringify({ choices: [{ message: { role: "assistant", content: JSON.stringify({ action: "story.generate", goal: String(user).split("用户消息：\n").pop() }) } }] }));
      return;
    } else if (hasTools && toolResults < queries.length) {
      const query = queries[toolResults];
      response.end(JSON.stringify({
        choices: [{
          message: {
            role: "assistant",
            content: null,
            tool_calls: [{
              id: "call_1",
              type: "function",
              function: { name: "research", arguments: JSON.stringify({ query }) },
            }],
          },
        }],
      }));
      return;
    }
    const content = hasTools
      ? JSON.stringify({
          xhs: {
            title,
            body: mars
              ? "关于冷门火星取样返回的本地中文正文，仅基于检索结果并保留资料缺口说明。"
              : "关于量子计算最新进展的本地中文正文，仅基于检索结果并解释量子比特与量子算法。",
            tags: ["科普", "本地样本"],
            pages,
          },
        })
      : JSON.stringify({ text, posts: [text] });
    response.end(JSON.stringify({ choices: [{ message: { role: "assistant", content } }] }));
  });
});
await new Promise((done) => llmServer.listen(0, "127.0.0.1", done));
const llmPort = llmServer.address().port;

const { home, data, user } = await createSmokeHome("md-search-relevance-");
console.log("Isolated run", home);
const { app, page, pageErrors, consoleErrors } = await launchSmoke({
  home, data, user,
  extraEnv: { MEDIADESK_E2E_WIKI_BASE_URL: `http://127.0.0.1:${wikiPort}` },
});
const nav = (name) => page.locator(".md-nav button").filter({ hasText: name }).click();
const prompt = page.locator('textarea[aria-label="对话输入"]');
const detail = page.locator('.md-dialog[aria-label="作品详情"]');
const closeDetail = () => detail.locator('button[aria-label="关闭"]').click();

async function generate(goal, expectedTitle) {
  await prompt.fill(goal);
  await prompt.press("Enter");
  await page.waitForFunction(
    (title) => document.querySelector(".chat")?.textContent?.includes(title) &&
      !document.querySelector('textarea[aria-label="对话输入"]')?.disabled,
    expectedTitle,
    { timeout: 30000 },
  );
  assert.equal(await page.locator(".chat .result").count() >= 1, true);
}

async function openDetail(title) {
  await nav("作品");
  await page.waitForSelector(".work-row");
  await page.locator(".work-row").filter({ hasText: title }).locator(".work-row-main").click();
  await detail.waitFor();
  await detail.getByText(title, { exact: true }).first().waitFor();
}

async function revealSourceBottom() {
  await detail.locator(".md-dialog-body").evaluate((node) => { node.scrollTop = node.scrollHeight; });
  await page.waitForTimeout(120);
}

async function assertAboveFooter(locator, label) {
  const box = await locator.boundingBox();
  const footer = await detail.locator(".detail-footer").boundingBox();
  assert.ok(box && footer, `${label} layout box missing`);
  assert.ok(box.y + box.height <= footer.y + 1, `${label} is obscured by sticky footer`);
}

try {
  const configured = await invoke(page, "llm:set-config", {
    model: "search-fixture",
    apiKey: "fixture-local-key",
    baseUrl: `http://127.0.0.1:${llmPort}/v1`,
  });
  assert.ok(configured.ok, JSON.stringify(configured));

  await generate(
    "请联网搜索量子计算最新进展，做一篇小红书四页图文和英文 X 版本",
    "量子计算最新进展",
  );
  assert.ok(searchQueries.some((query) => query.includes("量子计算")), JSON.stringify(searchQueries));
  await openDetail("量子计算最新进展");
  assert.match(await detail.innerText(), /引用来源 2 条/);
  const sourceLines = await detail.locator(".source-line").allInnerTexts();
  assert.equal(sourceLines.length, 2, JSON.stringify(sourceLines));
  assert.ok(sourceLines.some((line) => line.includes("量子计算")), JSON.stringify(sourceLines));
  assert.ok(sourceLines.some((line) => line.includes("科普文章")), JSON.stringify(sourceLines));
  assert.equal((await detail.innerText()).includes("周末热门综艺"), false);
  assert.equal((await detail.innerText()).includes("天气预报"), false);
  await revealSourceBottom();
  await assertAboveFooter(detail.locator(".source-line").last(), "last relevant source");
  await page.screenshot({ path: `${home}/search-relevance-sources.png` });
  await closeDetail();

  await nav("创作");
  await page.locator('button[aria-label="新对话"]').click();
  await prompt.waitFor({ state: "visible" });
  const beforeGapResults = await page.locator(".chat .result").count();
  await generate(
    "请联网搜索冷门火星取样返回，做一篇小红书四页图文和英文 X 版本",
    "冷门火星取样返回",
  );
  assert.ok(searchQueries.some((query) => query.includes("火星")), JSON.stringify(searchQueries));
  assert.ok(searchQueries.length >= 2, JSON.stringify(searchQueries));
  assert.equal(await page.locator(".chat .result").count() > beforeGapResults, true);
  await openDetail("冷门火星取样返回");
  const gapText = await detail.innerText();
  assert.match(gapText, /引用来源 0 条/);
  assert.match(gapText, /暂无外部引用来源/);
  assert.match(gapText, /维基百科 · 未找到相关资料/);
  assert.equal((gapText.match(/未找到相关资料/g) ?? []).length, 1, "no-result notice must not duplicate");
  assert.equal(await detail.locator(".source-line").count(), 0);
  assert.equal(gapText.includes("周末热门综艺"), false);
  assert.equal(gapText.includes("天气预报"), false);
  assert.equal(/\[\d+\]/.test(gapText), false);
  await revealSourceBottom();
  const gapNotice = detail.locator("p").filter({ hasText: "维基百科 · 未找到相关资料" });
  assert.equal(await gapNotice.count(), 1);
  await gapNotice.waitFor({ state: "visible" });
  await assertAboveFooter(gapNotice, "no-result notice");
  await page.screenshot({ path: `${home}/search-relevance-gap.png` });

  assert.ok(searchPaths.length >= 2 && searchPaths.every((path) => path === "/w/api.php"), JSON.stringify(searchPaths));
  assert.equal(searchQueries.filter((query) => query.includes("量子计算")).length, 1, JSON.stringify(searchQueries));
  assert.equal(searchQueries.filter((query) => query.includes("火星")).length, 1, JSON.stringify(searchQueries));
  assert.equal(searchQueries.filter((query) => query.includes("木星")).length, 0, JSON.stringify(searchQueries));
  assert.equal(searchQueries.length, 2, JSON.stringify(searchQueries));
  assert.deepEqual(pageErrors, []);
  assert.deepEqual(consoleErrors, []);
  console.log("Search relevance E2E passed: loopback wiki HTTP filters relevant sources and shows a truthful no-result gap.", JSON.stringify(searchQueries));
} finally {
  if (!page.isClosed()) await page.screenshot({ path: `${home}/search-relevance-end.png` }).catch(() => undefined);
  await app.close().catch(() => undefined);
  await new Promise((done) => wikiServer.close(done));
  await new Promise((done) => llmServer.close(done));
}
