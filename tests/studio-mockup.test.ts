import assert from "node:assert/strict";
import test from "node:test";
import type {
  StudioMockupRenderResponse,
  StudioMockupSaveResponse,
} from "../apps/desktop/src/shared/ipc-studio-types.ts";
import {
  MOCKUP_CANVASES,
  MOCKUP_DEFAULT_PADDING,
  MOCKUP_PADDING_BOUNDS,
  MOCKUP_RADIUS_BOUNDS,
  MOCKUP_SHADOW_BOUNDS,
  MOCKUP_TILT_BOUNDS,
  buildMockup,
  computeMockupGeometry,
  renderMockupHtml,
  type MockupBuildOptions,
  type MockupBuildResult,
} from "../packages/core/src/studio/mockup.ts";
import {
  STUDIO_TOKEN_NAMES,
  type TokenMap,
} from "../packages/core/src/studio/tokens.ts";
import { expectError, expectOk } from "./helpers/ipc-base-harness.ts";
import {
  PNG_DATA_URL,
  makeStudioHarness,
  type StudioHarness,
} from "./helpers/ipc-studio-harness.ts";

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
const EPS = 1e-6;
const SOURCE = { dataUrl: "data:image/png;base64,QUJD", width: 2560, height: 1600 };

function baseOptions(overrides: Partial<MockupBuildOptions> = {}): MockupBuildOptions {
  return {
    source: { ...SOURCE },
    frame: "browser",
    canvas: "square",
    background: "gradient",
    theme: "apple",
    padding: MOCKUP_DEFAULT_PADDING,
    ...overrides,
  };
}

function built(result: MockupBuildResult) {
  if (!result.ok) throw new Error(result.message);
  return result.mockup;
}

test("square browser mockup derives the exact screen rect from padding and bezel", () => {
  const mockup = built(buildMockup(baseOptions()));
  assert.equal(mockup.width, 1080);
  assert.equal(mockup.height, 1080);
  // 1080 - 2*64 = 952 content box; bezel = round(0.012*952) = 11; chrome = 48.
  assert.deepEqual(mockup.geometry.outer, { x: 64, y: 64, width: 952, height: 952 });
  assert.deepEqual(mockup.geometry.screen, { x: 75, y: 123, width: 930, height: 882 });
  assert.deepEqual(mockup.geometry.chrome, { x: 75, y: 75, width: 930, height: 48 });
  assert.equal(mockup.geometry.foot, null);
  assert.equal(mockup.geometry.bezel, 11);
  assert.deepEqual(mockup.geometry.caption, { x: 64, y: 988, width: 952, height: 28 });
});

test("cover crop fills the 930×882 screen at the exact scale", () => {
  const mockup = built(buildMockup(baseOptions()));
  const crop = mockup.crop;
  const scale = 882 / 1600;
  assert.ok(Math.abs(crop.scale - scale) < EPS);
  assert.ok(Math.abs(crop.scaledHeight - 882) < EPS);
  assert.ok(Math.abs(crop.scaledWidth - 2560 * scale) < EPS);
  assert.ok(Math.abs(crop.x * crop.scale - (crop.scaledWidth - 930) / 2) < 1e-6);
  assert.ok(Math.abs(crop.y) < EPS);
  assert.ok(crop.x >= 0 && crop.y >= 0);
  assert.ok(crop.x + crop.width <= SOURCE.width + EPS);
  assert.ok(crop.y + crop.height <= SOURCE.height + EPS);
});

test("XHS canvas keeps width-relative bezel and chrome identical to square", () => {
  const square = built(buildMockup(baseOptions()));
  const xhs = built(buildMockup(baseOptions({ canvas: "xhs" })));
  assert.equal(xhs.width, 1080);
  assert.equal(xhs.height, 1440);
  assert.equal(xhs.geometry.bezel, square.geometry.bezel);
  assert.equal(xhs.geometry.chrome?.height, square.geometry.chrome?.height);
  assert.equal(xhs.geometry.screen.width, square.geometry.screen.width);
  // 1440 - 2*64 = 1312 content height; screen = 1312 - 2*11 - 48 = 1242.
  assert.equal(xhs.geometry.screen.height, 1242);
  assert.deepEqual(xhs.geometry.screen, { x: 75, y: 123, width: 930, height: 1242 });
});

test("numeric options are clamped rather than rejected", () => {
  const high = built(
    buildMockup(
      baseOptions({ padding: 999, radius: 999, shadow: 2, tilt: 99, focus: { x: 2, y: -1 } }),
    ),
  );
  assert.equal(high.padding, MOCKUP_PADDING_BOUNDS.max);
  assert.equal(high.radius, MOCKUP_RADIUS_BOUNDS.max);
  assert.equal(high.shadow, MOCKUP_SHADOW_BOUNDS.max);
  assert.equal(high.tilt, MOCKUP_TILT_BOUNDS.max);
  assert.deepEqual(high.focus, { x: 1, y: 0 });

  const low = built(
    buildMockup(baseOptions({ padding: -50, radius: -10, shadow: -3, tilt: -99 })),
  );
  assert.equal(low.padding, MOCKUP_PADDING_BOUNDS.min);
  assert.equal(low.radius, MOCKUP_RADIUS_BOUNDS.min);
  assert.equal(low.shadow, MOCKUP_SHADOW_BOUNDS.min);
  assert.equal(low.tilt, MOCKUP_TILT_BOUNDS.min);

  const fallback = built(
    buildMockup(baseOptions({ padding: Number.NaN, radius: Number.POSITIVE_INFINITY })),
  );
  assert.equal(fallback.padding, MOCKUP_DEFAULT_PADDING);
  assert.equal(fallback.radius, 24);
});

test("over-large padding clamps to the canvas and geometry stays deterministic", () => {
  const mockup = built(
    buildMockup(baseOptions({ frame: "iphone", canvas: "link", padding: 999 })),
  );
  const padding = MOCKUP_PADDING_BOUNDS.max;
  assert.equal(mockup.padding, padding);
  const outer = mockup.geometry.outer;
  assert.ok(outer.x >= padding - EPS && outer.y >= padding - EPS);
  assert.ok(outer.x + outer.width <= 1200 - padding + EPS);
  assert.ok(outer.y + outer.height <= 628 - padding + EPS);
  const screen = mockup.geometry.screen;
  assert.ok(screen.x >= outer.x && screen.x + screen.width <= outer.x + outer.width + EPS);
  assert.ok(screen.y >= outer.y && screen.y + screen.height <= outer.y + outer.height + EPS);
  assert.deepEqual(computeMockupGeometry("iphone", "link", padding), mockup.geometry);
  const first = built(buildMockup(baseOptions()));
  const second = built(buildMockup(baseOptions()));
  assert.deepEqual(first, second);
  assert.deepEqual(MOCKUP_CANVASES.link, { label: "X 链接卡 1.91:1 · 1200×628", width: 1200, height: 628 });
});

test("buildMockup returns structured errors for malformed input", () => {
  for (const options of [
    baseOptions({ frame: "watch" as never }),
    baseOptions({ canvas: "wide" as never }),
    baseOptions({ background: "video" as never }),
    baseOptions({ theme: "neon" as never }),
  ]) {
    const result = buildMockup(options);
    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.code, "MOCKUP_INVALID_OPTION");
  }
  for (const source of [
    null,
    [],
    { dataUrl: "", width: 10, height: 10 },
    { dataUrl: "data:x", width: 0, height: 10 },
    { dataUrl: "data:x", width: 10, height: Number.NaN },
  ]) {
    const result = buildMockup(baseOptions({ source: source as never }));
    assert.equal(result.ok, false, JSON.stringify(source));
    if (!result.ok) assert.equal(result.code, "MOCKUP_INVALID_OPTION");
  }
  assert.equal(buildMockup(baseOptions({ url: 42 as never })).ok, false);
  assert.equal(buildMockup(baseOptions({ caption: {} as never })).ok, false);
  const long = built(buildMockup(baseOptions({ caption: "x".repeat(900) })));
  assert.equal(long.caption.length, 500);
});

test("renderMockupHtml is token-only, escapes text, and is deterministic", () => {
  const mockup = built(
    buildMockup(
      baseOptions({
        theme: "paper",
        url: '<b>"example.com"</b>',
        caption: "<script>alert(1)</script>&",
        frame: "xpost",
        canvas: "xhs",
        background: "solid",
      }),
    ),
  );
  const first = renderMockupHtml(mockup, { theme: "paper", tokens: TOKENS });
  const second = renderMockupHtml(mockup, { theme: "paper", tokens: TOKENS });
  assert.equal(first, second);
  assert.ok(first.startsWith("<!doctype html>"));
  assert.ok(first.includes('<body class="studio-theme-paper">'));

  const withoutRoot = first.replace(/:root\s*\{[^}]*\}/u, "");
  assert.ok(!HEX.test(withoutRoot), "literal hex outside :root");
  assert.ok(!RGB.test(withoutRoot), "literal rgb/hsl outside :root");

  const tokenNames = new Set(STUDIO_TOKEN_NAMES as readonly string[]);
  for (const match of withoutRoot.matchAll(/var\((--studio-[a-z-]+)\)/gu)) {
    assert.ok(tokenNames.has(match[1]!), `unknown studio token ${match[1]}`);
  }
  assert.ok(first.includes("var(--studio-accent)"));
  assert.ok(first.includes("var(--studio-fg)"));

  assert.ok(!first.includes("<script>"));
  assert.ok(first.includes("&lt;script&gt;"));
  assert.ok(first.includes("&amp;"));
  assert.ok(!first.includes("<b>"));
  assert.ok(first.includes("&quot;example.com&quot;"));

  assert.ok(first.includes('data-frame="xpost"'));
  assert.ok(first.includes('data-canvas="xhs"'));
  assert.ok(first.includes('data-background="solid"'));
  assert.ok(first.includes('data-width="1080"'));
  assert.ok(first.includes('data-height="1440"'));
  assert.ok(first.includes('data-has-caption="true"'));
  assert.ok(first.includes("mockup-chrome mockup-chrome--xpost"));
  assert.ok(first.includes("mockup-avatar"));

  const browser = built(buildMockup(baseOptions()));
  const browserHtml = renderMockupHtml(browser, { theme: "apple", tokens: TOKENS });
  assert.ok((browserHtml.match(/class="mockup-dot"/gu) ?? []).length === 3);
  assert.ok(browserHtml.includes("mockup-chrome mockup-chrome--browser"));
  assert.ok(browserHtml.includes("mockup-url-pill"));
});

const PNG_BYTES = new Uint8Array(Buffer.from(PNG_DATA_URL.split(",")[1]!, "base64"));

function pngAt(width: number, height: number): Uint8Array {
  const bytes = new Uint8Array(PNG_BYTES);
  const view = new DataView(bytes.buffer);
  view.setUint32(16, width);
  view.setUint32(20, height);
  return bytes;
}

function captureRecorder() {
  const pages: { index: number; width: number; height: number }[] = [];
  return {
    pages,
    capture: async (_html: string, page: { index: number; width: number; height: number }) => {
      pages.push({ ...page });
      return PNG_DATA_URL;
    },
  };
}

async function seedShot(harness: StudioHarness): Promise<string> {
  const asset = await harness.mediaLibrary.importImage({
    bytes: pngAt(2560, 1600),
    fileName: "shot.png",
  });
  return asset.id;
}

function renderPayload(assetId: string, extra: Record<string, unknown> = {}) {
  return {
    assetId,
    frame: "browser",
    canvas: "square",
    background: "gradient",
    theme: "apple",
    padding: 64,
    url: "example.com",
    caption: "示例图注",
    capture: false,
    ...extra,
  };
}

test("studio:mockup-render previews geometry without touching drafts or media", async () => {
  const recorder = captureRecorder();
  const harness = await makeStudioHarness({ withMediaLibrary: true, captureCardHtml: recorder.capture });
  const assetId = await seedShot(harness);
  const mediaBefore = await harness.mediaLibrary.listAssets();
  const draftBefore = await harness.runtime.getDraft(harness.draftId);

  const result = expectOk<StudioMockupRenderResponse>(
    await harness.handlers["studio:mockup-render"](renderPayload(assetId)),
  );

  assert.equal(result.width, 1080);
  assert.equal(result.height, 1080);
  assert.equal(result.frame, "browser");
  assert.equal(result.canvas, "square");
  assert.deepEqual(result.geometry.outer, { x: 64, y: 64, width: 952, height: 952 });
  assert.deepEqual(result.geometry.screen, { x: 75, y: 123, width: 930, height: 882 });
  assert.deepEqual(result.geometry.chrome, { x: 75, y: 75, width: 930, height: 48 });
  assert.equal(result.crop.scale, 0.55);
  assert.equal(result.sourceWidth, 2560);
  assert.equal(result.sourceHeight, 1600);
  assert.ok(result.previewDataUrl.startsWith("data:image/png;base64,"));
  assert.equal(result.pngDataUrl, undefined);
  assert.equal(recorder.pages.length, 0);
  assert.ok(result.html.includes("mockup-chrome--browser"));
  assert.ok(result.html.includes("mockup-url-pill"));
  assert.ok(result.html.includes("示例图注"));

  assert.deepEqual(await harness.mediaLibrary.listAssets(), mediaBefore);
  assert.deepEqual(await harness.runtime.getDraft(harness.draftId), draftBefore);
  assert.equal(harness.pushes.length, 0);
});

test("studio:mockup-render captures one PNG at the exact canvas size", async () => {
  const recorder = captureRecorder();
  const harness = await makeStudioHarness({ withMediaLibrary: true, captureCardHtml: recorder.capture });
  const assetId = await seedShot(harness);
  const result = expectOk<StudioMockupRenderResponse>(
    await harness.handlers["studio:mockup-render"](
      renderPayload(assetId, { canvas: "story", capture: true }),
    ),
  );
  assert.deepEqual(recorder.pages, [{ index: 0, width: 1080, height: 1920 }]);
  assert.equal(result.pngDataUrl, PNG_DATA_URL);
  assert.equal(result.height, 1920);
});

test("studio:mockup-save stores the PNG under 截图样机 and dedupes repeats", async () => {
  const capture = `data:image/png;base64,${Buffer.from(pngAt(1080, 1080)).toString("base64")}`;
  const harness = await makeStudioHarness({
    withMediaLibrary: true,
    captureCardHtml: async () => capture,
  });
  const assetId = await seedShot(harness);
  const payload = renderPayload(assetId, { frame: "browser", canvas: "square" });

  const first = expectOk<StudioMockupSaveResponse>(
    await harness.handlers["studio:mockup-save"](payload),
  );
  assert.equal(first.deduped, false);
  assert.equal(first.asset.folder, "截图样机");
  assert.deepEqual(first.asset.tags, ["截图样机"]);
  assert.equal(first.asset.fileName, "mockup-browser-square-1080x1080.png");
  assert.equal(first.asset.width, 1080);
  assert.equal(first.asset.height, 1080);
  assert.equal(first.asset.alt, "截图样机");

  const afterFirst = await harness.mediaLibrary.listAssets();
  const second = expectOk<StudioMockupSaveResponse>(
    await harness.handlers["studio:mockup-save"](payload),
  );
  assert.equal(second.deduped, true);
  assert.equal(second.asset.id, first.asset.id);
  assert.deepEqual(
    (await harness.mediaLibrary.listAssets()).map((asset) => asset.id),
    afterFirst.map((asset) => asset.id),
  );
  assert.equal(harness.pushes.length, 0);
});

test("studio:mockup-* returns structured errors and never throws", async () => {
  const harness = await makeStudioHarness({
    withMediaLibrary: true,
    captureCardHtml: async () => PNG_DATA_URL,
  });
  const assetId = await seedShot(harness);
  for (const payload of [
    { frame: "browser", canvas: "square", background: "gradient", theme: "apple" },
    renderPayload(assetId, { frame: "watch" }),
    renderPayload(assetId, { canvas: "wide" }),
    renderPayload(assetId, { background: "video" }),
    renderPayload(assetId, { theme: "neon" }),
    { assetId: "A".repeat(64), frame: "browser", canvas: "square", background: "gradient", theme: "apple" },
    { not: "a payload" },
  ]) {
    const rendered = await harness.handlers["studio:mockup-render"](payload);
    assert.equal(expectError(rendered).code, "MOCKUP_INVALID_OPTION", JSON.stringify(payload));
    const saved = await harness.handlers["studio:mockup-save"](payload);
    assert.equal(expectError(saved).code, "MOCKUP_INVALID_OPTION");
  }
  const noCapturer = await makeStudioHarness({ withMediaLibrary: true });
  const noCaptureId = await seedShot(noCapturer);
  const closed = await noCapturer.handlers["studio:mockup-save"](
    renderPayload(noCaptureId),
  );
  assert.equal(expectError(closed).code, "RENDER_FAILED");
  assert.equal(harness.pushes.length, 0);
  assert.equal(noCapturer.pushes.length, 0);
});
