import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import {
  ArticleImportError,
  MAX_ARTICLE_HTML_BYTES,
  convertArticleHtml,
} from "../packages/core/src/import/index.ts";
import { createArticleImportHandlers } from "../apps/desktop/src/main/handlers-article-import.ts";
import type { DesktopIpcDependencies } from "../apps/desktop/src/main/index.ts";
import type { ArticleImportPreviewResponse } from "../apps/desktop/src/shared/ipc-contract.ts";
import { REPO_ROOT, expectError, expectOk } from "./helpers/ipc-base-harness.ts";

const WECHAT_HTML = [
  "<html><head>",
  "<title>回退标题</title>",
  '<meta property="og:title" content="真正的标题">',
  '<style>.wx{color:#000}</style>',
  "<script>window.scraped = true;</script>",
  "</head><body>",
  '<section style="margin:0"><section class="wx">',
  "<h2>第一章</h2>",
  '<p class="wx">你好 &amp; 世界 &lt;3&amp; 朋友</p>',
  "<ul><li>第一条<ul><li>嵌套</li></ul></li><li>第二条</li></ul>",
  "<blockquote><p>引用句子</p></blockquote>",
  '<pre><code class="language-ts">const n = 1;\n</code></pre>',
  '<p><a href="https://example.com/post">参考链接</a></p>',
  '<img src="data:image/png;base64,iVBORw0KGgo=" alt="内嵌">',
  '<img src="https://cdn.example.com/remote.png" alt="远程">',
  "</section></section>",
  "</body></html>",
].join("\n");

function handlerFor(name: "studio:article-import-preview" | "studio:article-import-create", deps: unknown) {
  const handlers = createArticleImportHandlers(deps as DesktopIpcDependencies);
  return handlers[name]!;
}

test("convertArticleHtml maps a WeChat-style page to deterministic markdown", () => {
  const first = convertArticleHtml(WECHAT_HTML);
  const second = convertArticleHtml(WECHAT_HTML);
  assert.deepEqual(second, first);

  assert.equal(first.title, "真正的标题");
  assert.equal(first.markdown.includes("<section"), false);
  assert.equal(first.markdown.includes("style="), false);
  assert.equal(first.markdown.includes("class="), false);
  assert.equal(first.markdown.includes("window.scraped"), false);
  assert.equal(first.markdown.includes("color:#000"), false);
  assert.equal(first.markdown.includes("## 第一章"), true);
  assert.equal(first.markdown.includes("你好 & 世界 <3& 朋友"), true);
  assert.equal(first.markdown.includes("- 第一条"), true);
  assert.equal(first.markdown.includes("  - 嵌套"), true);
  assert.equal(first.markdown.includes("> 引用句子"), true);
  assert.equal(first.markdown.includes("```ts\nconst n = 1;\n```"), true);
  assert.equal(first.markdown.includes("[参考链接](https://example.com/post)"), true);

  assert.deepEqual(first.counts, {
    headings: 1,
    paragraphs: 3,
    images: 2,
    lists: 2,
    quotes: 1,
    codeBlocks: 1,
    links: 1,
  });
  assert.deepEqual(first.warnings, []);
});

test("convertArticleHtml separates embedded and remote image candidates", () => {
  const { images } = convertArticleHtml(WECHAT_HTML);
  const [embedded, remote] = images;
  assert.equal(embedded!.kind, "data");
  assert.equal(embedded!.mime, "image/png");
  assert.equal(embedded!.importable, true);
  assert.match(embedded!.contentHash, /^[0-9a-f]{64}$/);
  assert.equal(remote!.kind, "remote");
  assert.equal(remote!.importable, false);
  assert.equal(remote!.contentHash, "");
});

test("convertArticleHtml falls back to h1 then title and warns on unknown tags", () => {
  const heading = convertArticleHtml("<h1>主标题</h1><p>正文</p>");
  assert.equal(heading.title, "主标题");
  const titled = convertArticleHtml("<title>页面标题</title><p>正文</p>");
  assert.equal(titled.title, "页面标题");

  const unknown = convertArticleHtml('<p>前文</p><custom-widget>小部件文字</custom-widget>');
  assert.equal(unknown.warnings.length, 1);
  assert.equal(unknown.warnings[0]!.code, "UNKNOWN_TAG");
  assert.equal(unknown.warnings[0]!.tag, "custom-widget");
  assert.equal(unknown.warnings[0]!.text, "小部件文字");
  assert.match(unknown.warnings[0]!.message, /未识别的标签 <custom-widget>/);
  assert.equal(unknown.markdown.includes("小部件文字"), true);
});

test("convertArticleHtml rejects empty and oversized input with typed errors", () => {
  for (const empty of ["", "   ", "\n\t"]) {
    assert.throws(
      () => convertArticleHtml(empty),
      (error: unknown) => error instanceof ArticleImportError && error.code === "ARTICLE_IMPORT_EMPTY",
    );
  }
  const oversized = `<p>${"x".repeat(MAX_ARTICLE_HTML_BYTES)}</p>`;
  assert.throws(
    () => convertArticleHtml(oversized),
    (error: unknown) => error instanceof ArticleImportError && error.code === "ARTICLE_IMPORT_TOO_LARGE",
  );
});

test("the import domain never imports an HTTP client or fetches remotes", () => {
  const dir = path.join(REPO_ROOT, "packages/core/src/import");
  const forbidden = /(?:from\s+["']node:https?["']|require\(["']https?["']|from\s+["']axios["']|\bfetch\s*\()/;
  for (const file of fs.readdirSync(dir)) {
    if (!file.endsWith(".ts")) continue;
    const source = fs.readFileSync(path.join(dir, file), "utf8");
    assert.equal(forbidden.test(source), false, `${file} must stay offline`);
  }
});

test("article import handlers preview and create through the drafts funnel", async () => {
  const created: Array<{ title?: string; markdown?: string }> = [];
  const runtime = {
    createDraft: async (input: { title?: string; markdown?: string }) => {
      created.push(input);
      return { id: "draft-article", title: input.title ?? "", markdown: input.markdown ?? "" };
    },
  };
  const preview = handlerFor("studio:article-import-preview", { runtime });
  const create = handlerFor("studio:article-import-create", { runtime });

  const data = expectOk<ArticleImportPreviewResponse>(await preview({ html: WECHAT_HTML }));
  assert.equal(data.title, "真正的标题");
  assert.equal(data.markdown.startsWith("## 第一章"), true);

  const created2 = expectOk<{ draft: { id: string; title: string; markdown: string } }>(
    await create({ html: WECHAT_HTML }),
  );
  assert.equal(created.length, 1);
  assert.equal(created[0]!.title, data.title);
  assert.equal(created[0]!.markdown, data.markdown);
  assert.equal(created2.draft.id, "draft-article");

  for (const bad of [null, {}, { html: 42 }]) {
    assert.equal(expectError(await preview(bad)).code, "INVALID_PAYLOAD");
    assert.equal(expectError(await create(bad)).code, "INVALID_PAYLOAD");
  }
  assert.equal(expectError(await preview({ html: "   " })).code, "ARTICLE_IMPORT_EMPTY");
  const tooLarge = `${"y".repeat(MAX_ARTICLE_HTML_BYTES + 1)}`;
  assert.equal(expectError(await preview({ html: tooLarge })).code, "ARTICLE_IMPORT_TOO_LARGE");
  assert.equal(created.length, 1);
});
