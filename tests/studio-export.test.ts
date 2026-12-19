import assert from "node:assert/strict";
import test from "node:test";
import {
  CARD_BASE_HEIGHT,
  CARD_BASE_WIDTH,
  CARD_HEIGHT,
  CARD_WIDTH,
  buildCardPages,
  renderCardPageHtml,
} from "../packages/core/src/studio/card-renderer.ts";
import {
  buildCardFileNames,
  decodePngDataUrl,
  slugifyFileName,
} from "../packages/core/src/studio/export.ts";
import { runGuardrail } from "../packages/core/src/studio/guardrail.ts";
import { scanMarkdownImages } from "../packages/core/src/studio/images.ts";
import { compileWechatHtml } from "../packages/core/src/studio/wechat-theme.ts";
import { createZipArchive } from "../packages/core/src/studio/zip.ts";
import type { TokenMap } from "../packages/core/src/studio/tokens.ts";

const TOKENS: TokenMap = {
  "--studio-bg": "#ffffff",
  "--studio-fg": "#1d1d1f",
  "--studio-muted": "#6e6e73",
  "--studio-accent": "#0095ff",
  "--studio-rule": "#d2d2d7",
  "--studio-quote-bg": "#f5f5f7",
  "--studio-code-bg": "#f2f2f7",
  "--studio-title": "#1d1d1f",
};

const PNG_1X1 =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

function compile(markdown: string) {
  return compileWechatHtml({ markdown, title: "标题", theme: "apple", tokens: TOKENS });
}

test("compileWechatHtml writes inline styles on every block and never emits class/link/style/script", () => {
  const markdown = [
    "# 一级标题",
    "",
    "正文 **粗体** *斜体* `代码` 与 [链接](https://example.com/x)",
    "",
    "- 无序甲",
    "- 无序乙",
    "",
    "1. 有序甲",
    "",
    "> 引用",
    "",
    "```js",
    "const a = 1;",
    "```",
    "",
    "---",
  ].join("\n");
  const compiled = compile(markdown);
  const tags = ["h1", "p", "ul", "ol", "li", "blockquote", "pre", "code", "hr"];
  for (const tag of tags) {
    const pattern = new RegExp(`<${tag}[^>]*style="`, "i");
    assert.ok(pattern.test(compiled.html), `missing inline style on <${tag}>`);
  }
  assert.ok(compiled.html.includes("<strong style="));
  assert.ok(compiled.html.includes("<em style="));
  assert.ok(compiled.html.includes('<a href="https://example.com/x"'));
  assert.ok(compiled.html.includes('style="color:#0095ff;text-decoration:underline;"'));
  assert.ok(!compiled.html.includes("class="));
  assert.ok(!compiled.html.includes("<link"));
  assert.ok(!compiled.html.includes("<style"));
  assert.ok(!compiled.html.includes("<script"));
  assert.equal(
    compiled.text,
    "一级标题\n正文 **粗体** *斜体* `代码` 与 [链接](https://example.com/x)\n无序甲\n无序乙\n有序甲\n引用\nconst a = 1;",
  );
});

test("compileWechatHtml escapes raw HTML and refuses unsafe links", () => {
  const compiled = compile("段落 <script>alert(1)</script> 与 [坏](javascript:alert(2))");
  assert.ok(!compiled.html.includes("<script>"));
  assert.ok(compiled.html.includes("&lt;script&gt;alert(1)&lt;/script&gt;"));
  assert.ok(!compiled.html.includes('href="javascript:'));
});

test("compileWechatHtml renders https images and warns on local or http images", () => {
  const https = compile("![图](https://cdn.example/a.png)");
  assert.ok(https.html.includes('<img src="https://cdn.example/a.png" alt="图"'));
  assert.ok(https.html.includes("max-width:100%"));
  assert.equal(https.warnings.length, 0);

  const local = compile("![本地](./a.png) 与 ![远程](http://cdn.example/b.png)");
  assert.ok(local.html.includes("[图片：本地]"));
  assert.ok(local.html.includes("[图片：远程]"));
  assert.equal(local.warnings.length, 2);
  for (const warning of local.warnings) {
    assert.equal(warning.code, "IMAGE_UNRESOLVED");
    assert.equal(warning.severity, "warn");
    assert.ok(warning.message.includes("检测到本地或非 HTTPS 图片"));
  }
});

test("scanMarkdownImages classifies only https as resolved", () => {
  const refs = scanMarkdownImages(
    "![a](https://x/a.png) ![b](http://x/b.png) ![c](./c.png) ![d](file:///tmp/d.png)",
  );
  assert.deepEqual(
    refs.map((ref) => [ref.alt, ref.resolved]),
    [
      ["a", true],
      ["b", false],
      ["c", false],
      ["d", false],
    ],
  );
});

test("runGuardrail adds IMAGE_UNRESOLVED warnings without blocking", () => {
  const report = runGuardrail({
    markdown: "![本地](./a.png)",
    platform: "wechat-mp",
  });
  const finding = report.findings.find((entry) => entry.code === "IMAGE_UNRESOLVED");
  assert.ok(finding);
  assert.equal(finding.severity, "warn");
  assert.equal(report.counts.warn, 1);
  assert.equal(report.ok, true);
});

test("buildCardPages creates a cover then body pages at the requested scale", () => {
  const markdown = ["# 一", "", "b".repeat(200), "", "---", "", "## 二", "", "c".repeat(200), "", "---", "", "## 三"].join("\n");
  const pages = buildCardPages({ markdown, title: "封面标题", subtitle: "副标题", scale: 1 });
  assert.ok(pages.length >= 3);
  assert.equal(pages[0]!.kind, "cover");
  assert.equal(pages[0]!.title, "封面标题");
  assert.equal(pages[0]!.subtitle, "副标题");
  assert.equal(pages[0]!.blocks.length, 0);
  for (const page of pages) {
    assert.equal(page.width, CARD_BASE_WIDTH);
    assert.equal(page.height, CARD_BASE_HEIGHT);
    assert.equal(page.scale, 1);
    assert.equal(page.width * 4, page.height * 3);
  }
  for (const page of pages.slice(1)) assert.equal(page.kind, "body");

  const coverHtml = renderCardPageHtml(pages[0]!, { total: pages.length, theme: "apple", tokens: TOKENS });
  assert.ok(coverHtml.includes("封面标题"));
  assert.ok(coverHtml.includes("副标题"));
  assert.ok(coverHtml.includes('class="studio-theme-apple"'));
  assert.ok(!coverHtml.includes(">Apple<"));
  assert.ok(!coverHtml.includes("1 / "));

  const bodyHtml = renderCardPageHtml(pages[1]!, { total: pages.length, theme: "apple", tokens: TOKENS });
  assert.ok(bodyHtml.includes(`2 / ${pages.length}`));

  const hd = buildCardPages({ markdown, title: "封面标题", scale: 2 });
  for (const page of hd) {
    assert.equal(page.width, 2160);
    assert.equal(page.height, 2880);
    assert.equal(page.scale, 2);
  }
  const hdHtml = renderCardPageHtml(hd[1]!, { total: hd.length, theme: "ink", tokens: TOKENS });
  assert.ok(hdHtml.includes("width: 2160px"));
  assert.ok(hdHtml.includes("height: 2880px"));
  assert.ok(hdHtml.includes("studio-theme-ink"));
  assert.ok(hdHtml.includes("--studio-accent: #0095ff;"));
});

test("card constants stay 1080x1440 for compatibility", () => {
  assert.equal(CARD_WIDTH, 1080);
  assert.equal(CARD_HEIGHT, 1440);
  assert.equal(CARD_BASE_WIDTH, 1080);
  assert.equal(CARD_BASE_HEIGHT, 1440);
});

test("slugifyFileName keeps letters, digits, Chinese, dashes and underscores", () => {
  assert.equal(slugifyFileName("我的 标题!@# v2_final"), "我的标题v2_final");
  assert.equal(slugifyFileName("!!!"), "card");
  assert.equal(slugifyFileName(undefined), "card");
  assert.equal(slugifyFileName("a".repeat(60)).length, 40);
});

test("buildCardFileNames zero-pads and appends .png", () => {
  assert.deepEqual(buildCardFileNames("post", 3), ["01-post.png", "02-post.png", "03-post.png"]);
  assert.deepEqual(buildCardFileNames("post", 12).at(-1), "12-post.png");
  assert.deepEqual(buildCardFileNames("post", 0), []);
});

test("decodePngDataUrl returns the raw bytes and rejects non-PNG input", () => {
  const bytes = decodePngDataUrl(PNG_1X1);
  assert.ok(bytes instanceof Uint8Array);
  assert.deepEqual(bytes.slice(0, 8), new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  assert.throws(() => decodePngDataUrl("data:image/jpeg;base64,AAAA"), /PNG/);
});

function u16(bytes: Uint8Array, offset: number): number {
  return bytes[offset]! | (bytes[offset + 1]! << 8);
}

function u32(bytes: Uint8Array, offset: number): number {
  return (
    (bytes[offset]! |
      (bytes[offset + 1]! << 8) |
      (bytes[offset + 2]! << 16) |
      (bytes[offset + 3]! << 24)) >>>
    0
  );
}

test("createZipArchive writes store-mode local headers, central directory and EOCD", () => {
  const first = new TextEncoder().encode("hello");
  const second = new TextEncoder().encode("世界");
  const archive = createZipArchive([
    { name: "01-card.png", data: first, date: new Date(2024, 0, 2, 3, 4, 6) },
    { name: "02-card.png", data: second, date: new Date(2024, 0, 2, 3, 4, 6) },
  ]);

  assert.equal(u32(archive, 0), 0x04034b50);
  const flags = u16(archive, 6);
  assert.equal(flags & 0x0800, 0x0800, "UTF-8 flag must be set");
  assert.equal(u16(archive, 8), 0, "store method");
  assert.equal(u32(archive, 14), 0x3610a686, "CRC-32 of hello");
  assert.equal(u32(archive, 18), first.length);
  assert.equal(u32(archive, 22), first.length);
  const firstNameLength = u16(archive, 26);
  assert.equal(firstNameLength, "01-card.png".length);
  const firstName = new TextDecoder().decode(archive.slice(30, 30 + firstNameLength));
  assert.equal(firstName, "01-card.png");

  const eocd = archive.length - 22;
  assert.equal(u32(archive, eocd), 0x06054b50);
  assert.equal(u16(archive, eocd + 10), 2);
  const centralOffset = u32(archive, eocd + 16);
  assert.equal(u32(archive, centralOffset), 0x02014b50);
});

test("createZipArchive rejects empty, traversal, absolute and duplicate names", () => {
  const data = new Uint8Array([1]);
  assert.throws(() => createZipArchive([{ name: "", data }]), /empty/);
  assert.throws(() => createZipArchive([{ name: "../x.png", data }]), /traverse/);
  assert.throws(() => createZipArchive([{ name: "/abs.png", data }]), /relative/);
  assert.throws(
    () =>
      createZipArchive([
        { name: "a.png", data },
        { name: "a.png", data },
      ]),
    /duplicate/,
  );
  assert.equal(createZipArchive([]).length, 22);
});

test("WeChat pending images retain document order without exposing private media in any output", () => {
  const markdown = [
    "![首图](https://example.org/cover.png)",
    "![北门](file:///Users/private/alice(1)private.png)",
    "- ![](asset://private-id)",
    "- ![file:///private/name](http://private/other)",
    "`![示例](sample.png)`",
    "```", "![代码](sample.png)", "```",
  ].join("\n\n");
  const result = compileWechatHtml({ markdown, title: "标题", theme: "apple", tokens: TOKENS, footnotes: true });
  assert.equal(result.warnings.length, 3);
  assert.match(result.warnings[0].message, /第 2 张 · 北门/);
  assert.match(result.warnings[2].message, /第 4 张 · 未命名/);
  assert.match(result.html, /src="https:\/\/example.org\/cover.png"/);
  assert.match(result.text, /图片：北门/);
  assert.doesNotMatch(JSON.stringify(result), /private|alice|asset:|file:|pending:/);
});

test("WeChat renders the chat title once and preserves distinct section headings", () => {
  const article = compile("# 标题\n\n正文\n\n## 标题\n\n结尾");
  assert.equal(article.html.match(/<h1\b/g)?.length, 1);
  assert.match(article.html, /<h2[^>]*>标题<\/h2>/);
  assert.match(article.html, /正文/);
  assert.match(compile("# 独立章节\n\n第二段").html, /独立章节/);
});
