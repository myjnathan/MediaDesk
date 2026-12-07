import assert from "node:assert/strict";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import type { IpcResult } from "../apps/desktop/src/shared/ipc-contract.ts";
import type {
  StudioBulkExportResponse,
  StudioBulkPreviewResponse,
} from "../apps/desktop/src/shared/ipc-contract.ts";
import { makeStudioHarness, PNG_DATA_URL } from "./helpers/ipc-studio-harness.ts";

const CSV = [
  "标题,正文,署名",
  "榜单第一名,第一款好物,阿甲",
  "榜单第二名,第二款好物,阿乙",
  "榜单第三名,第三款好物,阿丙",
].join("\n");

const REQUEST = {
  csv: CSV,
  map: { title: "标题", body: "正文", byline: "署名" },
  ratio: "3:4" as const,
  theme: "apple" as const,
};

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

async function makeDir(): Promise<string> {
  return fsp.mkdtemp(path.join(os.tmpdir(), "creatorhub-bulk-"));
}

test("studio:bulk-preview maps 3 rows to exact-size cards without any push", async () => {
  const pages: { width: number; height: number }[] = [];
  const harness = await makeStudioHarness({
    captureCardHtml: async (_html, page) => {
      pages.push({ width: page.width, height: page.height });
      return PNG_DATA_URL;
    },
  });
  const result = (await harness.handlers["studio:bulk-preview"]!(
    REQUEST,
  )) as IpcResult<StudioBulkPreviewResponse>;
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.deepEqual(result.data.headers, ["标题", "正文", "署名"]);
  assert.equal(result.data.cards.length, 3);
  assert.deepEqual(
    result.data.cards.map((card) => card.title),
    ["榜单第一名", "榜单第二名", "榜单第三名"],
  );
  assert.deepEqual(pages, [
    { width: 1080, height: 1440 },
    { width: 1080, height: 1440 },
    { width: 1080, height: 1440 },
  ]);
  assert.ok(result.data.cards.every((card) => card.pngDataUrl === PNG_DATA_URL));
  assert.equal(harness.pushes.length, 0);
});

test("studio:bulk-export writes a deterministic ZIP with 3 PNGs plus manifest.json", async () => {
  const targets: string[] = [];
  const harness = await makeStudioHarness({
    captureCardHtml: async () => PNG_DATA_URL,
    chooseDirectory: async () => {
      const dir = await makeDir();
      targets.push(dir);
      return dir;
    },
  });
  const first = (await harness.handlers["studio:bulk-export"]!(
    { ...REQUEST, target: "zip" },
  )) as IpcResult<StudioBulkExportResponse>;
  assert.equal(first.ok, true);
  if (!first.ok || first.data.cancelled !== false || first.data.target !== "zip") return;
  assert.equal(first.data.rowCount, 3);
  assert.equal(first.data.fileCount, 4);
  const firstBytes = await fsp.readFile(first.data.zipPath);
  assert.deepEqual(zipEntryNames(firstBytes), [
    "榜单第一名.png",
    "榜单第二名.png",
    "榜单第三名.png",
    "manifest.json",
  ]);

  const second = (await harness.handlers["studio:bulk-export"]!(
    { ...REQUEST, target: "zip" },
  )) as IpcResult<StudioBulkExportResponse>;
  assert.equal(second.ok, true);
  if (!second.ok || second.data.cancelled !== false || second.data.target !== "zip") return;
  const secondBytes = await fsp.readFile(second.data.zipPath);
  assert.deepEqual(firstBytes, secondBytes);
  assert.notEqual(second.data.zipPath, first.data.zipPath);
  assert.equal(harness.pushes.length, 0);
});

test("studio:bulk-export can save the PNGs into the local media library", async () => {
  const harness = await makeStudioHarness({
    captureCardHtml: async () => PNG_DATA_URL,
    withMediaLibrary: true,
  });
  const result = (await harness.handlers["studio:bulk-export"]!({
    ...REQUEST,
    target: "library",
  })) as IpcResult<StudioBulkExportResponse>;
  assert.equal(result.ok, true);
  if (!result.ok || result.data.cancelled !== false || result.data.target !== "library") return;
  assert.equal(result.data.assets.length, 3);
  assert.equal(result.data.assets[0]!.folder, "批量卡片");
  const assets = await harness.mediaLibrary.listAssets();
  assert.equal(assets.length, 1, "identical fixture bytes dedupe to one content-addressed asset");
  assert.equal(harness.pushes.length, 0);
});

test("studio:bulk-* rejects invalid CSV, missing columns and empty tables", async () => {
  const harness = await makeStudioHarness({ captureCardHtml: async () => PNG_DATA_URL });
  const invalidCsv = (await harness.handlers["studio:bulk-preview"]!({
    ...REQUEST,
    csv: '标题,正文\n"未闭合,正文',
  })) as IpcResult<unknown>;
  assert.equal(invalidCsv.ok, false);
  if (!invalidCsv.ok) assert.equal(invalidCsv.error.code, "INVALID_CSV");

  const missing = (await harness.handlers["studio:bulk-preview"]!({
    ...REQUEST,
    map: { title: "标题", body: "不存在" },
  })) as IpcResult<unknown>;
  assert.equal(missing.ok, false);
  if (!missing.ok) assert.equal(missing.error.code, "BULK_MISSING_COLUMN");

  const empty = (await harness.handlers["studio:bulk-preview"]!({
    ...REQUEST,
    csv: "标题,正文\n, \n",
    map: { title: "标题", body: "正文" },
  })) as IpcResult<unknown>;
  assert.equal(empty.ok, false);
  if (!empty.ok) assert.equal(empty.error.code, "BULK_ROW_LIMIT");

  const badTarget = (await harness.handlers["studio:bulk-export"]!({
    ...REQUEST,
    target: "publish",
  })) as IpcResult<unknown>;
  assert.equal(badTarget.ok, false);
  if (!badTarget.ok) assert.equal(badTarget.error.code, "INVALID_PAYLOAD");
  assert.equal(harness.pushes.length, 0);
});
