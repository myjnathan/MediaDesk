import assert from "node:assert/strict";
import test from "node:test";
import { research, wikiSearchUrl } from "../apps/desktop/src/main/creator-search.ts";

test("wiki research ranks matching titles, keeps snippet matches and drops off-topic rows", async (t) => {
  t.mock.method(globalThis, "fetch", async () => Response.json({
    query: {
      search: [
        { title: "周末热门综艺", snippet: "本期嘉宾参加户外游戏。" },
        { title: "量子力学", snippet: "量子力学是物理学的分支。" },
        { title: "科普文章", snippet: '<span class="searchmatch">量子计算</span>使用量子比特。' },
        { title: "量子计算", snippet: "量子计算研究量子比特与量子算法。" },
      ],
    },
  }));
  const result = await research("wiki", "量子计算最新进展", "");
  assert.deepEqual(result.sources.map((source) => source.title), ["量子计算", "量子力学", "科普文章"]);
  assert.equal(JSON.stringify(result).includes("周末热门综艺"), false);
  assert.match(result.context, /量子计算/);
  assert.match(result.notice, /量子计算/);
});

test("wiki research reports no verified sources instead of returning only off-topic hits", async (t) => {
  t.mock.method(globalThis, "fetch", async () => Response.json({
    query: {
      search: [
        { title: "周末热门综艺", snippet: "本期嘉宾参加户外游戏。" },
        { title: "天气预报", snippet: "明日多云转晴。" },
      ],
    },
  }));
  const result = await research("wiki", "量子计算", "");
  assert.deepEqual(result.sources, []);
  assert.match(result.notice, /未找到相关资料/);
  assert.equal(result.context.includes("本期嘉宾"), false);
});

test("wiki research keeps short subjects and topic words while filtering unrelated rows", async (t) => {
  let rowTitle = "";
  t.mock.method(globalThis, "fetch", async () => Response.json({
    query: { search: [{ title: "周末热门综艺", snippet: "本期嘉宾参加户外游戏。" }, { title: "天气预报", snippet: "明日多云转晴。" }, { title: rowTitle, snippet: "相关主题条目。" }] },
  }));
  for (const [query, title] of [["AI 最新进展", "AI"], ["AI", "AI"], ["猫", "猫"], ["新闻", "新闻"], ["C++最新进展", "C++"]] as const) {
    rowTitle = title;
    const result = await research("wiki", query, "");
    assert.deepEqual(result.sources.map((source) => source.title), [title], `query ${query}`);
    assert.equal(JSON.stringify(result).includes("周末热门综艺"), false, `off-topic leaked for ${query}`);
  }
});

test("wiki research does not invent sources when the query has no usable topic terms", async (t) => {
  t.mock.method(globalThis, "fetch", async () => Response.json({
    query: { search: [{ title: "周末热门综艺", snippet: "本期嘉宾参加户外游戏。" }] },
  }));
  const result = await research("wiki", "?!…", "");
  assert.deepEqual(result.sources, []);
  assert.match(result.notice, /未找到相关资料/);
});

test("wiki research matches English subjects without matching short prefix words", async (t) => {
  let rowTitle = "";
  t.mock.method(globalThis, "fetch", async () => Response.json({
    query: {
      search: [
        { title: "A Weekend in Paris", snippet: "a quiet morning in the city." },
        { title: "Information about a trip", snippet: "In the information age, travel notes matter." },
        { title: rowTitle, snippet: "The subject entry." },
      ],
    },
  }));
  for (const [query, title] of [["Apple latest", "Apple"], ["internet", "Internet"]]) {
    rowTitle = title;
    const result = await research("wiki", query, "");
    assert.deepEqual(result.sources.map((source) => source.title), [title], `query ${query}`);
  }
});

test("E2E wiki endpoint override is opt-in and accepts only a loopback HTTP base URL", () => {
  const normal = new URL(wikiSearchUrl("量子 计算", {
    MEDIADESK_E2E: "0",
    MEDIADESK_E2E_WIKI_BASE_URL: "http://127.0.0.1:4321",
  } as NodeJS.ProcessEnv));
  assert.equal(normal.origin, "https://zh.wikipedia.org");
  assert.equal(normal.pathname, "/w/api.php");
  assert.equal(normal.searchParams.get("srsearch"), "量子 计算");

  for (const base of ["http://127.0.0.1:4321", "http://[::1]:4321"]) {
    const injected = new URL(wikiSearchUrl("量子 计算", {
      MEDIADESK_E2E: "1",
      MEDIADESK_E2E_WIKI_BASE_URL: base,
    } as NodeJS.ProcessEnv));
    assert.equal(injected.origin, new URL(base).origin);
    assert.equal(injected.pathname, "/w/api.php");
    assert.equal(injected.searchParams.get("action"), "query");
    assert.equal(injected.searchParams.get("list"), "search");
    assert.equal(injected.searchParams.get("format"), "json");
    assert.equal(injected.searchParams.get("srlimit"), "5");
    assert.equal(injected.searchParams.get("srsearch"), "量子 计算");
  }

  for (const base of [
    "https://127.0.0.1:4321",
    "http://example.com:4321",
    "http://user:pass@127.0.0.1:4321",
    "http://127.0.0.1:4321/other",
    "http://127.0.0.1:4321/?action=query",
    "not a url",
  ]) {
    assert.throws(
      () => wikiSearchUrl("量子计算", { MEDIADESK_E2E: "1", MEDIADESK_E2E_WIKI_BASE_URL: base } as NodeJS.ProcessEnv),
      `override must reject ${base}`,
    );
  }

  for (const invalid of [
    { MEDIADESK_E2E: "1" },
    { MEDIADESK_E2E: "1", MEDIADESK_E2E_WIKI_BASE_URL: "" },
    { MEDIADESK_E2E: "1", MEDIADESK_E2E_WIKI_BASE_URL: "   " },
    { MEDIADESK_E2E: "1", MEDIADESK_E2E_WIKI_BASE_URL: " http://127.0.0.1:4321 " },
  ]) {
    assert.throws(() => wikiSearchUrl("量子计算", invalid as NodeJS.ProcessEnv),
      "E2E without a valid loopback base must fail closed");
  }
});

test("invalid E2E wiki override fails closed without making any network request", async (t) => {
  const previousE2e = process.env.MEDIADESK_E2E;
  const previousBase = process.env.MEDIADESK_E2E_WIKI_BASE_URL;
  const fetchMock = t.mock.method(globalThis, "fetch", async () => {
    throw new Error("invalid loopback override must not call fetch");
  });
  try {
    process.env.MEDIADESK_E2E = "1";
    process.env.MEDIADESK_E2E_WIKI_BASE_URL = "https://example.com";
    const result = await research("wiki", "量子计算", "");
    assert.deepEqual(result.sources, []);
    assert.match(result.notice, /搜索失败/);
    assert.equal(fetchMock.mock.callCount(), 0);
  } finally {
    if (previousE2e === undefined) delete process.env.MEDIADESK_E2E;
    else process.env.MEDIADESK_E2E = previousE2e;
    if (previousBase === undefined) delete process.env.MEDIADESK_E2E_WIKI_BASE_URL;
    else process.env.MEDIADESK_E2E_WIKI_BASE_URL = previousBase;
  }
});
