import {createHash} from "node:crypto";
import {test} from "node:test";
import assert from "node:assert/strict";
import {citation} from "../apps/desktop/src/main/citation.ts";
import {
  LOCAL_PAGE_NAME,
  MAX_CITATION_PATH_CHARS,
  MAX_SELECTION_CHARS,
} from "../apps/desktop/src/main/side-page-policy.ts";

const URL_BASE = "https://example.org/article?key=secret#private";
const ARTICLE = "未选段落\n第二段原文\n结尾";
const SELECTION = "第二段原文";
const AT = new Date(0);

test("only trace selected text and strip request secrets", () => {
  const url = URL_BASE;
  const cite = (final: string, text: string) => citation(url, final, ARTICLE, text, new Date(0));
  const note = cite("https://example.org/story", SELECTION);
  assert.match(note, /第二段原文/);
  assert.match(note, /1970-01-01/);
  assert.match(note, /[a-f0-9]{64}/);
  assert.doesNotMatch(note, /未选段落|secret|private/);
  assert.ok(note.includes('原始页面 "https://example.org/article"'));
  assert.ok(note.includes('最终页面 "https://example.org/story"'));
  for (const bad of ["file:///tmp/sample", "https://other.org", "http://example.org"])
    assert.throws(() => cite(bad, SELECTION));
  assert.throws(() => cite(url, "不存在的内容"));
  assert.throws(() => cite(url, ""));
});

test("reports the first UTF-16 offset and SHA-256 of the exact article", () => {
  const article = "😀开头\n" + SELECTION + "\n结尾😀";
  const offset = "😀开头\n".length;
  assert.equal(offset, 5);
  const note = citation(URL_BASE, URL_BASE, article, SELECTION, new Date("2026-12-20T01:02:03.456Z"));
  assert.ok(note.includes("首处偏移 UTF-16 5\n"));
  const digest = createHash("sha256").update(article, "utf8").digest("hex");
  assert.ok(note.includes("SHA-256: " + digest));
  assert.ok(note.includes("读取时间 2026-12-20T01:02:03.456Z"));
  const repeated = citation(URL_BASE, URL_BASE, "甲选段乙选段", "选段", AT);
  assert.ok(repeated.includes("首处偏移 UTF-16 1\n"));
});

test("rejects non-HTTPS, cross-site, credentialed and malformed URLs", () => {
  const valid = (original: string, final: string) => citation(original, final, ARTICLE, SELECTION, AT);
  assert.doesNotThrow(() => valid(URL_BASE, "https://example.org/other?q=1#x"));
  assert.doesNotThrow(() => valid("https://example.org:443/a", "https://example.org/b"));
  assert.throws(() => valid(URL_BASE, "https://other.org/article"));
  assert.throws(() => valid("https://example.org.evil.test/article", URL_BASE));
  assert.throws(() => valid("http://example.org/article", URL_BASE));
  assert.throws(() => valid(URL_BASE, "http://example.org/article"));
  for (const bad of [
    "file:///etc/hosts",
    "javascript:alert(1)",
    "data:text/html,hello",
    "https://user:pass@example.org/article",
    "https://user@example.org/article",
    "https://:pass@example.org/article",
    "not a url",
    "",
  ]) {
    assert.throws(() => valid(bad, URL_BASE), new RegExp("citation:"), bad);
    assert.throws(() => valid(URL_BASE, bad), new RegExp("citation:"), bad);
  }
  assert.throws(() => valid("https://example.org/" + "a".repeat(MAX_CITATION_PATH_CHARS), URL_BASE));
  assert.throws(() => valid(URL_BASE, "https://example.org/" + "a".repeat(MAX_CITATION_PATH_CHARS)));
  assert.doesNotThrow(() => valid("https://example.org/" + "a".repeat(MAX_CITATION_PATH_CHARS - 1), URL_BASE));
});

test("accepts the local work page only as an identical pair", () => {
  const note = citation(LOCAL_PAGE_NAME, LOCAL_PAGE_NAME, ARTICLE, SELECTION, AT);
  assert.ok(note.includes('原始页面 "' + LOCAL_PAGE_NAME + '"'));
  assert.ok(note.includes('最终页面 "' + LOCAL_PAGE_NAME + '"'));
  assert.throws(() => citation(LOCAL_PAGE_NAME, URL_BASE, ARTICLE, SELECTION, AT));
  assert.throws(() => citation(URL_BASE, LOCAL_PAGE_NAME, ARTICLE, SELECTION, AT));
});

test("escapes BiDi and control characters instead of emitting them raw", () => {
  const codes = [0x202e, 0x200e, 0x200f, 0x2066, 0x2069, 0x85, 0x7f, 0x07, 0xfeff, 0x2028];
  const raw = codes.map(code => String.fromCharCode(code)).join("");
  const selection = "第二" + raw + "原文";
  const article = "前缀\n" + selection + "\n后缀";
  const note = citation(URL_BASE, URL_BASE, article, selection, AT);
  for (const char of raw) assert.ok(!note.includes(char), "raw char leaked");
  const backslash = String.fromCharCode(92);
  for (const code of codes) {
    const escaped = backslash + "u" + code.toString(16).padStart(4, "0");
    assert.ok(note.includes(escaped), escaped);
  }
  assert.ok(note.includes("第二"));
  assert.ok(note.includes("原文"));
});

test("enforces selection bounds and rejects selections absent from the article", () => {
  const max = "a".repeat(MAX_SELECTION_CHARS);
  assert.doesNotThrow(() => citation(URL_BASE, URL_BASE, "x" + max, max, AT));
  const tooLong = "a".repeat(MAX_SELECTION_CHARS + 1);
  assert.throws(() => citation(URL_BASE, URL_BASE, tooLong, tooLong, AT));
  assert.throws(() => citation(URL_BASE, URL_BASE, ARTICLE, "   ", AT));
  assert.throws(() => citation(URL_BASE, URL_BASE, ARTICLE, "不存在的段落", AT));
  assert.throws(() => citation(URL_BASE, URL_BASE, "", "选段", AT));
});

test("rejects invalid argument types and dates", () => {
  for (const bad of [undefined, null, 1, {}, []]) {
    assert.throws(() => citation(bad as string, URL_BASE, ARTICLE, SELECTION, AT));
    assert.throws(() => citation(URL_BASE, bad as string, ARTICLE, SELECTION, AT));
    assert.throws(() => citation(URL_BASE, URL_BASE, bad as string, SELECTION, AT));
    assert.throws(() => citation(URL_BASE, URL_BASE, ARTICLE, bad as string, AT));
  }
  assert.throws(() => citation(URL_BASE, URL_BASE, ARTICLE, SELECTION, new Date(NaN)));
  assert.throws(() => citation(URL_BASE, URL_BASE, ARTICLE, SELECTION, {} as Date));
});
