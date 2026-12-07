import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import type { TestContext } from "node:test";
import {
  MediaLibrary,
  MediaLibraryError,
  createAssetResolvingUploader,
  escapeAltText,
  insertImageAt,
} from "../packages/core/src/media/index.ts";
import type { MediaAssetView } from "../packages/core/src/media/index.ts";
import { rewriteMarkdownMedia } from "../packages/core/src/studio/media-rewrite.ts";
import type { MediaUploader } from "../packages/core/src/studio/media-rewrite.ts";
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

function gifBytes(width: number, height: number): Uint8Array {
  const bytes = Buffer.alloc(10);
  bytes.write("GIF89a", 0, "ascii");
  bytes.writeUInt16LE(width, 6);
  bytes.writeUInt16LE(height, 8);
  return new Uint8Array(bytes);
}

function jpegBytes(width: number, height: number): Uint8Array {
  const bytes = Buffer.alloc(20);
  bytes[0] = 0xff;
  bytes[1] = 0xd8;
  bytes[2] = 0xff;
  bytes[3] = 0xc0;
  bytes.writeUInt16BE(17, 4);
  bytes[6] = 8;
  bytes.writeUInt16BE(height, 7);
  bytes.writeUInt16BE(width, 9);
  return new Uint8Array(bytes);
}

function webpBytes(width: number, height: number): Uint8Array {
  const bytes = Buffer.alloc(30);
  bytes.write("RIFF", 0, "ascii");
  bytes.write("WEBP", 8, "ascii");
  bytes.write("VP8X", 12, "ascii");
  const w = width - 1;
  const h = height - 1;
  bytes[24] = w & 0xff;
  bytes[25] = (w >> 8) & 0xff;
  bytes[26] = (w >> 16) & 0xff;
  bytes[27] = h & 0xff;
  bytes[28] = (h >> 8) & 0xff;
  bytes[29] = (h >> 16) & 0xff;
  return new Uint8Array(bytes);
}

async function makeLibrary(t: TestContext): Promise<{
  library: MediaLibrary;
  rootDir: string;
}> {
  const rootDir = await fsp.mkdtemp(path.join(os.tmpdir(), "mediadesk-media-"));
  t.after(async () => {
    await fsp.rm(rootDir, { recursive: true, force: true });
  });
  let tick = 0;
  const library = new MediaLibrary({
    storage: new MemoryStorageDriver(),
    rootDir,
    now: () => new Date(Date.UTC(2026, 0, 1, 0, 0, tick++)),
  });
  return { library, rootDir };
}

test("import is content-addressed, dedupes and records metadata for PNG/JPEG/GIF/WebP", async (t) => {
  const { library, rootDir } = await makeLibrary(t);
  const fixtures = [
    { bytes: pngBytes(3, 2), fileName: "pixel.png", mime: "image/png", ext: ".png", width: 3, height: 2 },
    { bytes: jpegBytes(6, 7), fileName: "photo.jpg", mime: "image/jpeg", ext: ".jpg", width: 6, height: 7 },
    { bytes: gifBytes(4, 5), fileName: "loop.gif", mime: "image/gif", ext: ".gif", width: 4, height: 5 },
    { bytes: webpBytes(10, 20), fileName: "hero.webp", mime: "image/webp", ext: ".webp", width: 10, height: 20 },
  ];
  for (const fixture of fixtures) {
    const asset = await library.importImage({
      bytes: fixture.bytes,
      fileName: fixture.fileName,
      folder: "封面",
      tags: ["封面", " 封面 ", "夏季"],
      alt: "配图",
    });
    const hash = crypto.createHash("sha256").update(fixture.bytes).digest("hex");
    assert.equal(asset.id, hash);
    assert.equal(asset.sha256, hash);
    assert.equal(asset.mime, fixture.mime);
    assert.equal(asset.ext, fixture.ext);
    assert.equal(asset.width, fixture.width);
    assert.equal(asset.height, fixture.height);
    assert.equal(asset.byteSize, fixture.bytes.length);
    assert.equal(asset.folder, "封面");
    assert.deepEqual(asset.tags, ["封面", "夏季"]);
    assert.equal(asset.ref, `asset://${hash}`);
    assert.match(asset.fileUrl, /^file:\/\//);
    assert.equal(fs.existsSync(path.join(rootDir, asset.storagePath)), true);
  }
  assert.equal((await library.listAssets()).length, 4);

  const original = (await library.listAssets()).find((item) => item.ext === ".png")!;
  const duplicate = await library.importImage({ bytes: pngBytes(3, 2), fileName: "copy.png" });
  assert.equal(duplicate.id, original.id);
  assert.equal(duplicate.fileName, "pixel.png");
  assert.equal((await library.listAssets()).length, 4);

  await assert.rejects(
    library.importImage({ bytes: new Uint8Array([1, 2, 3]), fileName: "x.bin" }),
    (error: unknown) => error instanceof MediaLibraryError && error.code === "INVALID_PAYLOAD",
  );
});

test("insertImageAt inserts escaped alt at a caret offset and rejects bad offsets", () => {
  assert.equal(escapeAltText("a[b]c\\d"), "a\\[b\\]c\\\\d");
  assert.equal(
    insertImageAt("hello world", { start: 5, end: 5 }, { id: "abc", alt: "a[b]" }),
    "hello![a\\[b\\]](asset://abc) world",
  );
  assert.equal(
    insertImageAt("hello world", { start: 0, end: 5 }, { id: "abc", alt: "" }),
    "![](asset://abc) world",
  );

  const original = "keep me";
  for (const selection of [
    { start: 1.5, end: 2 },
    { start: Number.NaN, end: 1 },
    { start: -1, end: 0 },
    { start: 2, end: 1 },
    { start: 0, end: original.length + 1 },
  ]) {
    assert.throws(
      () => insertImageAt(original, selection, { id: "abc", alt: "" }),
      (error: unknown) => error instanceof MediaLibraryError && error.code === "INVALID_PAYLOAD",
    );
  }
  assert.equal(original, "keep me");
});

test("searchAssets filters folder, tag and name substring in deterministic order", async (t) => {
  const { library, rootDir } = await makeLibrary(t);
  const sunset = await library.importImage({
    bytes: pngBytes(3, 2),
    fileName: "Sunset.PNG",
    folder: "旅行",
    tags: ["封面", "夏季"],
    alt: "海边日落",
  });
  const portrait = await library.importImage({
    bytes: jpegBytes(6, 7),
    fileName: "portrait.jpg",
    folder: "人物",
    tags: ["Cover"],
    alt: "人像",
  });
  const logo = await library.importImage({
    bytes: gifBytes(4, 5),
    fileName: "logo.gif",
    folder: "旅行",
    tags: ["品牌"],
    alt: "标识",
  });

  const travel = await library.searchAssets({ folder: "旅行" });
  assert.deepEqual(travel.map((item) => item.id), [logo.id, sunset.id]);
  assert.deepEqual(await library.searchAssets({ folder: "旅行" }), travel);

  assert.deepEqual(
    (await library.searchAssets({ tag: "cover" })).map((item) => item.id),
    [portrait.id],
  );
  assert.equal((await library.searchAssets({ tag: "COVER" })).length, 1);
  assert.deepEqual(
    (await library.searchAssets({ query: "sun" })).map((item) => item.id),
    [sunset.id],
  );
  assert.deepEqual(
    (await library.searchAssets({ query: "SUN", folder: "旅行" })).map((item) => item.id),
    [sunset.id],
  );
  assert.equal((await library.searchAssets({ query: "missing" })).length, 0);

  assert.equal(await library.deleteAsset(sunset.id), true);
  assert.equal((await library.listAssets()).some((item) => item.id === sunset.id), false);
  assert.equal(fs.existsSync(path.join(rootDir, sunset.storagePath)), false);

  const referenced = `前文\n\n![logo](asset://${logo.id})\n\n后文`;
  await assert.rejects(
    library.deleteAsset(logo.id, [referenced]),
    (error: unknown) => error instanceof MediaLibraryError && error.code === "ASSET_IN_USE",
  );
  assert.equal((await library.listAssets()).some((item) => item.id === logo.id), true);
  assert.equal(fs.existsSync(path.join(rootDir, logo.storagePath)), true);

  await assert.rejects(
    library.deleteAsset("0123456789abcdef"),
    (error: unknown) => error instanceof MediaLibraryError && error.code === "MEDIA_ASSET_MISSING",
  );
});

test("resolveAssetForUpload returns the local file and rewriteMarkdownMedia keeps missing assets intact", async (t) => {
  const { library, rootDir } = await makeLibrary(t);
  const asset = await library.importImage({ bytes: pngBytes(3, 2), fileName: "cover.png", alt: "封面" });

  const resolved = await library.resolveAssetForUpload(asset.id);
  assert.equal(resolved.path, path.join(rootDir, asset.storagePath));
  assert.equal(path.isAbsolute(resolved.path), true);
  assert.equal(resolved.mime, "image/png");
  assert.equal(resolved.fileName, "cover.png");
  assert.equal(resolved.byteSize, pngBytes(3, 2).length);

  const seen: Array<{ platform: string; src: string; alt: string }> = [];
  const uploader: MediaUploader = {
    async upload(input) {
      seen.push(input);
      return { url: "https://cdn.example.test/cover.png" };
    },
  };
  const resolving = createAssetResolvingUploader({
    resolve: (id) => library.resolveAssetForUpload(id),
    uploader,
  });

  const markdown = `# 标题\n\n![封面](asset://${asset.id})\n`;
  const ok = await rewriteMarkdownMedia({ markdown, platform: "wechat-mp", uploader: resolving });
  assert.equal(ok.rewritten, 1);
  assert.deepEqual(ok.warnings, []);
  assert.equal(seen.length, 1);
  assert.equal(seen[0]!.src, resolved.path);
  assert.equal(ok.markdown, "# 标题\n\n![封面](https://cdn.example.test/cover.png)\n");

  const unknownMarkdown = "![x](asset://0000000000000000)\n";
  const unknown = await rewriteMarkdownMedia({
    markdown: unknownMarkdown,
    platform: "wechat-mp",
    uploader: createAssetResolvingUploader({
      resolve: (id) => library.resolveAssetForUpload(id),
      uploader,
    }),
  });
  assert.equal(unknown.markdown, unknownMarkdown);
  assert.deepEqual(unknown.warnings.map((warning) => warning.code), ["MEDIA_ASSET_MISSING"]);
});

test("media IPC handlers validate payloads, map errors and refuse in-use deletes", async (t) => {
  const { library } = await makeLibrary(t);
  const drafts: Array<{ markdown?: string }> = [];
  const handlers = createMediaHandlers({
    mediaLibrary: library,
    runtime: { listDrafts: async () => drafts },
  });

  const badImport = await handlers["media:import"]!({ fileName: "x.png", base64: "not-base64!!" });
  assert.equal(badImport.ok, false);
  assert.equal((badImport as { error?: { code?: string } }).error?.code, "INVALID_PAYLOAD");

  const imported = await handlers["media:import"]!({
    fileName: "inline.png",
    base64: Buffer.from(pngBytes(2, 2)).toString("base64"),
    tags: ["封面", 42],
    alt: "内联",
  });
  assert.equal(imported.ok, false, "non-string tags must be rejected");

  const validImport = await handlers["media:import"]!({
    fileName: "inline.png",
    base64: Buffer.from(pngBytes(2, 2)).toString("base64"),
    tags: ["封面"],
    alt: "内联",
  });
  assert.equal(validImport.ok, true);
  const asset = (validImport as { data: { asset: MediaAssetView } }).data.asset;
  assert.equal(asset.width, 2);
  assert.equal(asset.height, 2);

  const listed = await handlers["media:list"]!(undefined);
  assert.equal(listed.ok, true);
  assert.equal((listed as { data: { assets: MediaAssetView[] } }).data.assets.length, 1);

  const badSearch = await handlers["media:search"]!({ tag: 7 });
  assert.equal((badSearch as { error?: { code?: string } }).error?.code, "INVALID_PAYLOAD");
  const search = await handlers["media:search"]!({ tag: "封面" });
  assert.equal((search as { data: { assets: MediaAssetView[] } }).data.assets.length, 1);

  const meta = await handlers["media:update-meta"]!({ id: asset.id, alt: "新图注", tags: ["夏季"] });
  assert.equal(meta.ok, true);
  const updated = (meta as { data: { asset: MediaAssetView } }).data.asset;
  assert.equal(updated.alt, "新图注");
  assert.deepEqual(updated.tags, ["夏季"]);

  drafts.push({ markdown: `![新图注](asset://${asset.id})` });
  const refused = await handlers["media:delete"]!({ id: asset.id });
  assert.equal((refused as { error?: { code?: string } }).error?.code, "ASSET_IN_USE");
  assert.equal((await library.listAssets()).length, 1);

  drafts.length = 0;
  const deleted = await handlers["media:delete"]!({ id: asset.id });
  assert.equal(deleted.ok, true);
  assert.equal((await library.listAssets()).length, 0);

  const missing = await handlers["media:delete"]!({ id: "ffffffffffffffff" });
  assert.equal((missing as { error?: { code?: string } }).error?.code, "MEDIA_ASSET_MISSING");
});
