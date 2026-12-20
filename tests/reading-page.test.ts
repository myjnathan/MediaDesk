import assert from "node:assert/strict";
import test from "node:test";
import {readingPage} from "../apps/desktop/src/main/reading-page.ts";

const SAMPLE = [
  "雨天手机摄影：四个机位",
  "封面：雨滴落在车窗上，先找反光与线条。",
  "案例一 街角撑伞",
  "蹲低一点，让伞面成为前景，留出人物走动的空间。",
  "案例二 橱窗倒影",
  "侧身贴近玻璃，避开自己的影子再按快门。",
  "四步避坑清单",
  "拍完先擦镜头，再检查曝光与水平，最后统一调色。",
].join("\n");

function articleOf(html: string) {
  const start = html.indexOf("<article");
  const end = html.indexOf("</article>");
  assert.ok(start >= 0 && end > start, "page must contain an article");
  return html.slice(start, end);
}

test("renders a semantic four-step reading path from the real page titles", () => {
  const html = readingPage(SAMPLE);
  assert.match(html, /^<!doctype html>/i);
  assert.match(html, /<html lang="zh-CN">/);
  assert.ok(html.includes('<nav class="reading-path" aria-label="阅读路径">'));
  assert.ok(html.includes('<span class="path-count">4 页</span>'));
  assert.match(html, /\.path-step:not\(:last-child\)::after/);
  const titles = [...html.matchAll(/<span class="step-title">([^<]*)<\/span><\/a>/g)].map(m => m[1]);
  assert.deepEqual(titles, [
    "雨天手机摄影：四个机位",
    "案例一 街角撑伞",
    "案例二 橱窗倒影",
    "四步避坑清单",
  ]);
  for (let i = 1; i <= 4; i++) assert.ok(html.includes(`<a href="#page-${i}">`));
  assert.equal((html.match(/class="path-step"/g) || []).length, 4);
});

test("pairs two lines per page and keeps every body line extractable in order", () => {
  const html = readingPage(SAMPLE);
  const article = articleOf(html);
  assert.equal((article.match(/<section class="page"/g) || []).length, 4);
  assert.equal((article.match(/<h1[\s>]/g) || []).length, 1);
  assert.equal((article.match(/<h2[\s>]/g) || []).length, 3);
  assert.equal((article.match(/<p>/g) || []).length, 4);
  const seen: string[] = [];
  for (const match of article.matchAll(/<(?:h1|h2|p)>([^<]*)<\/(?:h1|h2|p)>/g)) seen.push(match[1]);
  assert.deepEqual(seen, SAMPLE.split("\n"));
  assert.ok(article.indexOf("案例一 街角撑伞") < article.indexOf("蹲低一点，让伞面成为前景，留出人物走动的空间。"));
  assert.ok(!article.includes("reading-path"));
  assert.ok(!article.includes("aria-hidden"));
});

test("keeps odd trailing lines, blank titles and CRLF input intact per two-line page", () => {
  const html = readingPage("封面\r\n说明\r\n\r\n空标题正文\r\n尾页\r\n");
  const article = articleOf(html);
  assert.equal((article.match(/<section class="page"/g) || []).length, 3);
  assert.ok(article.includes(">封面</h1>"));
  assert.ok(article.includes("<p>说明</p>"));
  assert.ok(article.includes("<p>空标题正文</p>"));
  assert.ok(article.includes(">尾页</h2>"));
  const path = html.slice(html.indexOf("<nav"), html.indexOf("</nav>"));
  assert.deepEqual([...path.matchAll(/<span class="step-title">([^<]*)<\/span>/g)].map(m => m[1]), [
    "封面",
    "第 2 页",
    "尾页",
  ]);
  assert.equal((articleOf(readingPage("")).match(/<section/g) || []).length, 0);
});

test("escapes plain text so markup and attributes cannot become active", () => {
  const title = `封面 <script>alert("x")</script> & "图解"`;
  const body = `<img src="https://evil.example/x" onerror=alert(1)> 正文 & 说明`;
  const html = readingPage(`${title}\n${body}`);
  assert.ok(!/<script/i.test(html));
  assert.ok(!/<img/i.test(html));
  assert.ok(html.includes("&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; &quot;图解&quot;"));
  assert.ok(html.includes("&lt;img src=&quot;https://evil.example/x&quot; onerror=alert(1)&gt; 正文 &amp; 说明"));
  assert.equal((html.match(/<script/gi) || []).length, 0);
});

test("locks the offline page down with CSP and no network or script surface", () => {
  const html = readingPage(SAMPLE);
  assert.match(html, /<meta http-equiv="Content-Security-Policy" content="[^"]+">/);
  for (const directive of [
    "default-src 'none'",
    "script-src 'none'",
    "connect-src 'none'",
    "img-src 'none'",
    "media-src 'none'",
    "frame-src 'none'",
    "object-src 'none'",
    "style-src 'unsafe-inline'",
    "base-uri 'none'",
    "form-action 'none'",
  ]) {
    assert.ok(html.includes(directive), directive);
  }
  assert.ok(!/<(?:script|link|iframe|img|object|embed|form)\b/i.test(html));
  assert.ok(!/https?:\/\//i.test(html));
  assert.ok(!/\burl\s*\(/i.test(html));
  assert.equal((html.match(/<style>/g) || []).length, 1);
});

test("rejects non-string input instead of coercing it", () => {
  for (const bad of [undefined, null, 0, 123, true, {}, [], Symbol("x")]) {
    assert.throws(() => readingPage(bad as unknown as string), TypeError);
  }
  assert.throws(() => readingPage({toString: () => "伪造"} as unknown as string), TypeError);
});
