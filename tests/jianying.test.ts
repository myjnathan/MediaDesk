import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {assertHandoffVideo, pickJianyingApp} from "../apps/desktop/src/main/jianying.ts";

function mp4Bytes(size = 2048): Buffer {
  const bytes = Buffer.alloc(size);
  bytes.writeUInt32BE(24, 0);
  bytes.write("ftyp", 4, "ascii");
  bytes.write("isom", 8, "ascii");
  return bytes;
}

async function tempDir(t: test.TestContext, prefix = "md-jianying-"): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), prefix));
  t.after(() => fs.rm(dir, {recursive: true, force: true}));
  return dir;
}

test("pickJianyingApp accepts the first valid /Applications app bundle", () => {
  const valid = "/Applications/VideoFusion-macOS.app";
  assert.equal(pickJianyingApp(valid), valid);
  assert.equal(
    pickJianyingApp([
      "/tmp/fake.app",
      "/Library/Other.app",
      valid,
      "/Applications/Second.app",
    ].join("\n")),
    valid,
  );
  assert.equal(pickJianyingApp(`\r\n  ${valid}  \r\n`), valid);
});

test("pickJianyingApp rejects traversal, relative, non-.app and out-of-root paths", () => {
  const rejected = [
    "",
    "\n\n",
    "/tmp/fake.app",
    "relative/VideoFusion.app",
    "/Applications/../evil.app",
    "/Applications/./evil.app",
    "/Applications/VideoFusion",
    "/Applications/VideoFusion.app/Contents",
    "/Applications/Sub/VideoFusion.app",
    "/Applications/.app",
    "/Applications/..\\evil.app",
    "/Library/VideoFusion.app",
  ];
  for (const stdout of rejected) {
    assert.equal(pickJianyingApp(stdout), null, `expected rejection for ${JSON.stringify(stdout)}`);
  }
});

test("assertHandoffVideo accepts a real non-empty handoff video", async (t) => {
  const dir = await tempDir(t);
  const movie = path.join(dir, "视频.mp4");
  await fs.writeFile(movie, mp4Bytes());
  assert.equal(await assertHandoffVideo(dir), movie);
});

test("assertHandoffVideo rejects a missing directory or missing video", async (t) => {
  const dir = await tempDir(t);
  await assert.rejects(assertHandoffVideo(path.join(dir, "missing")), /缺少交接目录/);
  await assert.rejects(assertHandoffVideo(dir), /缺少视频/);
});

test("assertHandoffVideo rejects empty, tiny, directory and corrupt videos", async (t) => {
  const emptyDir = await tempDir(t);
  await fs.writeFile(path.join(emptyDir, "视频.mp4"), Buffer.alloc(0));
  await assert.rejects(assertHandoffVideo(emptyDir), /视频文件为空或过小/);

  const tinyDir = await tempDir(t);
  await fs.writeFile(path.join(tinyDir, "视频.mp4"), mp4Bytes(1023));
  await assert.rejects(assertHandoffVideo(tinyDir), /视频文件为空或过小/);

  const directoryDir = await tempDir(t);
  await fs.mkdir(path.join(directoryDir, "视频.mp4"));
  await assert.rejects(assertHandoffVideo(directoryDir), /视频路径不是文件/);

  const corruptDir = await tempDir(t);
  await fs.writeFile(path.join(corruptDir, "视频.mp4"), Buffer.alloc(2048, 7));
  await assert.rejects(assertHandoffVideo(corruptDir), /视频文件损坏或格式无效/);

  const fileAsDir = await tempDir(t);
  const notADir = path.join(fileAsDir, "not-a-dir");
  await fs.writeFile(notADir, mp4Bytes());
  await assert.rejects(assertHandoffVideo(notADir), /交接目录不可用/);
});

test("assertHandoffVideo rejects a symlinked video file", async (t) => {
  const root = await tempDir(t);
  const outside = path.join(root, "outside.mp4");
  await fs.writeFile(outside, mp4Bytes());
  const dir = path.join(root, "handoff");
  await fs.mkdir(dir);
  await fs.symlink(outside, path.join(dir, "视频.mp4"), "file");
  await assert.rejects(assertHandoffVideo(dir), /视频文件不可为软链接/);
});

test("assertHandoffVideo rejects a symlinked handoff directory", async (t) => {
  const root = await tempDir(t);
  const real = path.join(root, "real");
  await fs.mkdir(real);
  await fs.writeFile(path.join(real, "视频.mp4"), mp4Bytes());
  const link = path.join(root, "link");
  await fs.symlink(real, link, "junction");
  await assert.rejects(assertHandoffVideo(link), /交接目录不可为软链接/);
});
