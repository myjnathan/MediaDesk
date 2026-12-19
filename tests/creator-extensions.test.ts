import assert from "node:assert/strict";
import test from "node:test";
import { bundledSkills, importSkill, selectSkills } from "../apps/desktop/src/main/creator-catalog.ts";
import { searchQuery, searchSources, research } from "../apps/desktop/src/main/creator-search.ts";

test("local creator skills use a bounded subset of pinned guides, toggles and explicit custom invocations", () => {
  const catalog = bundledSkills();
  assert.equal(catalog.length, 6);
  assert.ok(catalog.every(x => x.body.includes("name:") && /blob\/[a-f0-9]{40}\//.test(x.source)));
  assert.match(selectSkills(catalog, "小红书"), /Hook \+ visual impact/);
  const xhs = catalog.find(x => x.id === "baoyu-xhs-images")!;
  xhs.enabled = false;
  assert.doesNotMatch(selectSkills(catalog, "小红书"), /Hook/);
  assert.equal(selectSkills(catalog, "你好"), "");
  const skill = importSkill("---\r\nname: clarity\r\ndescription: 简明\r\n---\r\n只写两句");
  assert.equal(selectSkills([skill], "clarity"), "");
  assert.match(selectSkills([skill], "/clarity 写段介绍"), /只写两句/);
  assert.throws(() => importSkill("没有元数据"));
  assert.throws(() => importSkill("a".repeat(65537)));
});

test("search extracts only the requested topic and blocks personal data and negative instructions", () => {
  assert.equal(searchQuery("帮我搜索故宫，写一篇小红书", "auto"), "故宫");
  assert.equal(searchQuery("/search 上海博物馆", "auto"), "上海博物馆");
  assert.equal(searchQuery("搜索故宫", "off"), null);
  assert.equal(searchQuery("日记", "auto"), null);
  for (const unsafe of ["不要联网搜索故宫", "搜索我的密码", "记住我喜欢搜索猫", "搜索 foo@bar.com", "搜索 /Users/example"]) {
    assert.equal(searchQuery(unsafe, "auto"), null);
  }
});

test("DeepSeek Search and Brave keep credentials separate, bound results and reject unsafe links", async t => {
  const calls: Array<{url:string; init:RequestInit}> = [];
  t.mock.method(globalThis, "fetch", async (url:string, init: RequestInit) => {
    calls.push({ url, init });
    const result = { title: "示例", url: "https://example.org/a", snippet: "<b>公开</b>资料", date: "2026-01-01" };
    return Response.json({ results:[result, result, {...result, url:"javascript:alert(1)"}], web:{results:[result]} });
  });
  const unavailable = await research("deepseek", "故宫", "");
  assert.match(unavailable.notice, /密钥/);
  assert.equal(calls.length, 0);
  const sources = await searchSources("deepseek", "故宫", "demo");
  assert.equal(sources.length, 1);
  assert.equal(sources[0]?.snippet, "公开资料");
  assert.equal(calls[0]?.url, "https://api.deepseek.com/v1/tools/search");
  assert.equal(calls[0]?.init.redirect, "error");
  assert.deepEqual(JSON.parse(String(calls[0]?.init.body)), { query: "故宫", count: 5, need_content: false });
  assert.equal(new Headers(calls[0]?.init.headers).get("Authorization"), "Bearer demo");
  const result = await research("brave", "故宫", "other");
  assert.match(result.notice, /https:\/\/example.org/);
  assert.equal(new Headers(calls[1]?.init.headers).get("X-Subscription-Token"), "other");
  assert.equal(new Headers(calls[1]?.init.headers).get("Authorization"), null);
});
