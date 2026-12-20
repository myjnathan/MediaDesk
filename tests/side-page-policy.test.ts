import assert from "node:assert/strict";
import test from "node:test";
import {
  clampPaneBounds,
  clipExcerpt,
  isAllowedPageRequest,
  isHttpsUrl,
  isValidSelection,
  LOCAL_PAGE_NAME,
  MAX_CITATION_PATH_CHARS,
  MAX_EXCERPT_CHARS,
  MAX_SELECTION_CHARS,
  sameHttpsOrigin,
} from "../apps/desktop/src/main/side-page-policy.ts";

test("allows only credential-free HTTPS page URLs", () => {
  for (const good of [
    "https://example.org/article?key=secret#part",
    "https://example.org:443/path",
    "https://sub.example.org/",
  ]) assert.equal(isHttpsUrl(good), true, good);
  for (const bad of [
    "http://example.org/",
    "file:///etc/hosts",
    "javascript:alert(1)",
    "data:text/html,hi",
    "https://user:pass@example.org/",
    "https://user@example.org/",
    "ftp://example.org/",
    "not a url",
    "",
    null,
    undefined,
    42,
    {},
  ]) assert.equal(isHttpsUrl(bad), false, String(bad));
});

test("compares HTTPS origins after default-port normalization", () => {
  assert.equal(sameHttpsOrigin("https://example.org/a?x=1", "https://example.org:443/b"), true);
  assert.equal(sameHttpsOrigin("https://example.org/a", "https://other.org/a"), false);
  assert.equal(sameHttpsOrigin("https://example.org/a", "https://sub.example.org/a"), false);
  assert.equal(sameHttpsOrigin("https://example.org/a", "http://example.org/a"), false);
  assert.equal(sameHttpsOrigin("https://user@example.org/a", "https://example.org/a"), false);
  assert.equal(sameHttpsOrigin("https://example.org/a", "file:///etc/hosts"), false);
  assert.equal(sameHttpsOrigin("bad", "bad"), false);
});

test("local pages allow only the exact page URL and block every other request", () => {
  const local = "data:text/html;charset=utf-8,abc";
  const policy = {local: true, url: local};
  assert.equal(isAllowedPageRequest(local, "mainFrame", policy), true);
  assert.equal(isAllowedPageRequest(local, "stylesheet", policy), true);
  assert.equal(isAllowedPageRequest(local + "x", "mainFrame", policy), false);
  assert.equal(isAllowedPageRequest("https://example.org/", "mainFrame", policy), false);
  assert.equal(isAllowedPageRequest("https://example.org/a.js", "script", policy), false);
  assert.equal(isAllowedPageRequest("file:///etc/hosts", "mainFrame", policy), false);
});

test("remote pages require HTTPS and keep main-frame requests same-origin", () => {
  const page = "https://example.org/article?key=secret#part";
  const policy = {local: false, url: page};
  assert.equal(isAllowedPageRequest("https://example.org/other", "mainFrame", policy), true);
  assert.equal(isAllowedPageRequest("https://example.org:443/other", "mainFrame", policy), true);
  assert.equal(isAllowedPageRequest("https://other.org/article", "mainFrame", policy), false);
  assert.equal(isAllowedPageRequest("https://user@example.org/article", "mainFrame", policy), false);
  assert.equal(isAllowedPageRequest("http://example.org/article", "mainFrame", policy), false);
  assert.equal(isAllowedPageRequest("file:///etc/hosts", "mainFrame", policy), false);
  assert.equal(isAllowedPageRequest("https://cdn.example.net/app.js", "script", policy), true);
  assert.equal(isAllowedPageRequest("https://cdn.example.net/photo.png", "image", policy), true);
  assert.equal(isAllowedPageRequest("http://cdn.example.net/app.js", "script", policy), false);
  assert.equal(isAllowedPageRequest("data:text/css,body{}", "stylesheet", policy), false);
  assert.equal(isAllowedPageRequest("file:///tmp/a.css", "stylesheet", policy), false);
  assert.equal(isAllowedPageRequest("https://user:pass@cdn.example.net/a.js", "script", policy), false);
});

test("clips excerpts to the exact citation digest boundary", () => {
  assert.equal(MAX_EXCERPT_CHARS, 16000);
  assert.equal(clipExcerpt("short"), "short");
  const exact = "a".repeat(MAX_EXCERPT_CHARS);
  assert.equal(clipExcerpt(exact), exact);
  const longer = exact + "tail";
  const clipped = clipExcerpt(longer);
  assert.equal(clipped.length, MAX_EXCERPT_CHARS);
  assert.equal(clipped, exact);
  assert.equal(clipExcerpt(longer, 4), "aaaa");
});

test("validates citation selection bounds before lookup", () => {
  assert.equal(MAX_SELECTION_CHARS, 1200);
  assert.equal(MAX_CITATION_PATH_CHARS, 1500);
  assert.equal(LOCAL_PAGE_NAME, "作品网页");
  assert.equal(isValidSelection("选段"), true);
  assert.equal(isValidSelection("a".repeat(MAX_SELECTION_CHARS)), true);
  assert.equal(isValidSelection("a".repeat(MAX_SELECTION_CHARS + 1)), false);
  assert.equal(isValidSelection(""), false);
  assert.equal(isValidSelection("   "), false);
  assert.equal(isValidSelection(null), false);
  assert.equal(isValidSelection(1200), false);
});

test("clamps side-pane bounds inside the window and rejects unsafe rectangles", () => {
  assert.deepEqual(clampPaneBounds({x: 10.4, y: 100.6, width: 300.2, height: 200.8}, 960, 640), {
    x: 10,
    y: 101,
    width: 300,
    height: 201,
  });
  assert.deepEqual(clampPaneBounds({x: 900, y: 600, width: 300, height: 200}, 960, 640), {
    x: 900,
    y: 600,
    width: 60,
    height: 40,
  });
  assert.deepEqual(clampPaneBounds({x: 0, y: 50, width: 1, height: 1}, 960, 640), {
    x: 0,
    y: 50,
    width: 1,
    height: 1,
  });
  for (const bad of [
    {x: -1, y: 60, width: 100, height: 100},
    {x: 10, y: 49, width: 100, height: 100},
    {x: 960, y: 60, width: 100, height: 100},
    {x: 10, y: 640, width: 100, height: 100},
    {x: 10, y: 60, width: 0, height: 100},
    {x: 10, y: 60, width: 100, height: 0},
    {x: 10, y: 60, width: NaN, height: 100},
    {x: "nope", y: 60, width: 100, height: 100},
    {x: 10, y: 60, width: 100},
    null,
    undefined,
  ]) assert.equal(clampPaneBounds(bad, 960, 640), null, JSON.stringify(bad));
  assert.equal(clampPaneBounds({x: 10, y: 60, width: 100, height: 100}, NaN, 640), null);
  assert.equal(clampPaneBounds({x: 10, y: 60, width: 100, height: 100}, 960, Infinity), null);
});
