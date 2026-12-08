import assert from "node:assert/strict";
import test from "node:test";
import {
  BRAND_KIT_DEFAULT_COLORS,
  BRAND_KIT_LIMIT,
  BrandKitError,
  buildBrandTheme,
  extractBrandPalette,
  suggestBrandColors,
} from "../packages/core/src/studio/brand-kit.ts";
import { BrandKitStore } from "../packages/core/src/studio/brand-kit-store.ts";
import type { RgbaImage } from "../packages/core/src/studio/brand-kit-png.ts";
import { STUDIO_TOKEN_NAMES } from "../packages/core/src/studio/tokens.ts";
import { makeStudioHarness, PNG_DATA_URL } from "./helpers/ipc-studio-harness.ts";

const RGB_RED = [255, 0, 0, 255];
const RGB_NEAR_RED = [252, 2, 2, 255];
const RGB_BLUE = [0, 0, 255, 255];
const RGB_CLEAR = [0, 0, 0, 0];

function sampleImage(pixels: number[][]): RgbaImage {
  return { width: pixels.length, height: 1, data: Uint8Array.from(pixels.flat()) };
}

function whiteContrastColors() {
  return {
    background: "#ffffff",
    foreground: "#f4f4f4",
    accent: "#f0f0f0",
    muted: "#f2f2f2",
    surface: "#ffffff",
  };
}

test("extractBrandPalette merges near colors, skips transparent pixels, stays deterministic", () => {
  const rgba = Uint8Array.from([...RGB_RED, ...RGB_RED, ...RGB_NEAR_RED, ...RGB_BLUE, ...RGB_CLEAR]);
  const first = extractBrandPalette(rgba);
  const second = extractBrandPalette(rgba);
  assert.deepEqual(first, second);
  assert.equal(first.totalPixels, 5);
  assert.equal(first.opaquePixels, 4);
  assert.deepEqual(
    first.colors.map((color) => color.hex),
    ["#ff0000", "#0000ff"],
  );
  assert.equal(first.colors[0]!.coverage, 0.75);
  assert.equal(first.colors[1]!.coverage, 0.25);
  assert.deepEqual(extractBrandPalette(rgba, { maxColors: 1 }).colors, [first.colors[0]]);
});

test("extractBrandPalette rejects malformed RGBA buffers", () => {
  assert.throws(
    () => extractBrandPalette(new Uint8Array([1, 2, 3])),
    (error: unknown) => error instanceof BrandKitError && error.code === "BRAND_KIT_IMAGE_INVALID",
  );
});

test("suggestBrandColors returns five valid hex roles from a palette", () => {
  const palette = extractBrandPalette(
    Uint8Array.from([...RGB_RED, ...RGB_RED, ...RGB_BLUE, ...RGB_CLEAR]),
  );
  const colors = suggestBrandColors(palette);
  assert.deepEqual(Object.keys(colors).sort(), [
    "accent",
    "background",
    "foreground",
    "muted",
    "surface",
  ]);
  for (const value of Object.values(colors)) assert.match(value, /^#[0-9a-f]{6}$/);
});

test("buildBrandTheme maps every studio token and meets WCAG AA for the default palette", () => {
  const theme = buildBrandTheme(BRAND_KIT_DEFAULT_COLORS);
  for (const name of STUDIO_TOKEN_NAMES) {
    assert.match(theme.theme[name]!, /^#[0-9a-f]{6}$/);
  }
  assert.equal(theme.theme["--studio-bg"], BRAND_KIT_DEFAULT_COLORS.background);
  assert.deepEqual(theme.warnings, []);
  assert.ok(theme.contrasts.body >= 4.5);
  assert.ok(theme.contrasts.muted >= 4.5);
  assert.ok(theme.contrasts.title >= 3);
  assert.ok(theme.contrasts.accent >= 3);
  assert.deepEqual(buildBrandTheme(BRAND_KIT_DEFAULT_COLORS), theme);
});

test("buildBrandTheme repairs low-contrast colors and reports adjusted roles", () => {
  const theme = buildBrandTheme(whiteContrastColors());
  assert.ok(theme.warnings.length >= 3);
  for (const warning of theme.warnings) {
    assert.notEqual(warning.adjusted, warning.requested);
    assert.ok(warning.ratio >= warning.minRatio);
  }
  const roles = theme.warnings.map((warning) => warning.role);
  assert.ok(roles.includes("foreground"));
  assert.ok(roles.includes("accent"));
  assert.ok(roles.includes("muted"));
  assert.ok(theme.contrasts.body >= 4.5);
  assert.ok(theme.contrasts.accent >= 3);
});

test("BrandKitStore enforces the limit, persists, activates and removes", async () => {
  const { storage } = await makeStudioHarness();
  const store = new BrandKitStore({ storage });
  const created = [];
  for (let index = 0; index < BRAND_KIT_LIMIT; index += 1) {
    created.push(
      await store.save({
        name: `Kit ${index + 1}`,
        colors: BRAND_KIT_DEFAULT_COLORS,
        fontPairId: "system",
      }),
    );
  }
  assert.equal(created[0]!.id, "kit-0001");
  await assert.rejects(
    store.save({ name: "Overflow", colors: BRAND_KIT_DEFAULT_COLORS, fontPairId: "system" }),
    (error: unknown) => error instanceof BrandKitError && error.code === "BRAND_KIT_LIMIT",
  );
  const reloaded = new BrandKitStore({ storage });
  assert.equal((await reloaded.list()).kits.length, BRAND_KIT_LIMIT);
  const activated = await reloaded.activate(created[1]!.id);
  assert.equal(activated.activeId, created[1]!.id);
  const removed = await reloaded.remove(created[1]!.id);
  assert.deepEqual(removed, { id: created[1]!.id, removed: true, activeId: null });
  await assert.rejects(
    reloaded.remove(created[1]!.id),
    (error: unknown) => error instanceof BrandKitError && error.code === "BRAND_KIT_NOT_FOUND",
  );
});

test("brand kit IPC extracts a palette with the injected sampler", async () => {
  const harness = await makeStudioHarness({
    withMediaLibrary: true,
    sampleImageRgba: async () => sampleImage([RGB_RED, RGB_RED, RGB_BLUE, RGB_CLEAR]),
  });
  const asset = await harness.mediaLibrary.importImage({
    bytes: Buffer.from(PNG_DATA_URL.split(",")[1]!, "base64"),
    fileName: "logo.png",
    folder: "品牌",
    tags: ["logo"],
    alt: "logo",
  });
  const result = await harness.handlers["studio:brand-kit-extract-palette"]({
    assetId: asset.id,
  });
  assert.equal(result.ok, true);
  if (!result.ok) return;
  const data = result.data as {
    palette: { colors: { hex: string; coverage: number }[] };
    suggestedColors: Record<string, string>;
  };
  assert.equal(data.palette.colors[0]!.hex, "#ff0000");
  assert.equal(data.palette.colors[0]!.coverage, 0.666667);
  assert.match(data.suggestedColors.background!, /^#[0-9a-f]{6}$/);

  const badId = await harness.handlers["studio:brand-kit-extract-palette"]({ assetId: "nope" });
  assert.equal(badId.ok, false);
  const missing = await harness.handlers["studio:brand-kit-extract-palette"]({
    assetId: "a".repeat(64),
  });
  assert.equal(missing.ok, false);
  if (!missing.ok) assert.equal(missing.error.code, "MEDIA_ASSET_MISSING");
});

test("brand kit IPC guards contrast, confirms, lists and deletes", async () => {
  const harness = await makeStudioHarness();
  const list = await harness.handlers["studio:brand-kit-list"](undefined);
  assert.equal(list.ok, true);
  if (list.ok) {
    const data = list.data as { kits: unknown[]; limit: number; fontPairs: unknown[] };
    assert.equal(data.kits.length, 0);
    assert.equal(data.limit, BRAND_KIT_LIMIT);
    assert.equal(data.fontPairs.length, 5);
  }

  const blocked = await harness.handlers["studio:brand-kit-save"]({
    name: "Low contrast",
    colors: whiteContrastColors(),
    fontPairId: "system",
    activate: true,
  });
  assert.equal(blocked.ok, true);
  if (blocked.ok) {
    const data = blocked.data as { applied: boolean; requiresConfirmation: boolean; warnings: unknown[] };
    assert.equal(data.applied, false);
    assert.equal(data.requiresConfirmation, true);
    assert.ok(data.warnings.length > 0);
  }
  const afterBlock = await harness.handlers["studio:brand-kit-list"](undefined);
  if (afterBlock.ok) assert.equal((afterBlock.data as { kits: unknown[] }).kits.length, 0);

  const saved = await harness.handlers["studio:brand-kit-save"]({
    name: "Confirmed",
    colors: whiteContrastColors(),
    fontPairId: "songti",
    activate: true,
    confirm: true,
  });
  assert.equal(saved.ok, true);
  if (saved.ok) {
    const data = saved.data as { applied: boolean; activeId: string; kit: { id: string }; theme: Record<string, string> };
    assert.equal(data.applied, true);
    assert.equal(data.activeId, data.kit.id);
    assert.match(data.theme["--studio-bg"]!, /^#[0-9a-f]{6}$/);
  }

  const invalid = await harness.handlers["studio:brand-kit-save"]({
    name: "",
    colors: BRAND_KIT_DEFAULT_COLORS,
    fontPairId: "system",
  });
  assert.equal(invalid.ok, false);
  if (!invalid.ok) assert.equal(invalid.error.code, "BRAND_KIT_INVALID");

  const removed = await harness.handlers["studio:brand-kit-delete"]({ id: "kit-0001" });
  assert.equal(removed.ok, true);
  const missing = await harness.handlers["studio:brand-kit-delete"]({ id: "kit-0001" });
  assert.equal(missing.ok, false);
  if (!missing.ok) assert.equal(missing.error.code, "BRAND_KIT_NOT_FOUND");
});

test("brand kit preview renders all four cards with the brand tokens", async () => {
  const harness = await makeStudioHarness();
  const save = await harness.handlers["studio:brand-kit-save"]({
    name: "Preview Kit",
    colors: BRAND_KIT_DEFAULT_COLORS,
    fontPairId: "serif",
  });
  assert.equal(save.ok, true);
  const result = await harness.handlers["studio:brand-kit-preview"]({
    kitId: "kit-0001",
    capture: false,
  });
  assert.equal(result.ok, true);
  if (!result.ok) return;
  const data = result.data as {
    kitId: string;
    colors: { background: string };
    theme: Record<string, string>;
    fontPair: { id: string; title: string; body: string };
    previews: Record<string, { html: string; pngDataUrl?: string }>;
  };
  assert.equal(data.kitId, "kit-0001");
  assert.equal(data.colors.background, BRAND_KIT_DEFAULT_COLORS.background);
  assert.equal(data.theme["--studio-bg"], BRAND_KIT_DEFAULT_COLORS.background);
  assert.equal(data.fontPair.id, "serif");
  for (const key of ["quote", "code", "chart", "cover"] as const) {
    assert.ok(data.previews[key]!.html.includes("--studio-bg"));
    assert.equal(data.previews[key]!.pngDataUrl, undefined);
    assert.ok(
      key === "code" ||
        data.previews[key]!.html.includes(data.fontPair.body) ||
        data.previews[key]!.html.includes(data.fontPair.title),
    );
  }
  const unknown = await harness.handlers["studio:brand-kit-preview"]({ kitId: "kit-9999" });
  assert.equal(unknown.ok, false);
  if (!unknown.ok) assert.equal(unknown.error.code, "BRAND_KIT_NOT_FOUND");
  const badFont = await harness.handlers["studio:brand-kit-preview"]({ fontPairId: "comic" });
  assert.equal(badFont.ok, false);
  if (!badFont.ok) assert.equal(badFont.error.code, "BRAND_KIT_INVALID");
});
