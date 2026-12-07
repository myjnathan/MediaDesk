import assert from "node:assert/strict";
import test from "node:test";
import type {
  StudioCollageRenderResponse,
  StudioCollageSaveResponse,
} from "../apps/desktop/src/shared/ipc-studio-types.ts";
import type { CollageImageSource, CollagePreset } from "../packages/core/src/studio/collage.ts";
import {
  COLLAGE_CANVAS_RATIOS,
  COLLAGE_GUTTER_BOUNDS,
  COLLAGE_MAX_IMAGES,
  COLLAGE_MIN_IMAGES,
  COLLAGE_PADDING_BOUNDS,
  COLLAGE_PRESETS,
  buildCollage,
  computeCollageCrop,
  computeCollageLayout,
  computeContainCrop,
  renderCollageHtml,
} from "../packages/core/src/studio/collage.ts";
import type { TokenMap } from "../packages/core/src/studio/tokens.ts";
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
const PRESETS = Object.keys(COLLAGE_PRESETS) as CollagePreset[];

function sources(count: number): CollageImageSource[] {
  return Array.from({ length: count }, (_, index) => ({
    dataUrl: `data:image/png;base64,QUJD${index}`,
    width: 800 + index * 10,
    height: 600 + index * 10,
  }));
}

function expectedGrid(preset: CollagePreset, count: number): [number, number] {
  if (preset === "row") return [count, 1];
  if (preset === "column") return [1, count];
  const columns = COLLAGE_PRESETS[preset].columns;
  return [columns, Math.ceil(count / columns)];
}

test("computeCollageLayout tiles every preset and image count without overlap", () => {
  for (const preset of PRESETS) {
    for (let count = COLLAGE_MIN_IMAGES; count <= COLLAGE_MAX_IMAGES; count += 1) {
      const result = computeCollageLayout({
        images: count,
        preset,
        canvasRatio: "xhs",
        gutter: 16,
        padding: 24,
      });
      assert.equal(result.ok, true, `${preset}/${count}`);
      if (!result.ok) continue;
      const layout = result.layout;
      const [columns, rows] = expectedGrid(preset, count);
      assert.equal(layout.columns, columns, `${preset}/${count} columns`);
      assert.equal(layout.rows, rows, `${preset}/${count} rows`);
      assert.equal(layout.cells.length, count);

      const { padding, gutter, width, height } = layout;
      for (const rect of layout.cells) {
        assert.ok(rect.x >= padding - EPS && rect.y >= padding - EPS);
        assert.ok(rect.x + rect.width <= width - padding + EPS);
        assert.ok(rect.y + rect.height <= height - padding + EPS);
        assert.ok(rect.width > 0 && rect.height > 0);
      }
      for (let a = 0; a < layout.cells.length; a += 1) {
        for (let b = a + 1; b < layout.cells.length; b += 1) {
          const left = layout.cells[a]!;
          const right = layout.cells[b]!;
          const overlap =
            left.x + EPS < right.x + right.width &&
            right.x + EPS < left.x + left.width &&
            left.y + EPS < right.y + right.height &&
            right.y + EPS < left.y + left.height;
          assert.equal(overlap, false, `${preset}/${count} cells ${a}/${b} overlap`);
        }
      }

      // Adjacent gutters inside a row and between rows both equal the setting.
      for (let row = 0; row < rows; row += 1) {
        const rowCells = layout.cells.slice(row * columns, (row + 1) * columns);
        for (let i = 0; i < rowCells.length - 1; i += 1) {
          const gap = rowCells[i + 1]!.x - (rowCells[i]!.x + rowCells[i]!.width);
          assert.ok(Math.abs(gap - gutter) < 1e-6, `${preset}/${count} column gap`);
        }
        if (row > 0) {
          const previous = layout.cells[(row - 1) * columns]!;
          assert.ok(Math.abs(rowCells[0]!.y - (previous.y + previous.height) - gutter) < 1e-6);
        }
      }

      // Cells + gutters + padding exactly tile the canvas area.
      const cellArea = layout.cells.reduce((sum, rect) => sum + rect.width * rect.height, 0);
      let gutterArea = 0;
      for (let row = 0; row < rows; row += 1) {
        const rowCells = layout.cells.slice(row * columns, (row + 1) * columns);
        for (let i = 0; i < rowCells.length - 1; i += 1) {
          gutterArea += gutter * rowCells[i]!.height;
        }
        if (row > 0) gutterArea += gutter * (width - 2 * padding);
      }
      const paddingArea = width * height - (width - 2 * padding) * (height - 2 * padding);
      const total = cellArea + gutterArea + paddingArea;
      assert.ok(Math.abs(total - width * height) <= 0.5, `${preset}/${count} area ${total}`);
    }
  }
});

test("computeCollageLayout auto canvas squares each cell and stays exact", () => {
  for (const preset of PRESETS) {
    const result = computeCollageLayout({ images: 5, preset, canvasRatio: "auto", gutter: 10, padding: 20 });
    assert.equal(result.ok, true);
    if (!result.ok) continue;
    const layout = result.layout;
    const cell = layout.cells[0]!;
    assert.ok(Math.abs(cell.height - cell.width) < 1e-6);
    assert.ok(
      Math.abs(layout.height - (layout.padding * 2 + layout.rows * cell.height + (layout.rows - 1) * layout.gutter)) <
        1e-6,
    );
    assert.equal(COLLAGE_CANVAS_RATIOS.auto.width, layout.width);
  }
});

test("computeCollageLayout clamps gutter and padding to documented bounds", () => {
  const high = computeCollageLayout({ images: 4, preset: "grid-2x2", canvasRatio: "xhs", gutter: 999, padding: 999 });
  assert.equal(high.ok, true);
  if (high.ok) {
    assert.equal(high.layout.gutter, COLLAGE_GUTTER_BOUNDS.max);
    assert.equal(high.layout.padding, COLLAGE_PADDING_BOUNDS.max);
  }
  const low = computeCollageLayout({ images: 4, preset: "grid-2x2", canvasRatio: "xhs", gutter: -10, padding: -10 });
  assert.equal(low.ok, true);
  if (low.ok) {
    assert.equal(low.layout.gutter, COLLAGE_GUTTER_BOUNDS.min);
    assert.equal(low.layout.padding, COLLAGE_PADDING_BOUNDS.min);
  }
});

test("computeCollageLayout rejects impossible grids without throwing", () => {
  for (const images of [0, 1, 10, 3.5]) {
    const result = computeCollageLayout({ images, preset: "grid-3x3", canvasRatio: "xhs" });
    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.code, "COLLAGE_INVALID_OPTION");
  }
  for (const gutter of ["16", Number.NaN, Number.POSITIVE_INFINITY]) {
    const result = computeCollageLayout({
      images: 4,
      preset: "grid-2x2",
      canvasRatio: "xhs",
      gutter: gutter as never,
    });
    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.code, "COLLAGE_INVALID_OPTION");
  }
  for (const overrides of [
    { preset: "mosaic" as never },
    { canvasRatio: "wide" as never },
  ]) {
    const result = computeCollageLayout({ images: 4, preset: "grid-2x2", canvasRatio: "xhs", ...overrides });
    assert.equal(result.ok, false);
  }
});

test("cover crop fills the cell, samples in-bounds, and follows the focal point", () => {
  const sourceWidth = 2000;
  const sourceHeight = 1000;
  const targetWidth = 300;
  const targetHeight = 200;
  for (const focus of [{ x: 0, y: 0 }, { x: 0.5, y: 0.5 }, { x: 1, y: 1 }]) {
    const crop = computeCollageCrop(sourceWidth, sourceHeight, targetWidth, targetHeight, "cover", focus);
    assert.ok(Math.abs(crop.width / crop.height - targetWidth / targetHeight) < 1e-9);
    assert.ok(crop.x >= -EPS && crop.y >= -EPS);
    assert.ok(crop.x + crop.width <= sourceWidth + EPS);
    assert.ok(crop.y + crop.height <= sourceHeight + EPS);
    assert.ok(crop.offsetX <= EPS && crop.offsetY <= EPS);
    assert.ok(crop.offsetX + crop.scaledWidth >= targetWidth - EPS);
    assert.ok(crop.offsetY + crop.scaledHeight >= targetHeight - EPS);
  }
  const left = computeCollageCrop(sourceWidth, sourceHeight, targetWidth, targetHeight, "cover", { x: 0, y: 0.5 });
  const right = computeCollageCrop(sourceWidth, sourceHeight, targetWidth, targetHeight, "cover", { x: 1, y: 0.5 });
  assert.ok(left.x < right.x);
});

test("contain crop letterboxes symmetrically and never samples out of bounds", () => {
  const crop = computeContainCrop(2000, 1000, 300, 300);
  assert.equal(crop.x, 0);
  assert.equal(crop.y, 0);
  assert.ok(Math.abs(crop.scale - 0.15) < 1e-12);
  assert.ok(crop.offsetX >= 0 && crop.offsetY >= 0);
  assert.ok(Math.abs(crop.offsetX * 2 + crop.scaledWidth - 300) < 1e-9);
  assert.ok(Math.abs(crop.offsetY * 2 + crop.scaledHeight - 300) < 1e-9);
});

test("buildCollage rejects malformed images and options without throwing", () => {
  const base = {
    preset: "grid-3x3" as const,
    canvasRatio: "xhs" as const,
    theme: "apple" as const,
  };
  for (const images of [[], sources(1), sources(10)]) {
    const result = buildCollage({ ...base, images });
    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.code, "COLLAGE_INVALID_OPTION");
  }
  for (const images of [
    [{ dataUrl: "", width: 10, height: 10 }],
    [{ dataUrl: "data:x", width: 0, height: 10 }],
    [{ dataUrl: "data:x", width: 10, height: -1 }],
    [{ dataUrl: "data:x", width: 10, height: 10, fit: "stretch" }],
    [{ dataUrl: "data:x", width: 10, height: 10, focus: { x: "a", y: 0 } }],
    [{ dataUrl: "data:x", width: 10, height: 10, caption: 42 }],
  ]) {
    const result = buildCollage({ ...base, images: [...images, ...sources(1)] as never });
    assert.equal(result.ok, false, JSON.stringify(images));
    if (!result.ok) assert.equal(result.code, "COLLAGE_INVALID_OPTION");
  }
  const badTheme = buildCollage({ ...base, images: sources(2), theme: "neon" as never });
  assert.equal(badTheme.ok, false);
});

test("buildCollage clamps focus into the documented 0–1 range", () => {
  const result = buildCollage({
    images: [{ dataUrl: "data:x", width: 100, height: 100, focus: { x: 2, y: -1 } }, ...sources(1)],
    preset: "grid-2x2",
    canvasRatio: "xhs",
    theme: "apple",
  });
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.deepEqual(result.collage.cells[0]!.focus, { x: 1, y: 0 });
});

test("renderCollageHtml is byte-identical, token-only, and escapes captions", () => {
  const built = buildCollage({
    images: [
      { ...sources(1)[0]!, caption: '<script>alert("x")</script>&' },
      ...sources(3),
    ],
    preset: "grid-2x2",
    canvasRatio: "xhs",
    gutter: 12,
    padding: 20,
    theme: "paper",
  });
  assert.equal(built.ok, true);
  if (!built.ok) return;
  const first = renderCollageHtml(built.collage, { theme: "paper", tokens: TOKENS });
  const second = renderCollageHtml(built.collage, { theme: "paper", tokens: TOKENS });
  assert.equal(first, second);
  const withoutTokens = first.replace(/:root\s*\{[^}]*\}/u, "");
  assert.ok(!HEX.test(withoutTokens), "literal hex outside token definitions");
  assert.ok(!RGB.test(withoutTokens), "literal rgb/hsl outside token definitions");
  assert.ok(first.includes("var(--studio-bg)"));
  assert.ok(first.includes("var(--studio-fg)"));
  assert.ok(first.includes("var(--radius-control"));
  assert.ok(first.includes('data-preset="grid-2x2"'));
  assert.ok(first.includes('data-cells="4"'));
  assert.ok(first.includes('data-columns="2"'));
  assert.ok(first.includes('data-rows="2"'));
  assert.ok(first.includes('data-gutter="12"'));
  assert.ok(first.includes('data-padding="20"'));
  assert.ok(!first.includes("<script>"));
  assert.ok(first.includes("&lt;script&gt;"));
  assert.ok(first.includes("&amp;"));
});

const PNG_BYTES = new Uint8Array(Buffer.from(PNG_DATA_URL.split(",")[1]!, "base64"));

// Distinct valid PNG headers so content-addressed imports do not collapse.
function pngAt(width: number, height: number): Uint8Array {
  const bytes = new Uint8Array(PNG_BYTES);
  const view = new DataView(bytes.buffer);
  view.setUint32(16, width);
  view.setUint32(20, height);
  return bytes;
}

async function fiveAssets(harness: StudioHarness): Promise<string[]> {
  const ids: string[] = [];
  for (let index = 0; index < 5; index += 1) {
    const asset = await harness.mediaLibrary.importImage({
      bytes: pngAt(20 + index, 16 + index),
      fileName: `grid-${index}.png`,
    });
    ids.push(asset.id);
  }
  return ids;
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

test("studio:collage-render returns a 3×2 preview for five 素材库 images", async () => {
  const recorder = captureRecorder();
  const harness = await makeStudioHarness({ withMediaLibrary: true, captureCardHtml: recorder.capture });
  const assetIds = await fiveAssets(harness);
  const result = expectOk<StudioCollageRenderResponse>(
    await harness.handlers["studio:collage-render"]({
      images: assetIds.map((assetId) => ({ assetId })),
      preset: "grid-3x3",
      canvasRatio: "xhs",
      gutter: 16,
      padding: 24,
      theme: "apple",
      capture: false,
    }),
  );
  assert.equal(result.width, 1080);
  assert.equal(result.height, 1440);
  assert.equal(result.columns, 3);
  assert.equal(result.rows, 2);
  assert.equal(result.cells.length, 5);
  assert.equal(recorder.pages.length, 0);
  assert.equal(result.pngDataUrl, undefined);
  assert.ok(result.cells.every((cell) => cell.previewDataUrl.startsWith("data:image/png;base64,")));
  assert.ok(result.html.includes('data-cells="5"'));
  assert.equal(harness.pushes.length, 0);
});

test("studio:collage-render captures one PNG at the canvas size", async () => {
  const recorder = captureRecorder();
  const harness = await makeStudioHarness({ withMediaLibrary: true, captureCardHtml: recorder.capture });
  const assetIds = await fiveAssets(harness);
  const result = expectOk<StudioCollageRenderResponse>(
    await harness.handlers["studio:collage-render"]({
      images: assetIds.map((assetId) => ({ assetId, fit: "contain" })),
      preset: "grid-3x3",
      canvasRatio: "square",
      theme: "ink",
      capture: true,
    }),
  );
  assert.deepEqual(recorder.pages, [{ index: 0, width: 1080, height: 1080 }]);
  assert.equal(result.pngDataUrl, PNG_DATA_URL);
  assert.equal(result.cells[0]!.fit, "contain");
});

test("studio:collage-save stores the PNG under the 拼版 folder only", async () => {
  const harness = await makeStudioHarness({
    withMediaLibrary: true,
    captureCardHtml: async () => PNG_DATA_URL,
  });
  const assetIds = await fiveAssets(harness);
  const payload = {
    images: assetIds.map((assetId) => ({ assetId })),
    preset: "grid-3x3",
    canvasRatio: "xhs",
    theme: "apple",
  };
  const first = expectOk<StudioCollageSaveResponse>(
    await harness.handlers["studio:collage-save"](payload),
  );
  assert.equal(first.deduped, false);
  assert.equal(first.asset.folder, "拼版");
  assert.deepEqual(first.asset.tags, ["拼版"]);
  const second = expectOk<StudioCollageSaveResponse>(
    await harness.handlers["studio:collage-save"](payload),
  );
  assert.equal(second.deduped, true);
  assert.equal(harness.pushes.length, 0);
});

test("studio:collage-* returns structured errors for impossible requests", async () => {
  const harness = await makeStudioHarness({
    withMediaLibrary: true,
    captureCardHtml: async () => PNG_DATA_URL,
  });
  const assetIds = await fiveAssets(harness);
  for (const payload of [
    { images: [], preset: "grid-3x3", canvasRatio: "xhs", theme: "apple" },
    {
      images: assetIds.slice(0, 1).map((assetId) => ({ assetId })),
      preset: "grid-3x3",
      canvasRatio: "xhs",
      theme: "apple",
    },
    {
      images: assetIds.slice(0, 2).map((assetId) => ({ assetId })),
      preset: "grid-3x3",
      canvasRatio: "xhs",
      theme: "apple",
      gutter: "wide",
    },
    {
      images: assetIds.slice(0, 2).map((assetId) => ({ assetId })),
      preset: "mosaic",
      canvasRatio: "xhs",
      theme: "apple",
    },
    { not: "images" },
  ]) {
    const rendered = await harness.handlers["studio:collage-render"](payload);
    assert.equal(expectError(rendered).code, "COLLAGE_INVALID_OPTION", JSON.stringify(payload));
    const saved = await harness.handlers["studio:collage-save"](payload);
    assert.equal(expectError(saved).code, "COLLAGE_INVALID_OPTION");
  }
  const missing = await harness.handlers["studio:collage-render"]({
    images: [{ assetId: "A".repeat(64) }, { assetId: "B".repeat(64) }],
    preset: "grid-2x2",
    canvasRatio: "xhs",
    theme: "apple",
  });
  assert.equal(expectError(missing).code, "COLLAGE_INVALID_OPTION");
  assert.equal(harness.pushes.length, 0);
});
