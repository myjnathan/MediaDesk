import assert from "node:assert/strict";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  planCardCoverImage,
  selectCardMaterial,
  type CardMaterialAsset,
} from "../packages/core/src/studio/card-material.ts";
import {
  CARD_HEIGHT,
  CARD_WIDTH,
  buildCardPages,
  renderCardHtmlPages,
  renderCardPageHtml,
} from "../packages/core/src/studio/card-renderer.ts";
import type { TokenMap } from "../packages/core/src/studio/tokens.ts";
import { expectError, expectOk } from "./helpers/ipc-base-harness.ts";
import { makeStudioHarness, PNG_DATA_URL } from "./helpers/ipc-studio-harness.ts";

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

function materialAsset(
  id: string,
  overrides: Partial<CardMaterialAsset> = {},
): CardMaterialAsset {
  return {
    id,
    alt: "",
    fileName: `${id}.png`,
    folder: "",
    tags: [],
    width: 1600,
    height: 900,
    mime: "image/png",
    byteSize: 1024,
    ...overrides,
  };
}

const PARK = materialAsset("park", {
  alt: "公园长椅",
  tags: ["公园", "散步"],
  fileName: "park-walk.png",
});
const CYCLING = materialAsset("cycling", {
  alt: "雨衣骑行",
  tags: ["雨天", "骑行"],
  fileName: "rain-cycle.png",
  width: 1200,
  height: 1600,
});
const COFFEE = materialAsset("coffee", {
  alt: "咖啡杯",
  tags: ["咖啡"],
  fileName: "coffee.png",
});
const BANNER = materialAsset("banner", { tags: ["公园"], width: 2350, height: 1000 });
const PORTRAIT_PARK = materialAsset("portrait-park", { tags: ["公园"], width: 900, height: 1200 });

test("selectCardMaterial ranks topic words and tags, then aspect fit, deterministically", () => {
  const park = selectCardMaterial({
    markdown: "# 周末在公园散步\n\n周末不想走远，就去公园走一走。",
    title: "周末在公园散步",
    assets: [COFFEE, CYCLING, PARK],
  });
  assert.equal(park?.assetId, "park");
  assert.equal(park?.ref, "asset://park");
  assert.ok(park!.matchedTerms.includes("公园"));
  assert.ok(park!.matchedTerms.includes("散步"));
  assert.match(park!.reason, /公园/);
  assert.equal(park!.alt, "公园长椅");

  const cycling = selectCardMaterial({
    markdown: "# 雨天骑行\n\n雨天骑车要放慢速度。",
    title: "雨天骑行",
    assets: [PARK, COFFEE, CYCLING],
  });
  assert.equal(cycling?.assetId, "cycling");
  assert.ok(cycling!.matchedTerms.includes("雨天"));

  assert.equal(
    selectCardMaterial({
      markdown: "# 一碗热汤的日常\n\n慢慢熬，才有味道。",
      title: "一碗热汤的日常",
      assets: [PARK, CYCLING, COFFEE],
    }),
    null,
  );

  const first = selectCardMaterial({
    markdown: "公园散步",
    title: "公园散步",
    assets: [PORTRAIT_PARK, BANNER, PARK],
  });
  const second = selectCardMaterial({
    markdown: "公园散步",
    title: "公园散步",
    assets: [PARK, BANNER, PORTRAIT_PARK],
  });
  assert.equal(first?.assetId, second?.assetId);
  assert.ok(first!.score >= second!.score);
});

test("selectCardMaterial ignores unsupported or unusable local assets", () => {
  assert.equal(
    selectCardMaterial({
      markdown: "公园散步",
      title: "公园散步",
      assets: [
        materialAsset("svg", { tags: ["公园"], mime: "image/svg+xml" }),
        materialAsset("empty", { tags: ["公园"], byteSize: 0 }),
        materialAsset("huge", { tags: ["公园"], byteSize: 30 * 1024 * 1024 }),
      ],
    }),
    null,
  );
});

test("cover prefers matched local user media, falls back to illustration, and honours disable flags", () => {
  const title = "周末在公园散步";
  const markdown = "# 周末在公园散步\n\n周末去公园慢慢走。";

  const matched = buildCardPages({ markdown, title, mediaAssets: [COFFEE, PARK] })[0]!;
  assert.equal(matched.coverImage?.assetId, "park");
  assert.equal(matched.coverImage?.alt, "公园长椅");
  assert.equal(matched.illustration, undefined);
  assert.ok((matched.coverImage?.height ?? 0) >= 360);

  const unmatched = buildCardPages({ markdown, title, mediaAssets: [COFFEE] })[0]!;
  assert.equal(unmatched.coverImage, undefined);
  assert.equal(unmatched.illustration?.kind, "park-walking");

  const mediaOff = buildCardPages({
    markdown,
    title,
    mediaAssets: [PARK],
    autoMedia: false,
  })[0]!;
  assert.equal(mediaOff.coverImage, undefined);
  assert.equal(mediaOff.illustration?.kind, "park-walking");

  const visualsOff = buildCardPages({
    markdown,
    title,
    mediaAssets: [COFFEE],
    autoMedia: false,
    autoIllustration: false,
  })[0]!;
  assert.equal(visualsOff.coverImage, undefined);
  assert.equal(visualsOff.illustration, undefined);

  const illustrationOff = buildCardPages({
    markdown,
    title,
    mediaAssets: [COFFEE],
    autoIllustration: false,
  })[0]!;
  assert.equal(illustrationOff.coverImage, undefined);
  assert.equal(illustrationOff.illustration, undefined);

  const tooLong = buildCardPages({
    markdown,
    title: "很长的标题".repeat(80),
    mediaAssets: [PARK],
  })[0]!;
  assert.equal(tooLong.coverImage, undefined);
});

test("original draft photos stay ahead of automatic media and illustration", () => {
  const markdown = "# 周末在公园散步\n\n![手工图](asset://manual)\n\n周末去公园。";
  const pages = buildCardPages({
    markdown,
    title: "周末在公园散步",
    mediaAssets: [PARK],
  });
  assert.equal(pages[0]!.coverImage, undefined);
  assert.equal(pages[0]!.illustration, undefined);
  const html = renderCardHtmlPages(pages, {
    theme: "apple",
    tokens: TOKENS,
    imageSources: new Map([["asset://manual", PNG_DATA_URL]]),
  }).join("\n");
  assert.ok(html.includes('<img class="card-photo"'));
  assert.ok(html.includes(PNG_DATA_URL));
  assert.ok(!html.includes("card-cover-image-img"));
  assert.ok(!html.includes('class="card-illustration"'));
});

test("cover image renders securely, scales, and keeps title and subtitle clear", () => {
  const pages = buildCardPages({
    markdown: "# 周末公园散步\n\n周末去公园走一走。",
    title: "周末在公园散步",
    subtitle: "三条不费力的路线",
    mediaAssets: [PARK, COFFEE],
  });
  const cover = pages[0]!;
  assert.equal(cover.coverImage?.ref, "asset://park");
  const imageSources = new Map([["asset://park", PNG_DATA_URL]]);
  const html = renderCardPageHtml(cover, { total: pages.length, theme: "apple", tokens: TOKENS, imageSources });
  assert.ok(html.includes("card-cover--media"));
  assert.ok(html.includes(`<img class="card-cover-image-img" src="${PNG_DATA_URL}" alt="公园长椅">`));
  assert.ok(html.includes(`data-cover-image="${cover.coverImage!.assetId}"`));
  assert.ok(html.includes("周末在公园散步"));
  assert.ok(html.includes("三条不费力的路线"));
  assert.match(html, /\.card-cover-image img \{[^}]*object-fit:contain/);
  assert.ok(!html.includes('class="card-illustration"'));
  assert.ok(!html.includes("asset://"));
  assert.ok(!/https?:\/\//i.test(html));
  assert.ok(!html.includes("<script"));
  assert.ok(html.includes("default-src 'none'"));
  assert.ok(html.includes("img-src data:"));
  assert.ok(html.includes("height: 1440px"));
  assert.ok(html.includes(`style="height:${cover.coverImage!.height}px"`));

  const missing = renderCardPageHtml(cover, { total: pages.length, theme: "apple", tokens: TOKENS });
  assert.ok(missing.includes("card-cover-image--missing"));
  assert.ok(!missing.includes(`<img class="card-cover-image-img"`));
  assert.ok(missing.includes("周末在公园散步"));
  assert.ok(!missing.includes("asset://"));

  const hostile = renderCardPageHtml(cover, {
    total: pages.length,
    theme: "apple",
    tokens: TOKENS,
    imageSources: new Map([["asset://park", "https://example.org/tracker.png"]]),
  });
  assert.ok(!hostile.includes("example.org"));
  assert.ok(hostile.includes("card-cover-image--missing"));

  const hdPages = buildCardPages({
    markdown: "# 周末公园散步\n\n周末去公园走一走。",
    title: "周末在公园散步",
    subtitle: "三条不费力的路线",
    mediaAssets: [PARK, COFFEE],
    scale: 2,
  });
  const hdCover = hdPages[0]!;
  assert.equal(hdCover.width, CARD_WIDTH * 2);
  assert.equal(hdCover.height, CARD_HEIGHT * 2);
  const hdHtml = renderCardPageHtml(hdCover, {
    total: hdPages.length,
    theme: "apple",
    tokens: TOKENS,
    imageSources,
  });
  assert.ok(hdHtml.includes(`style="height:${hdCover.coverImage!.height * 2}px"`));
  assert.ok(hdHtml.includes(`data-page="0"`));
  assert.equal(
    hdHtml,
    renderCardHtmlPages(hdPages, { theme: "apple", tokens: TOKENS, imageSources })[0],
  );
});

test("preview and export share automatic local media, disable flags and fallback", async (t) => {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), "creatorhub-auto-media-"));
  t.after(() => fsp.rm(dir, { recursive: true, force: true }));
  const captures: string[] = [];
  const writes: string[] = [];
  const harness = await makeStudioHarness({
    withMediaLibrary: true,
    captureCardHtml: async (html) => {
      captures.push(html);
      return PNG_DATA_URL;
    },
    chooseDirectory: async () => dir,
    writeFile: async (filePath) => {
      writes.push(filePath);
    },
  });
  const pngBytes = Buffer.from(PNG_DATA_URL.split(",")[1]!, "base64");
  const park = await harness.mediaLibrary.importImage({
    bytes: pngBytes,
    fileName: "park-walk.png",
    alt: "公园长椅",
    tags: ["公园", "散步"],
  });
  await harness.mediaLibrary.importImage({
    bytes: pngBytes,
    fileName: "coffee.png",
    alt: "咖啡杯",
    tags: ["咖啡"],
  });
  const input = {
    markdown: "# 周末在公园散步\n\n周末去公园慢慢走，带上水。",
    title: "周末在公园散步",
    subtitle: "三条不费力的路线",
    theme: "apple",
  };
  const preview = harness.handlers["studio:render-card"];
  const deliver = harness.handlers["studio:export-cards"];

  const rendered = expectOk<{ pages: Array<{ html: string; width: number; height: number; sourceText: string }> }>(
    await preview(input),
  );
  const coverHtml = rendered.pages[0]!.html;
  assert.ok(coverHtml.includes(`<img class="card-cover-image-img" src="${PNG_DATA_URL}" alt="公园长椅">`));
  assert.ok(coverHtml.includes(`data-cover-image="${park.id}"`));
  assert.ok(coverHtml.includes("周末在公园散步"));
  assert.ok(coverHtml.includes("三条不费力的路线"));
  assert.ok(!coverHtml.includes('class="card-illustration"'));
  assert.ok(!coverHtml.includes(`asset://${park.id}`));
  assert.ok(!coverHtml.includes("file://"));
  assert.ok(!/https?:\/\//i.test(coverHtml));
  assert.equal(rendered.pages[0]!.width, 1080);
  assert.equal(rendered.pages[0]!.height, 1440);
  assert.equal(rendered.pages[0]!.sourceText, "周末在公园散步");

  captures.length = 0;
  const exported = expectOk<{ pageCount: number; scale: number }>(
    await deliver({ ...input, scale: 1, format: "png" }),
  );
  assert.equal(exported.pageCount, rendered.pages.length);
  assert.equal(captures[0], coverHtml);
  assert.equal(writes.length, rendered.pages.length);

  const off = expectOk<{ pages: Array<{ html: string }> }>(
    await preview({ ...input, autoMedia: false }),
  );
  assert.ok(off.pages[0]!.html.includes('class="card-illustration"'));
  assert.ok(!off.pages[0]!.html.includes("card-cover-image-img"));

  captures.length = 0;
  expectOk(await deliver({ ...input, autoMedia: false, scale: 1, format: "png" }));
  assert.equal(captures[0], off.pages[0]!.html);

  const textOnly = expectOk<{ pages: Array<{ html: string }> }>(
    await preview({
      markdown: "# 一碗热汤的日常\n\n慢慢熬，才有味道。",
      title: "一碗热汤的日常",
      theme: "apple",
      autoIllustration: false,
    }),
  );
  assert.ok(!textOnly.pages[0]!.html.includes("card-cover-image-img"));
  assert.ok(!textOnly.pages[0]!.html.includes('class="card-illustration"'));
  assert.ok(textOnly.pages[0]!.html.includes("一碗热汤的日常"));

  const manual = expectOk<{ pages: Array<{ html: string }> }>(
    await preview({
      ...input,
      markdown: `# 周末在公园散步\n\n![手工图](${park.ref})\n\n周末去公园。`,
    }),
  );
  assert.ok(manual.pages.map(page => page.html).join("").includes('<img class="card-photo"'));
  assert.ok(manual.pages.map(page => page.html).join("").includes(PNG_DATA_URL));
  assert.ok(!manual.pages.map(page => page.html).join("").includes("card-cover-image-img"));
  assert.ok(!manual.pages.map(page => page.html).join("").includes('class="card-illustration"'));

  const invalid = await preview({ ...input, autoMedia: "off" });
  assert.equal(expectError(invalid).code, "INVALID_PAYLOAD");
  const invalidExport = await deliver({ ...input, autoIllustration: 0, scale: 1, format: "png" });
  assert.equal(expectError(invalidExport).code, "INVALID_PAYLOAD");

  const location = await harness.mediaLibrary.resolveAssetForUpload(park.id);
  await fsp.rm(location.path, { force: true });
  const broken = expectOk<{ pages: Array<{ html: string }> }>(await preview(input));
  assert.ok(broken.pages[0]!.html.includes('class="card-illustration"'));
  assert.ok(!broken.pages[0]!.html.includes("card-cover-image-img"));
  assert.ok(broken.pages[0]!.html.includes("周末在公园散步"));
});
