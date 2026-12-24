import assert from "node:assert/strict";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { readChatArtifact, saveChatArtifact } from "../apps/desktop/src/main/chat-artifacts.ts";

test("chat illustrations persist only validated host PNGs and project bounded image attachments", async (t) => {
  const dataDir = await mkdtemp(path.join(os.tmpdir(), "md-chat-artifacts-"));
  t.after(() => rm(dataDir, { recursive: true, force: true }));
  const png = Buffer.alloc(48, 7);
  png.writeUInt32BE(0x89504e47, 0);
  const id = saveChatArtifact(dataDir, { title: "机械臂进化60年 · 封面", width: 1080, height: 1440, png });
  assert.match(id, /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/);
  const artifact = readChatArtifact(dataDir, id);
  assert.ok(artifact);
  assert.equal(artifact.kind, "image");
  assert.equal(artifact.title, "机械臂进化60年 · 封面");
  assert.equal(artifact.width, 1080);
  assert.equal(artifact.height, 1440);
  assert.equal(artifact.mimeType, "image/png");
  assert.equal(artifact.dataUrl, `data:image/png;base64,${png.toString("base64")}`);
  assert.deepEqual((await readdir(path.join(dataDir, "chat-artifacts"))).sort(), [`${id}.json`, `${id}.png`]);
  assert.equal(readChatArtifact(dataDir, "../../vault-passphrase.enc"), null);
  assert.equal(readChatArtifact(dataDir, "00000000-0000-4000-8000-000000000000"), null);
  assert.throws(() => saveChatArtifact(dataDir, { title: "too-small", width: 128, height: 128, png: png.subarray(0, 8) }), /size/);
  assert.throws(() => saveChatArtifact(dataDir, { title: "too-large", width: 128, height: 128, png: Buffer.alloc(6 * 1024 * 1024 + 1) }), /size/);
});
