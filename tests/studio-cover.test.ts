import assert from "node:assert/strict";
import test from "node:test";
import type {
  StudioCoverRenderResponse,
  StudioCoverSaveResponse,
} from "../apps/desktop/src/shared/ipc-studio-types.ts";
import type { TokenMap } from "../packages/core/src/studio/tokens.ts";
import {
  COVER_SUBTITLE_FONT_BOUNDS,
  COVER_TITLE_FONT_BOUNDS,
  WECHAT_COVER_RATIOS,
  buildWechatCover,
  coverRatioOrder,
  renderWechatCoverHtml,
  type WechatCoverOptions,
} from "../packages/core/src/studio/cover.ts";
import { expectOk } from "./helpers/ipc-base-harness.ts";
import { PNG_DATA_URL, makeStudioHarness } from "./helpers/ipc-studio-harness.ts";

const TOKENS: TokenMap = {
  "--studio-bg": "#ffffff",
  "--studio-fg": "#1d1d1f",
  "--studio-muted": "#6e6e73",
  "--studio-accent": "#007aff",
  "--studio-rule": "#d2d2d7",
  "--studio-quote-bg": "#f5f5f7",
  "--studio-code-bg": "#f5f5f7",
  "--studio-title": "#1d1d1f",
};

const HEX = /#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})\b/;
const RGB = /\b(?:rgb|rgba|hsl|hsla)\(/i;
const SOURCE = { dataUrl: "data:image/png;base64,AAAA", width: 2000, height: 1000 };
const SOURCE_FOCUS = { x: 0.2, y: 0.5 };

function build(overrides: Partial<WechatCoverOptions> = {}) {
  return buildWechatCover({
    title: "公众号封面主标题",
    align: "left",
    theme: "apple",
    focus: SOURCE_FOCUS,
    image: SOURCE,
    ...overrides,
  });
}

test("buildWechatCover anchors both crops on the focal pixel inside the source", () => {
  const built = build();
  assert.equal(built.ok, true);
  if (!built.ok) return;
  const { hero, square } = built.cover.ratios;
  assert.equal(hero.width, 1080);
  assert.equal(hero.height, 460);
  assert.equal(square.width, 1080);
  assert.equal(square.height, 1080);

  const focalX = SOURCE_FOCUS.x * SOURCE.width;
  const focalY = SOURCE_FOCUS.y * SOURCE.height;
  for (const spec of [hero, square]) {
    const crop = spec.crop!;
    assert.ok(crop.x >= 0 && crop.y >= 0, `negative crop at ${spec.ratio}`);
    assert.ok(crop.x + crop.width <= SOURCE.width + 1e-9, `${spec.ratio} crop overflows width`);
    assert.ok(crop.y + crop.height <= SOURCE.height + 1e-9, `${spec.ratio} crop overflows height`);
    assert.ok(focalX >= crop.x - 1e-9 && focalX <= crop.x + crop.width + 1e-9);
    assert.ok(focalY >= crop.y - 1e-9 && focalY <= crop.y + crop.height + 1e-9);
  }

  // The 2000×1000 source is width-limited for the hero: full width, y pinned to
  // the focal pixel as close to the crop centre as the bounds allow.
  assert.ok(Math.abs(hero.crop!.x) < 1e-9);
  assert.ok(Math.abs(hero.crop!.width - 2000) < 1e-9);
  assert.ok(Math.abs(hero.crop!.y - 74.074074) < 1e-3);
  // The square crops a 1000×1000 window; the focal x clamps to the left edge.
  assert.ok(Math.abs(square.crop!.x) < 1e-9);
  assert.ok(Math.abs(square.crop!.y) < 1e-9);
  assert.ok(Math.abs(square.crop!.width - 1000) < 1e-9);
  assert.ok(Math.abs(square.crop!.height - 1000) < 1e-9);
});

test("buildWechatCover is deterministic for identical input", () => {
  assert.deepEqual(build(), build());
});

test("buildWechatCover clamps an out-of-range focus to the documented bounds", () => {
  const built = build({ focus: { x: 2, y: -1 } });
  assert.equal(built.ok, true);
  if (!built.ok) return;
  assert.deepEqual(built.cover.focus, { x: 1, y: 0 });
  const crop = built.cover.ratios.hero.crop!;
  assert.ok(crop.x >= 0 && crop.x + crop.width <= SOURCE.width + 1e-9);
  assert.ok(crop.y >= 0 && crop.y + crop.height <= SOURCE.height + 1e-9);
});

test("buildWechatCover rejects malformed options without throwing", () => {
  for (const focus of [null, { x: "a", y: 0 }, {}, { x: Number.POSITIVE_INFINITY, y: 0 }]) {
    const result = build({ focus: focus as never });
    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.code, "COVER_INVALID_OPTION");
  }
  for (const overrides of [
    { title: 42 as never },
    { title: "   " },
    { align: "justify" as never },
    { theme: "neon" as never },
    { scrimStrength: "0.5" as never },
    { image: { dataUrl: "", width: 10, height: 10 } },
    { image: { dataUrl: "data:x", width: -1, height: 10 } },
  ]) {
    const result = build(overrides);
    assert.equal(result.ok, false, JSON.stringify(overrides));
    if (!result.ok) assert.equal(result.code, "COVER_INVALID_OPTION");
  }
});

test("buildWechatCover fits long CJK titles by character within the documented bounds", () => {
  const longTitle = "这是一段非常长的公众号封面主标题".repeat(8);
  const longSubtitle = "副标题同样写得非常长用来验证单行省略行为".repeat(3);
  const built = build({ title: longTitle, subtitle: longSubtitle });
  assert.equal(built.ok, true);
  if (!built.ok) return;
  const { hero, square } = built.cover.ratios;

  for (const spec of [hero, square]) {
    assert.ok(spec.title.fontSize >= COVER_TITLE_FONT_BOUNDS.min);
    assert.ok(spec.title.fontSize <= COVER_TITLE_FONT_BOUNDS.max);
    assert.ok(spec.title.lineCount <= (spec.ratio === "hero" ? 2 : 4));
    assert.equal(spec.title.truncated, true);
    const ellipses = spec.title.lines.join("").split("…").length - 1;
    assert.equal(ellipses, 1, `${spec.ratio} must end with a single ellipsis`);
    assert.ok(spec.title.lines[spec.title.lines.length - 1]!.endsWith("…"));
    const kept = spec.title.lines.join("").replace(/…$/u, "");
    assert.ok(longTitle.startsWith(kept), `${spec.ratio} lost or reordered CJK characters`);
    assert.equal(spec.subtitle!.lineCount, 1);
    assert.equal(spec.subtitle!.truncated, true);
    assert.ok(spec.subtitle!.fontSize >= COVER_SUBTITLE_FONT_BOUNDS.min);
    assert.ok(spec.subtitle!.fontSize <= COVER_SUBTITLE_FONT_BOUNDS.max);
  }
});

test("renderWechatCoverHtml is byte-identical and uses only resolved tokens", () => {
  const built = build({ subtitle: "副标题", align: "center" });
  assert.equal(built.ok, true);
  if (!built.ok) return;
  const first = renderWechatCoverHtml(built.cover, "hero", { theme: "apple", tokens: TOKENS });
  const second = renderWechatCoverHtml(built.cover, "hero", { theme: "apple", tokens: TOKENS });
  assert.equal(first, second);

  const withoutTokens = first.replace(/:root\s*\{[^}]*\}/u, "");
  assert.ok(!HEX.test(withoutTokens), "literal hex color outside token definitions");
  assert.ok(!RGB.test(withoutTokens), "literal rgb/hsl outside token definitions");
  assert.ok(first.includes("var(--studio-bg)"));
  assert.ok(first.includes("var(--studio-fg)"));
  assert.ok(first.includes('data-ratio="hero"'));
  assert.ok(first.includes('data-width="1080"'));
  assert.ok(first.includes('data-height="460"'));
  assert.ok(first.includes('data-focus-x="0.2"'));
  assert.ok(first.includes('data-focus-y="0.5"'));
  assert.ok(first.includes("--studio-accent: #007aff;"));
  assert.ok(first.includes("副标题"));
});

test("renderWechatCoverHtml renders both paired ratios at their native sizes", () => {
  const built = build();
  assert.equal(built.ok, true);
  if (!built.ok) return;
  assert.deepEqual(coverRatioOrder(), ["hero", "square"]);
  for (const ratio of coverRatioOrder()) {
    const html = renderWechatCoverHtml(built.cover, ratio, { theme: "apple", tokens: TOKENS });
    assert.ok(html.includes(`data-width="${WECHAT_COVER_RATIOS[ratio].width}"`));
    assert.ok(html.includes(`data-height="${WECHAT_COVER_RATIOS[ratio].height}"`));
    assert.ok(html.includes('data-has-image="true"'));
  }
});

test("buildWechatCover renders a token gradient when no base image is supplied", () => {
  const built = build({ image: undefined });
  assert.equal(built.ok, true);
  if (!built.ok) return;
  assert.equal(built.cover.source, null);
  assert.equal(built.cover.ratios.hero.crop, null);
  const html = renderWechatCoverHtml(built.cover, "hero", { theme: "paper", tokens: TOKENS });
  assert.ok(html.includes('class="cover-fallback"'));
  assert.ok(!html.includes("<img"));
  assert.ok(html.includes('data-has-image="false"'));
  assert.ok(html.includes("linear-gradient(135deg, var(--studio-accent) 0%, var(--studio-fg) 100%)"));
  const withoutTokens = html.replace(/:root\s*\{[^}]*\}/u, "");
  assert.ok(!HEX.test(withoutTokens));
  assert.ok(!RGB.test(withoutTokens));
});

const PNG_BYTES = new Uint8Array(Buffer.from(PNG_DATA_URL.split(",")[1]!, "base64"));

// A distinct valid PNG header per capture size so saved covers do not collapse
// onto the 1×1 base image during content-addressed dedupe.
function pngDataUrlAt(width: number, height: number): string {
  const bytes = new Uint8Array(PNG_BYTES);
  const view = new DataView(bytes.buffer);
  view.setUint32(16, width);
  view.setUint32(20, height);
  return `data:image/png;base64,${Buffer.from(bytes).toString("base64")}`;
}

function captureRecorder() {
  const pages: { width: number; height: number }[] = [];
  return {
    pages,
    capture: async (_html: string, page: { index: number; width: number; height: number }) => {
      pages.push({ width: page.width, height: page.height });
      return PNG_DATA_URL;
    },
  };
}

test("studio:cover-render returns both ratio previews for a 素材库 image", async () => {
  const recorder = captureRecorder();
  const harness = await makeStudioHarness({
    withMediaLibrary: true,
    captureCardHtml: recorder.capture,
  });
  const asset = await harness.mediaLibrary.importImage({ bytes: PNG_BYTES, fileName: "base.png" });

  const result = expectOk<StudioCoverRenderResponse>(
    await harness.handlers["studio:cover-render"]({
      title: "封面标题",
      align: "center",
      theme: "apple",
      focus: { x: 0.2, y: 0.5 },
      baseImageId: asset.id,
    }),
  );
  assert.equal(result.usedFallback, false);
  assert.deepEqual(result.source, { width: 1, height: 1 });
  assert.deepEqual(result.focus, { x: 0.2, y: 0.5 });
  assert.deepEqual(
    result.previews.map((preview) => `${preview.width}x${preview.height}`),
    ["1080x460", "1080x1080"],
  );
  assert.deepEqual(recorder.pages, [
    { width: 1080, height: 460 },
    { width: 1080, height: 1080 },
  ]);
  assert.equal(harness.pushes.length, 0);
});

test("studio:cover-render uses the token gradient without a base image", async () => {
  const harness = await makeStudioHarness({
    withMediaLibrary: true,
    captureCardHtml: async () => PNG_DATA_URL,
  });
  const result = expectOk<StudioCoverRenderResponse>(
    await harness.handlers["studio:cover-render"]({
      title: "纯文字封面",
      align: "left",
      theme: "paper",
      focus: { x: 0.5, y: 0.5 },
    }),
  );
  assert.equal(result.usedFallback, true);
  assert.equal(result.source, null);
  assert.equal(result.previews.length, 2);
  for (const preview of result.previews) {
    assert.ok(preview.html.includes("cover-fallback"));
    assert.ok(!preview.html.includes("<img"));
  }
});

test("studio:cover-render unknown baseImageId is COVER_IMAGE_NOT_FOUND", async () => {
  const harness = await makeStudioHarness({
    withMediaLibrary: true,
    captureCardHtml: async () => PNG_DATA_URL,
  });
  const result = await harness.handlers["studio:cover-render"]({
    title: "封面",
    align: "left",
    theme: "apple",
    focus: { x: 0, y: 0 },
    baseImageId: "missing-asset",
  });
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.error.code, "COVER_IMAGE_NOT_FOUND");
});

test("studio:cover-render rejects malformed payloads without writing or pushing", async () => {
  const harness = await makeStudioHarness({
    withMediaLibrary: true,
    captureCardHtml: async () => PNG_DATA_URL,
  });
  await harness.mediaLibrary.importImage({ bytes: PNG_BYTES, fileName: "base.png" });
  const before = (await harness.mediaLibrary.listAssets()).length;
  const malformed: unknown[] = [
    null,
    "cover",
    { title: 42, align: "left", theme: "apple", focus: { x: 0, y: 0 } },
    { title: "   ", align: "left", theme: "apple", focus: { x: 0, y: 0 } },
    { title: "封面", align: "left", theme: "apple", focus: { x: "a", y: 0 } },
    { title: "封面", align: "left", theme: "apple", focus: null },
    { title: "封面", align: "left", theme: "apple" },
    { title: "封面", align: "middle", theme: "apple", focus: { x: 0, y: 0 } },
    { title: "封面", align: "left", theme: "neon", focus: { x: 0, y: 0 } },
    { title: "封面", align: "left", theme: "apple", focus: { x: 0, y: 0 }, baseImageId: 7 },
  ];
  for (const payload of malformed) {
    const result = await harness.handlers["studio:cover-render"](payload);
    assert.equal(result.ok, false, JSON.stringify(payload));
    if (!result.ok) assert.equal(result.error.code, "COVER_INVALID_OPTION");
  }
  assert.equal((await harness.mediaLibrary.listAssets()).length, before);
  assert.equal(harness.pushes.length, 0);
});

test("studio:cover-save stores both covers in the 素材库 and never pushes", async () => {
  let scheduleCalls = 0;
  const harness = await makeStudioHarness({
    withMediaLibrary: true,
    captureCardHtml: async (_html, page) => pngDataUrlAt(page.width, page.height),
    scheduleStore: {
      markReadyForDraft: async () => {
        scheduleCalls += 1;
        return {};
      },
      markAttentionForDraft: async () => {
        scheduleCalls += 1;
        return {};
      },
    },
  });
  const asset = await harness.mediaLibrary.importImage({ bytes: PNG_BYTES, fileName: "base.png" });
  const payload = {
    title: "封面保存",
    align: "center",
    theme: "apple",
    focus: { x: 0.2, y: 0.5 },
    baseImageId: asset.id,
  };
  const first = expectOk<StudioCoverSaveResponse>(
    await harness.handlers["studio:cover-save"](payload),
  );
  assert.deepEqual(
    first.covers.map((cover) => cover.ratio),
    ["hero", "square"],
  );
  assert.match(first.covers[0]!.asset.fileName, /^wechat-cover-hero-1080x460\.png$/);
  assert.match(first.covers[1]!.asset.fileName, /^wechat-cover-square-1080x1080\.png$/);
  for (const cover of first.covers) assert.equal(cover.asset.folder, "公众号封面");
  assert.equal(harness.pushes.length, 0);
  assert.equal(scheduleCalls, 0);

  const second = expectOk<StudioCoverSaveResponse>(
    await harness.handlers["studio:cover-save"](payload),
  );
  assert.deepEqual(
    second.covers.map((cover) => cover.deduped),
    [true, true],
    "identical captures must dedupe onto existing assets",
  );
});

test("studio:cover-save refuses without capture or a media library", async () => {
  const noCapture = await makeStudioHarness({ withMediaLibrary: true });
  const withoutCapture = await noCapture.handlers["studio:cover-save"]({
    title: "封面",
    align: "left",
    theme: "apple",
    focus: { x: 0, y: 0 },
  });
  assert.equal(withoutCapture.ok, false);
  if (!withoutCapture.ok) assert.equal(withoutCapture.error.code, "RENDER_FAILED");

  const noLibrary = await makeStudioHarness({ captureCardHtml: async () => PNG_DATA_URL });
  const withoutLibrary = await noLibrary.handlers["studio:cover-save"]({
    title: "封面",
    align: "left",
    theme: "apple",
    focus: { x: 0, y: 0 },
  });
  assert.equal(withoutLibrary.ok, false);
  if (!withoutLibrary.ok) assert.equal(withoutLibrary.error.code, "INTERNAL_ERROR");
});
