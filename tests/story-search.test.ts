import assert from "node:assert/strict";
import test from "node:test";
import { research, searchNeed, searchQuery, searchSources } from "../apps/desktop/src/main/creator-search.ts";

test("searchNeed separates time-sensitive, explicit research, public knowledge and no-search requests", () => {
  assert.equal(searchNeed("总结本周相机发布动态，做成四张图"), "recent");
  assert.equal(searchNeed("今天北京天气怎么样"), "recent");
  assert.equal(searchNeed("帮我搜索故宫，写一篇小红书"), "explicit");
  assert.equal(searchNeed("/search 上海博物馆"), "explicit");
  assert.equal(searchNeed("介绍一下故宫的历史"), "background");
  assert.equal(searchNeed("什么是量子计算"), "background");
  assert.equal(searchNeed("故宫在哪里"), "background");
  for (const item of ["帮我润色我的原文", "本地整理今日新闻", "私有本周发布计划", "内部近期项目进展", "本周新闻，禁止联网", "离线搜索故宫", "帮我润色本周公司动态", "日记", "帮我做四张图", "你好"]) {
    assert.equal(searchNeed(item), "none", item);
  }
});

test("searchQuery finds public keywords across clauses and still blocks private, offline and rewrite requests when forced", () => {
  assert.equal(searchQuery("总结本周相机发布动态，做成四张图", "auto"), "本周相机发布动态");
  assert.equal(searchQuery("做成四张图，总结本周相机发布动态", "auto"), "本周相机发布动态");
  assert.equal(searchQuery("帮我做一张图，主题是本周相机发布动态", "auto"), "本周相机发布动态");
  assert.equal(searchQuery("帮我写一篇小红书，搜索一下故宫的资料", "auto"), "故宫");
  assert.equal(searchQuery("帮我搜索一下关于故宫的资料", "auto"), "故宫");
  assert.equal(searchQuery("搜索一下，主题是本周相机发布动态", "on"), "本周相机发布动态");
  assert.equal(searchQuery("故宫，搜索一下", "auto"), "故宫");
  assert.equal(searchQuery("帮我搜索故宫，写一篇小红书", "auto"), "故宫");
  assert.equal(searchQuery("/search 上海博物馆", "auto"), "上海博物馆");
  assert.equal(searchQuery("故宫", "on"), "故宫");
  assert.equal(searchQuery("本周相机发布动态", "off"), null);
  for (const item of ["帮我润色本周公司动态", "搜索我的原文", "离线搜索故宫", "内部资料 搜索一下", "翻译这篇原文 搜索一下", "别联网搜索故宫", "本地整理今日新闻", "私有本周发布计划", "日记"]) {
    assert.equal(searchQuery(item, "on"), null, "on:" + item);
    assert.equal(searchQuery(item, "auto"), null, "auto:" + item);
  }
});

test("research always returns sources and reads Brave page_age as the source date", async t => {
  const calls: Array<{ url: string; init: RequestInit }> = [];
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return Response.json({
      results: [{ title: "示例", url: "https://example.org/a", snippet: "<b>公开</b>资料", date: "2026-01-01" }],
      web: { results: [
        { title: "Brave 示例", url: "https://example.org/b", snippet: "摘要", page_age: "2026-02-03T08:30:00" },
        { title: "无效链接", url: "javascript:alert(1)", page_age: "2026-02-03T08:30:00" },
        { title: "纯日期", url: "https://example.org/c", page_age: "2026-03-04" },
      ] },
    });
  });
  const missing = await research("deepseek", "故宫", "");
  assert.match(missing.notice, /密钥/);
  assert.deepEqual(missing.sources, []);
  assert.equal(calls.length, 0);

  const brave = await research("brave", "故宫", "token");
  assert.equal(brave.sources.length, 2);
  assert.equal(brave.sources[0]?.date, "2026-02-03");
  assert.equal(brave.sources[1]?.date, "2026-03-04");
  assert.match(brave.notice, /https:\/\/example\.org\/b/);
  assert.ok(!JSON.stringify(brave).includes("token"));

  const deepseek = await research("deepseek", "故宫", "key");
  assert.deepEqual(deepseek.sources.map(source => source.url), ["https://example.org/a"]);
  assert.equal(deepseek.sources[0]?.date, "2026-01-01");
  assert.deepEqual(await searchSources("deepseek", "故宫", "key"), deepseek.sources);
});

test("research returns empty sources when nothing is found or the provider fails", async t => {
  t.mock.method(globalThis, "fetch", async () => Response.json({ query: { search: [] } }));
  const empty = await research("wiki", "故宫", "");
  assert.deepEqual(empty.sources, []);
  assert.match(empty.notice, /未找到/);
  t.mock.reset();
  t.mock.method(globalThis, "fetch", async () => { throw new Error("offline"); });
  const failed = await research("wiki", "故宫", "");
  assert.deepEqual(failed.sources, []);
  assert.match(failed.notice, /搜索失败/);
});

test("public time-bound briefs need dated evidence and only send the topic",()=>{
  for(const topic of ["本月天象","本周展览","今年流星雨"]){
    const goal="为初中生做一篇关于"+topic+"的小红书，四张图，正文 180 字以内";
    assert.equal(searchNeed(goal),"recent");
    assert.equal(searchQuery(goal,"auto",true),topic);
    assert.equal(searchQuery("我的"+goal,"auto",true),null);
  }
});

test("wiki why-questions keep results matching an exact title in the question and keep fallback otherwise", async t => {
  const rows = [
    { title: "综艺节目", snippet: "无关" },
    { title: "彩虹", snippet: "雨后光学现象" },
    { title: "电影", snippet: "无关" },
  ];
  t.mock.method(globalThis, "fetch", async () => Response.json({ query: { search: rows } }));
  const focused = await research("wiki", "为什么雨后有彩虹", "");
  assert.deepEqual(focused.sources.map(source => source.title), ["彩虹"]);

  t.mock.reset();
  t.mock.method(globalThis, "fetch", async () => Response.json({ query: { search: [{ title: "天气", snippet: "无关" }, { title: "光学", snippet: "无关" }] } }));
  const fallback = await research("wiki", "为什么天空是蓝色", "");
  assert.deepEqual(fallback.sources.map(source => source.title), ["天气", "光学"]);
});

test("story search extracts standalone question clauses and avoids sending full prompts when search is forced on",()=>{
  assert.equal(searchNeed("做一篇小红书图文，为什么冬天呼气有白雾"),"background");
  assert.equal(searchQuery("做一篇小红书图文，为什么冬天呼气有白雾","auto",true),"为什么冬天呼气有白雾");
  assert.equal(searchQuery("给初中生做一篇小红书图文，解释为什么雨后有彩虹。封面加三张内页，正文 180 字以内，让读者看图就能说出形成过程。","on",true),"为什么雨后有彩虹");
  assert.equal(searchQuery("总结今天的新闻，做成四张图","on",true),"今天的新闻");
  assert.equal(searchQuery("故宫","on",true),"故宫");
  assert.equal(searchQuery("帮我润色，为什么冬天呼气有白雾","on",true),null);
  assert.equal(searchQuery("不要联网，为什么冬天呼气有白雾","auto",true),null);
});
