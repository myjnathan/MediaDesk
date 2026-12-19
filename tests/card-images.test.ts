import assert from "node:assert/strict";
import crypto from "node:crypto";
import test from "node:test";
import { CardImageError, resolveCardImages } from "../apps/desktop/src/main/card-images.ts";

type CardImageContext = Parameters<typeof resolveCardImages>[0];
type ReadResult = { bytes: Uint8Array; fileName: string; contentType: string } | null;

const PNG_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
const PNG_BYTES = new Uint8Array(Buffer.from(PNG_BASE64, "base64"));
const PNG_SHA256 = crypto.createHash("sha256").update(PNG_BYTES).digest("hex");
const PNG_DATA_URL = `data:image/png;base64,${PNG_BASE64}`;
const SECRET_DIR = "/Users/private/vault";
const ASSET = {
  id: PNG_SHA256, sha256: PNG_SHA256, fileName: "pixel.png", mime: "image/png", ext: ".png",
  width: 1, height: 1, byteSize: PNG_BYTES.byteLength, folder: "default", tags: [] as string[],
  alt: "pixel", storagePath: `${SECRET_DIR}/${PNG_SHA256}.png`,
  createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z",
  fileUrl: `file://${SECRET_DIR}/${PNG_SHA256}.png`, ref: `asset://${PNG_SHA256}`,
};

function createContext(
  reader: (src: string) => Promise<ReadResult> = async () => ({
    bytes: PNG_BYTES, fileName: ASSET.fileName, contentType: ASSET.mime,
  }),
) {
  let listCalls = 0;
  const readCalls: string[] = [];
  const context = {
    mediaLibrary: {
      listAssets: async () => { listCalls += 1; return [ASSET]; },
    },
    readMediaAsset: async (src: string) => { readCalls.push(src); return reader(src); },
  } as unknown as CardImageContext;
  return { context, getListCalls: () => listCalls, readCalls };
}

test("skips reads when markdown has no images or only fenced code blocks", async () => {
  const { context, getListCalls, readCalls } = createContext();
  const markdown = "Plain text\n```md\n![a](/etc/passwd)\n```\n~~~\n![b](https://evil.example/x.png)\n~~~";
  const resolved = await resolveCardImages(context, markdown);
  assert.equal(resolved.size, 0);
  assert.equal(getListCalls(), 0);
  assert.deepEqual(readCalls, []);
});

test("matches ref/fileUrl, handles escaped alt, and reads reused image once", async () => {
  const first = createContext();
  const md = `![cover \\[1\\] \\\\ hero](${ASSET.ref})\n\n![reuse](${ASSET.ref})`;
  const byRef = await resolveCardImages(first.context, md);
  assert.equal(byRef.size, 1);
  assert.equal(byRef.get(ASSET.ref), PNG_DATA_URL);
  assert.deepEqual(first.readCalls, [ASSET.fileUrl]);

  const second = createContext();
  const byUrl = await resolveCardImages(second.context, `![url](${ASSET.fileUrl})`);
  assert.equal(byUrl.get(ASSET.fileUrl), PNG_DATA_URL);
  assert.deepEqual(second.readCalls, [ASSET.fileUrl]);
});

test("rejects unapproved local paths and external URLs without reading", async () => {
  for (const src of ["/etc/passwd", "file:///Users/private/other.png", "https://evil.example/x.png"]) {
    const { context, readCalls } = createContext();
    await assert.rejects(
      () => resolveCardImages(context, `![blocked](${src})`),
      (err: unknown) =>
        err instanceof CardImageError &&
        !/\/etc\/passwd|\/Users\/private|other\.png|evil\.example/i.test(err.message),
    );
    assert.deepEqual(readCalls, []);
  }
});

test("reports index 2 without leaking path when second image is missing", async () => {
  const missing = "/Users/private/secret/second.png";
  const { context, readCalls } = createContext();
  await assert.rejects(
    () => resolveCardImages(context, `![one](${ASSET.ref})\n\n![two](${missing})`),
    (err: unknown) =>
      err instanceof CardImageError &&
      err.message.includes("2") &&
      !/\/Users\/private|secret|second\.png/i.test(err.message),
  );
  assert.ok(!readCalls.includes(missing));
});

test("does not leak paths or internal errors when asset read fails", async () => {
  const readers: Array<() => Promise<ReadResult>> = [
    async () => null,
    async () => { throw new Error(`ENOENT: ${SECRET_DIR}/disk-secret.png`); },
  ];
  for (const reader of readers) {
    const { context } = createContext(reader);
    await assert.rejects(
      () => resolveCardImages(context, `![broken](${ASSET.ref})`),
      (err: unknown) =>
        err instanceof CardImageError &&
        !/\/Users\/private|disk-secret|ENOENT|file:\/\//i.test(err.message),
    );
  }
});
