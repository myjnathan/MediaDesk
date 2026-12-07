import assert from "node:assert/strict";
import test from "node:test";
import {
  BULK_MANIFEST_NAME,
  buildBulkCards,
  buildBulkZip,
  fitBodyFontSize,
  parseBulkCsv,
  renderBulkCardHtml,
  type BulkCardSpec,
  type BulkRenderedCard,
} from "../packages/core/src/studio/bulk-create.ts";

const TOKENS = {
  "--studio-bg": "bg-token",
  "--studio-fg": "fg-token",
  "--studio-muted": "muted-token",
  "--studio-accent": "accent-token",
  "--studio-rule": "rule-token",
  "--studio-quote-bg": "quote-token",
  "--studio-code-bg": "code-token",
  "--studio-title": "title-token",
};

function pngBytes(seed: string): Uint8Array {
  return new TextEncoder().encode(`PNG:${seed}`);
}

function zipEntryNames(bytes: Uint8Array): string[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let eocd = -1;
  for (let i = bytes.length - 22; i >= 0; i -= 1) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  assert.ok(eocd >= 0, "zip end-of-central-directory record is missing");
  const count = view.getUint16(eocd + 10, true);
  const offset = view.getUint32(eocd + 16, true);
  const decoder = new TextDecoder();
  const names: string[] = [];
  let pointer = offset;
  for (let i = 0; i < count; i += 1) {
    assert.equal(view.getUint32(pointer, true), 0x02014b50);
    const nameLength = view.getUint16(pointer + 28, true);
    const extraLength = view.getUint16(pointer + 30, true);
    const commentLength = view.getUint16(pointer + 32, true);
    names.push(decoder.decode(bytes.subarray(pointer + 46, pointer + 46 + nameLength)));
    pointer += 46 + nameLength + extraLength + commentLength;
  }
  return names;
}

const THREE_ROWS = [
  "标题,正文,署名",
  "榜单第一名,第一款好物,阿甲",
  "榜单第二名,第二款好物,阿乙",
  "榜单第三名,第三款好物,阿丙",
].join("\n");

test("parseBulkCsv handles BOM, CRLF, quoted commas, newlines and escaped quotes", () => {
  const csv =
    "﻿标题,正文,署名\r\n" +
    '"榜单, 第一名","第一行\n第二行","作者 ""甲"""\r\n' +
    "第二名,正文,乙\r\n";
  const parsed = parseBulkCsv(csv);
  assert.equal(parsed.ok, true);
  if (!parsed.ok) return;
  assert.deepEqual(parsed.headers, ["标题", "正文", "署名"]);
  assert.equal(parsed.rows.length, 2);
  assert.deepEqual(parsed.rows[0], ["榜单, 第一名", "第一行\n第二行", '作者 "甲"']);
  assert.deepEqual(parsed.rows[1], ["第二名", "正文", "乙"]);
});

test("parseBulkCsv returns a structured INVALID_CSV error without throwing", () => {
  for (const csv of ['标题,正文\n"未闭合,正文', "标题,正文\n\"a\"b,正文", "", "   "]) {
    const parsed = parseBulkCsv(csv);
    assert.equal(parsed.ok, false);
    if (parsed.ok) continue;
    assert.equal(parsed.code, "INVALID_CSV");
    assert.equal(typeof parsed.message, "string");
  }
});

test("buildBulkCards maps columns to deterministic specs at the ratio's pixel size", () => {
  const result = buildBulkCards({
    csv: THREE_ROWS,
    map: { title: "标题", body: "正文", byline: "署名" },
    ratio: "3:4",
  });
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.cards.length, 3);
  assert.deepEqual(
    result.cards.map((card) => [card.width, card.height]),
    [
      [1080, 1440],
      [1080, 1440],
      [1080, 1440],
    ],
  );
  assert.deepEqual(
    result.cards.map((card) => card.fileName),
    ["榜单第一名.png", "榜单第二名.png", "榜单第三名.png"],
  );
  assert.deepEqual(
    result.cards.map((card) => card.byline),
    ["阿甲", "阿乙", "阿丙"],
  );
  assert.equal(result.manifest.count, 3);
  assert.deepEqual(
    result.manifest.rows.map((row) => row.file),
    ["榜单第一名.png", "榜单第二名.png", "榜单第三名.png"],
  );
  assert.equal(result.manifest.ratio, "3:4");
});

test("buildBulkCards de-duplicates colliding slugged filenames with a -2 suffix", () => {
  const result = buildBulkCards({
    csv: "标题,正文\n同名,一\n同名,二\n同名,三",
    map: { title: "标题", body: "正文" },
    ratio: "1:1",
  });
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.deepEqual(
    result.cards.map((card) => card.fileName),
    ["同名.png", "同名-2.png", "同名-3.png"],
  );
  assert.deepEqual(result.cards.map((card) => [card.width, card.height]), [
    [1080, 1080],
    [1080, 1080],
    [1080, 1080],
  ]);
});

test("buildBulkCards reports BULK_MISSING_COLUMN and BULK_ROW_LIMIT", () => {
  const missing = buildBulkCards({
    csv: THREE_ROWS,
    map: { title: "标题", body: "不存在的正文" },
    ratio: "3:4",
  });
  assert.equal(missing.ok, false);
  if (!missing.ok) assert.equal(missing.code, "BULK_MISSING_COLUMN");

  const bylineMissing = buildBulkCards({
    csv: "标题,正文\n甲,乙",
    map: { title: "标题", body: "正文", byline: "署名" },
    ratio: "3:4",
  });
  assert.equal(bylineMissing.ok, false);
  if (!bylineMissing.ok) assert.equal(bylineMissing.code, "BULK_MISSING_COLUMN");

  const empty = buildBulkCards({
    csv: "标题,正文\n, \n",
    map: { title: "标题", body: "正文" },
    ratio: "3:4",
  });
  assert.equal(empty.ok, false);
  if (!empty.ok) assert.equal(empty.code, "BULK_ROW_LIMIT");

  const overLimit = buildBulkCards({
    csv: THREE_ROWS,
    map: { title: "标题", body: "正文" },
    ratio: "3:4",
    maxRows: 2,
  });
  assert.equal(overLimit.ok, false);
  if (!overLimit.ok) assert.equal(overLimit.code, "BULK_ROW_LIMIT");
});

test("the same input renders a byte-identical ZIP with N PNGs plus manifest.json", () => {
  const built = buildBulkCards({
    csv: THREE_ROWS,
    map: { title: "标题", body: "正文", byline: "署名" },
    ratio: "3:4",
  });
  assert.equal(built.ok, true);
  if (!built.ok) return;
  const render = (): BulkRenderedCard[] =>
    built.cards.map((spec) => ({ spec, png: pngBytes(spec.fileName) }));
  const first = buildBulkZip(render(), built.manifest);
  const second = buildBulkZip(render(), built.manifest);
  assert.deepEqual(first, second);

  const names = zipEntryNames(first);
  assert.deepEqual(names, [
    "榜单第一名.png",
    "榜单第二名.png",
    "榜单第三名.png",
    BULK_MANIFEST_NAME,
  ]);
  const manifestText = new TextDecoder().decode(
    createManifestBytesFromZip(first),
  );
  assert.match(manifestText, /"count": 3/);
  assert.match(manifestText, /榜单第三名/);
});

function createManifestBytesFromZip(bytes: Uint8Array): Uint8Array {
  const marker = new TextEncoder().encode(BULK_MANIFEST_NAME);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let i = 0; i < bytes.length - 4; i += 1) {
    if (view.getUint32(i, true) !== 0x04034b50) continue;
    const nameLength = view.getUint16(i + 26, true);
    const nameStart = i + 30;
    if (nameLength !== marker.length) continue;
    const name = bytes.subarray(nameStart, nameStart + nameLength);
    if (marker.every((byte, index) => byte === name[index])) {
      const compressed = view.getUint32(i + 18, true);
      return bytes.subarray(nameStart + nameLength, nameStart + nameLength + compressed);
    }
  }
  throw new Error("manifest.json entry not found");
}

test("renderBulkCardHtml is token-only and carries exact dimensions and escaped text", () => {
  const spec: BulkCardSpec = {
    index: 0,
    row: 1,
    title: "第一名 <精选>",
    body: "第一款好物\n\n**值得买**",
    byline: "阿甲",
    width: 1080,
    height: 1440,
    fileName: "第一名.png",
  };
  const html = renderBulkCardHtml(spec, { theme: "apple", tokens: TOKENS });
  assert.match(html, /data-width="1080"/);
  assert.match(html, /data-height="1440"/);
  assert.match(html, /data-file="第一名\.png"/);
  assert.match(html, /第一名 &lt;精选&gt;|第一名 &lt;精选&gt;/);
  assert.match(html, /值得买/);
  assert.match(html, /— 阿甲/);
  assert.match(html, /var\(--studio-bg\)/);
  assert.doesNotMatch(html, /#[0-9a-f]{3,8}\b/i);
});

test("fitBodyFontSize shrinks with more characters and stays within bounds", () => {
  const short = fitBodyFontSize(20, 904, 1000);
  const long = fitBodyFontSize(2000, 904, 1000);
  assert.ok(short >= long);
  assert.ok(long >= 22);
  assert.ok(short <= 40);
});
