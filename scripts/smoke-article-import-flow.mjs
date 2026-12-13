// Local article import E2E: paste WeChat-style HTML (and read a .html file),
// preview the deterministic markdown with counts and warnings, save an embedded
// data: image into the content-addressed library, then 新建草稿 through the
// normal drafts funnel. The whole flow must stay offline and Draft-First.
import crypto from "node:crypto";

const FIXTURE_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
const FIXTURE_BYTES = Buffer.from(FIXTURE_BASE64, "base64");
const FIXTURE_ID = crypto.createHash("sha256").update(FIXTURE_BYTES).digest("hex");
const TITLE = "E2E 文章标题";
const ARTICLE_HTML = [
  "<html><head><title>回退标题</title>",
  `<meta property="og:title" content="${TITLE}">`,
  '<style>.wx{color:#000}</style><script>window.scraped = true;</script>',
  "</head><body><section style=\"margin:0\"><section class=\"wx\">",
  "<h2>第一节</h2>",
  '<p class="wx">正文 &amp; 符号</p>',
  "<ul><li>甲</li><li>乙</li></ul>",
  "<blockquote><p>引用</p></blockquote>",
  '<pre><code class="language-js">let a = 1;</code></pre>',
  '<p><a href="https://example.com/a">外链</a></p>',
  `<img src="data:image/png;base64,${FIXTURE_BASE64}" alt="内嵌图">`,
  '<img src="https://example.com/r.png" alt="远程图">',
  "<custom-x>未知标签文字</custom-x>",
  "</section></section></body></html>",
].join("");
const PUSH_CHANNELS = ["studio:push-drafts", "studio:push-drafts-batch", "schedule:create"];

async function waitForText(page, selector, needle, timeoutMs = 10_000) {
  try {
    await page.waitForFunction(
      ({ selector: target, needle: text }) =>
        (document.querySelector(target)?.textContent || "").includes(text),
      { selector, needle },
      { timeout: timeoutMs },
    );
  } catch {
    const actual = await page.textContent(selector).catch(() => "<missing>");
    throw new Error(`waitForText(${selector}, "${needle}") timed out; actual: "${actual}"`);
  }
}

export async function runArticleImportFlow({ page, app, problems }) {
  const httpRequests = [];
  const onRequest = (request) => {
    const url = request.url();
    if (/^https?:\/\//i.test(url)) httpRequests.push(url);
  };
  page.on("request", onRequest);
  const since = await app.evaluate(() => (globalThis.__mediadeskIpcCalls ?? []).length);

  try {
    await page.click("#tab-workshop");
    await page.waitForSelector("#panel-workshop:not([hidden])", { timeout: 10_000 });
    await page.click("#btn-rail-import");
    await page.waitForSelector("#article-import-panel", { timeout: 10_000 });
    for (const id of ["article-import-html", "article-import-file", "btn-article-import-preview"]) {
      if ((await page.locator(`#${id}`).count()) === 0) {
        problems.push(`article import panel is missing #${id}`);
      }
    }

    // --- Reading a local .html file fills the textarea
    await page.setInputFiles("#article-import-file", {
      name: "sample.html",
      mimeType: "text/html",
      buffer: Buffer.from("<p>文件里的文章</p>", "utf8"),
    });
    await page.waitForFunction(
      () => (document.getElementById("article-import-html")?.value || "").includes("文件里的文章"),
      undefined,
      { timeout: 10_000 },
    );

    // --- Pasting the WeChat-style page previews deterministic markdown
    await page.fill("#article-import-html", ARTICLE_HTML);
    await page.click("#btn-article-import-preview");
    await waitForText(page, "#article-import-status", "预览完成");
    await page.waitForSelector("#article-import-preview", { timeout: 10_000 });

    const title = (await page.textContent("#article-import-title"))?.trim();
    if (title !== TITLE) problems.push(`preview title "${title}" !== "${TITLE}"`);

    const counts = (await page.textContent("#article-import-counts"))?.trim();
    for (const part of ["标题 1", "段落 3", "图片 2", "列表 1", "引用 1", "代码 1", "链接 1"]) {
      if (!(counts || "").includes(part)) problems.push(`preview counts miss "${part}": ${counts}`);
    }

    const markdown = await page.textContent("#article-import-markdown");
    for (const needle of [
      "## 第一节",
      "正文 & 符号",
      "- 甲",
      "> 引用",
      "```js\nlet a = 1;\n```",
      "[外链](https://example.com/a)",
    ]) {
      if (!markdown.includes(needle)) problems.push(`markdown misses ${JSON.stringify(needle)}`);
    }
    for (const banned of ["<section", "style=", "class=", "window.scraped"]) {
      if (markdown.includes(banned)) problems.push(`markdown leaked ${banned}`);
    }

    await waitForText(page, "#article-import-warnings", "未识别的标签 <custom-x>");
    await page.waitForSelector('#article-import-images li[data-import-kind="data"]', { timeout: 10_000 });
    await page.waitForSelector('#article-import-images li[data-import-kind="remote"]', { timeout: 10_000 });
    const remoteImgs = await page.locator('#article-import-images li[data-import-kind="remote"] img').count();
    if (remoteImgs !== 0) problems.push("remote image candidate rendered an <img> (would fetch over HTTP)");
    await waitForText(page, '#article-import-images li[data-import-kind="remote"]', "远程图片 · 不下载");

    // --- Saving the embedded data: image into the library is hash-deduplicated
    await page.click(`[data-import-media="${FIXTURE_ID}"]`);
    await waitForText(page, "#article-import-status", "已导入素材库");
    await page.waitForFunction(
      (id) => document.querySelector(`[data-import-media="${id}"]`)?.disabled === true,
      FIXTURE_ID,
      { timeout: 10_000 },
    );

    const library = await page.evaluate(async ({ id, fixture }) => {
      const first = await window.creatorhub.invoke("media:list");
      const twice = await window.creatorhub.invoke("media:import", {
        fileName: "again.png",
        base64: fixture,
        alt: "again",
      });
      const second = await window.creatorhub.invoke("media:list");
      const count = (second?.ok ? second.data.assets : []).filter((asset) => asset.sha256 === id).length;
      return {
        firstCount: (first?.ok ? first.data.assets : []).filter((asset) => asset.sha256 === id).length,
        dedupedId: twice?.ok ? twice.data.asset.sha256 : null,
        secondCount: count,
      };
    }, { id: FIXTURE_ID, fixture: FIXTURE_BASE64 });
    if (library.firstCount !== 1) problems.push(`library holds ${library.firstCount} copies of the imported image`);
    if (library.dedupedId !== FIXTURE_ID) problems.push("re-importing the same bytes returned a different asset");
    if (library.secondCount !== 1) problems.push(`dedupe failed: ${library.secondCount} copies after re-import`);

    // --- 新建草稿 funnels the converted markdown through drafts:create
    await page.click("#btn-article-import-create");
    await page.waitForFunction(() => document.getElementById("article-import-panel") === null, undefined, {
      timeout: 10_000,
    });
    await page.waitForFunction(
      (value) => (document.getElementById("draft-title")?.value || "") === value,
      TITLE,
      { timeout: 10_000 },
    );
    await page.waitForFunction(
      () => (document.getElementById("draft-editor")?.value || "").includes("## 第一节"),
      undefined,
      { timeout: 10_000 },
    );
    const body = await page.inputValue("#draft-editor");
    if (body !== markdown) problems.push("created draft markdown differs from the preview markdown");
    const listHasTitle = await page.evaluate(
      (value) =>
        [...document.querySelectorAll("#draft-list .draft-select")].some(
          (button) => (button.textContent || "").trim() === value,
        ),
      TITLE,
    );
    if (!listHasTitle) problems.push("imported draft is missing from the draft list");

    const calls = await app.evaluate(
      (_electron, offset) => (globalThis.__mediadeskIpcCalls ?? []).slice(offset),
      since,
    );
    for (const channel of ["studio:article-import-preview", "studio:article-import-create", "media:import"]) {
      if (!calls.includes(channel)) problems.push(`article import flow never invoked ${channel}`);
    }
    for (const channel of PUSH_CHANNELS) {
      if (calls.includes(channel)) problems.push(`article import flow unexpectedly invoked ${channel}`);
    }
    if (httpRequests.length > 0) {
      problems.push(`article import flow made ${httpRequests.length} HTTP request(s): ${httpRequests[0]}`);
    }
  } finally {
    page.off("request", onRequest);
    if ((await page.locator("#btn-export-zip").count()) === 0) {
      await page.click("#btn-rail-export").catch(() => undefined);
    }
  }

  return { articleImports: 1 };
}
