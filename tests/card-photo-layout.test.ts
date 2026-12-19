import assert from "node:assert/strict";
import test from "node:test";
import { buildCardPages, renderCardHtmlPages } from "../packages/core/src/studio/card-renderer.ts";
import { parseDesignTokens, resolveStudioTheme } from "../packages/core/src/studio/tokens.ts";
import { readFileSync } from "node:fs";
import { PNG_DATA_URL } from "./helpers/ipc-studio-harness.ts";

const css = readFileSync(new URL("../apps/desktop/src/renderer/design-tokens.css", import.meta.url), "utf8");
const tokens = resolveStudioTheme(parseDesignTokens(css), "apple");
const imageSources = new Map([["asset://photo", PNG_DATA_URL]]);

test("consecutive headings, photo and standalone caption stay together at both scales", () => {
  const markdown = ["序".repeat(250), "## 路线", "### 河边", "![照片](asset://photo)", "图一｜北门"].join("\n\n");
  for (const scale of [1, 2] as const) {
    const pages = buildCardPages({ markdown, scale });
    const html = renderCardHtmlPages(pages, { tokens, theme: "apple", imageSources });
    assert.ok(html.some(page => ["路线", "河边", PNG_DATA_URL, "图一｜北门"].every(s => page.includes(s))));
    assert.equal(html.join("").split("<img ").length, 2);
    assert.equal(pages[1]!.width, 1080 * scale);
    assert.ok(!html.join("").includes("asset://"));
  }
});

test("missing photo is never printed as a link or local path by the standalone renderer", () => {
  for (const ref of ["file:///tmp/secret.png", "asset://private-id", "https://example.org/photo.png"]) {
    const pages = buildCardPages({ markdown: `上文![配图](${ref})下文` });
    const html = renderCardHtmlPages(pages, { theme: "apple", tokens }).join("");
    assert.ok(!html.includes(ref));
    assert.ok(!html.includes("<img "));
    assert.ok(html.includes("上文") && html.includes("下文"));
  }
});
