import assert from "node:assert/strict";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  IllustrationError,
  applyIllustrations,
  clampIllustrationLimit,
  isIllustrationTarget,
  suggestIllustrations,
  type IllustrationAsset,
} from "../packages/core/src/studio/illustration.ts";
import { MediaLibrary } from "../packages/core/src/media/index.ts";
import { MemoryStorageDriver } from "../packages/core/src/storage/storage-driver.ts";
import { createMediaHandlers } from "../apps/desktop/src/main/handlers-media.ts";

function pngBytes(width: number, height: number): Uint8Array {
  const bytes = Buffer.alloc(24);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(bytes, 0);
  bytes.write("IHDR", 12, "ascii");
  bytes.writeUInt32BE(width, 16);
  bytes.writeUInt32BE(height, 20);
  return new Uint8Array(bytes);
}

function asset(
  id: string,
  overrides: Partial<IllustrationAsset> = {},
): IllustrationAsset {
  return {
    id,
    alt: "",
    fileName: `${id}.png`,
    folder: "",
    tags: [],
    width: 1600,
    height: 900,
    ...overrides,
  };
}

const COFFEE = asset("coffee", { alt: "咖啡", tags: ["咖啡"], width: 1600, height: 900 });
const MOUNTAIN = asset("mountain", { alt: "山水", tags: ["山水"], width: 1200, height: 1600 });
const LANDSCAPE = asset("landscape", { width: 1600, height: 900 });
const PORTRAIT = asset("portrait", { width: 900, height: 1200 });
const BANNER = asset("banner", { width: 2350, height: 1000 });

const DRAFT = "# 咖啡豆的产地\n阿拉比卡生长在高海拔。\n\n# 山水的构图\n远景与近景。";

function insertedImageLines(markdown: string): string[] {
  return markdown.split("\n").filter((line) => /^!\[.*\]\(asset:\/\/[^)]+\)$/.test(line));
}

test("ranks the 咖啡 asset first for the 咖啡豆的产地 heading with a named reason", () => {
  const plan = suggestIllustrations({
    markdown: DRAFT,
    assets: [MOUNTAIN, COFFEE],
    target: "wechat-body",
  });
  const coffeeSection = plan.suggestions.find((item) => item.heading === "咖啡豆的产地");
  assert.ok(coffeeSection, "the coffee heading should get a suggestion");
  assert.equal(coffeeSection!.picks[0]!.assetId, COFFEE.id);
  assert.match(coffeeSection!.picks[0]!.reason, /咖啡/);
  assert.ok(coffeeSection!.picks[0]!.matchedTerms.includes("咖啡"));

  const mountainSection = plan.suggestions.find((item) => item.heading === "山水的构图");
  assert.equal(mountainSection!.picks[0]!.assetId, MOUNTAIN.id);
  assert.match(mountainSection!.picks[0]!.reason, /山水/);
});

test("suggestions are byte-identical on a second run (deterministic, no clock/network)", () => {
  const first = suggestIllustrations({ markdown: DRAFT, assets: [MOUNTAIN, COFFEE], target: "wechat-body" });
  const second = suggestIllustrations({ markdown: DRAFT, assets: [MOUNTAIN, COFFEE], target: "wechat-body" });
  assert.equal(JSON.stringify(second.suggestions), JSON.stringify(first.suggestions));
  assert.equal(JSON.stringify(second.sections), JSON.stringify(first.sections));
});

test("applyIllustrations inserts at each section end boundary and preserves original lines", () => {
  const plan = suggestIllustrations({ markdown: DRAFT, assets: [MOUNTAIN, COFFEE], target: "wechat-body" });
  const insertions = plan.suggestions.map((item) => ({
    sectionIndex: item.sectionIndex,
    assetId: item.picks[0]!.assetId,
    alt: item.picks[0]!.alt,
  }));
  const result = applyIllustrations(DRAFT, insertions, {
    allowRepeat: true,
    knownAssetIds: new Set([MOUNTAIN.id, COFFEE.id]),
  });
  assert.equal(result.inserted, 2);
  const images = insertedImageLines(result.markdown);
  assert.equal(images.length, 2);
  assert.ok(result.markdown.includes(`![咖啡](asset://${COFFEE.id})`));
  assert.ok(result.markdown.includes(`![山水](asset://${MOUNTAIN.id})`));
  // The coffee image lands before the 山水 heading; the mountain image lands at EOF.
  assert.ok(result.markdown.indexOf(`asset://${COFFEE.id}`) < result.markdown.indexOf("# 山水的构图"));
  // Removing only the inserted image lines yields the original draft byte-for-byte.
  const stripped = result.markdown
    .split("\n")
    .filter((line) => !/^!\[.*\]\(asset:\/\/[^)]+\)$/.test(line))
    .join("\n");
  assert.equal(stripped, DRAFT);
});

test("allowRepeat=false inserts a repeated asset once; unknown ids fail without mutation", () => {
  const deduped = applyIllustrations(
    DRAFT,
    [
      { sectionIndex: 0, assetId: COFFEE.id, alt: "咖啡" },
      { sectionIndex: 1, assetId: COFFEE.id, alt: "咖啡" },
    ],
    { allowRepeat: false },
  );
  assert.equal(deduped.inserted, 1);
  assert.equal(insertedImageLines(deduped.markdown).length, 1);

  const original = DRAFT;
  assert.throws(
    () =>
      applyIllustrations(DRAFT, [{ sectionIndex: 0, assetId: "missing", alt: "" }], {
        knownAssetIds: new Set([COFFEE.id]),
      }),
    (error: unknown) => error instanceof IllustrationError && error.code === "INVALID_ASSET",
  );
  assert.equal(DRAFT, original);
});

test("platform aspect fit changes ranking for WeChat body, XHS and the WeChat cover", () => {
  const wechat = suggestIllustrations({
    markdown: "# 标题\n正文",
    assets: [PORTRAIT, LANDSCAPE],
    target: "wechat-body",
  });
  assert.equal(wechat.suggestions[0]!.picks[0]!.assetId, LANDSCAPE.id);

  const xhs = suggestIllustrations({
    markdown: "# 标题\n正文",
    assets: [LANDSCAPE, PORTRAIT],
    target: "xhs",
  });
  assert.equal(xhs.suggestions[0]!.picks[0]!.assetId, PORTRAIT.id);

  const cover = suggestIllustrations({
    markdown: "# 标题\n正文",
    assets: [LANDSCAPE, BANNER],
    target: "wechat-cover",
  });
  assert.equal(cover.suggestions[0]!.picks[0]!.assetId, BANNER.id);
});

test("limit clamps to documented bounds and caps the suggestion count", () => {
  assert.equal(clampIllustrationLimit(undefined), 5);
  assert.equal(clampIllustrationLimit(0), 1);
  assert.equal(clampIllustrationLimit(-4), 1);
  assert.equal(clampIllustrationLimit(9999), 20);

  const low = suggestIllustrations({ markdown: DRAFT, assets: [COFFEE], target: "wechat-body", limit: 0 });
  assert.equal(low.limit, 1);
  assert.equal(low.suggestions.length, 1);

  const high = suggestIllustrations({ markdown: DRAFT, assets: [COFFEE], target: "wechat-body", limit: 9999 });
  assert.equal(high.limit, 20);
  assert.equal(high.suggestions.length, 2);

  assert.equal(isIllustrationTarget("xhs"), true);
  assert.equal(isIllustrationTarget("weibo"), false);
});

test("media:suggest-illustrations enriches picks with thumbnails and validates payloads", async (t) => {
  const rootDir = await fsp.mkdtemp(path.join(os.tmpdir(), "mediadesk-illustration-"));
  t.after(async () => {
    await fsp.rm(rootDir, { recursive: true, force: true });
  });
  const library = new MediaLibrary({
    storage: new MemoryStorageDriver(),
    rootDir,
    now: () => new Date(Date.UTC(2026, 0, 1, 0, 0, 0)),
  });
  const coffee = await library.importImage({
    bytes: pngBytes(16, 9),
    fileName: "coffee.png",
    alt: "咖啡",
    tags: ["咖啡"],
  });
  await library.importImage({ bytes: pngBytes(12, 16), fileName: "mountain.png", alt: "山水", tags: ["山水"] });

  const handlers = createMediaHandlers({ mediaLibrary: library });
  const response = await handlers["media:suggest-illustrations"]!({
    markdown: "# 咖啡豆的产地\n正文",
    target: "wechat-body",
  });
  assert.equal(response.ok, true);
  const data = (response as { data: { suggestions: Array<{ picks: Array<{ assetId: string; fileUrl: string; width: number }> }> } }).data;
  assert.equal(data.suggestions[0]!.picks[0]!.assetId, coffee.id);
  assert.match(data.suggestions[0]!.picks[0]!.fileUrl, /^file:\/\//);
  assert.equal(data.suggestions[0]!.picks[0]!.width, 16);

  const badTarget = await handlers["media:suggest-illustrations"]!({ markdown: "# x", target: "weibo" });
  assert.equal((badTarget as { error?: { code?: string } }).error?.code, "INVALID_PAYLOAD");
  const badLimit = await handlers["media:suggest-illustrations"]!({ markdown: "# x", target: "xhs", limit: "3" });
  assert.equal((badLimit as { error?: { code?: string } }).error?.code, "INVALID_PAYLOAD");
});
