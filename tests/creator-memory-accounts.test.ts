import assert from "node:assert/strict";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  creatorMemory,
  recallCreatorMemory,
  type CreatorMemoryRow,
} from "../apps/desktop/src/main/creator-memory.ts";

async function tempDir(t: { after(fn: () => void | Promise<void>): void }): Promise<string> {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), "creator-memory-accounts-"));
  t.after(() => fsp.rm(dir, { recursive: true, force: true }));
  return dir;
}

function memoryFile(dir: string, accountId?: string): string {
  return accountId === undefined
    ? path.join(dir, "creator", "memory.json")
    : path.join(dir, "creator", "accounts", accountId, "memory.json");
}

test("A07-01: photo and knowledge store opposite preferences independently and persist", async (t) => {
  const dir = await tempDir(t);
  assert.deepEqual(await creatorMemory(dir, { op: "read", accountId: "photo" }), []);

  await creatorMemory(dir, {
    op: "remember",
    accountId: "photo",
    text: "我喜欢短句开头，不要标题党",
    kind: "profile",
  });
  await creatorMemory(dir, {
    op: "remember",
    accountId: "photo",
    text: "我每周三更新摄影号",
    kind: "note",
  });
  await creatorMemory(dir, {
    op: "remember",
    accountId: "knowledge",
    text: "我喜欢长句铺陈和完整论证",
    kind: "profile",
  });
  await creatorMemory(dir, {
    op: "remember",
    accountId: "knowledge",
    text: "我每周五更新知识号",
    kind: "note",
  });

  const photo = await creatorMemory(dir, { op: "read", accountId: "photo" });
  const knowledge = await creatorMemory(dir, { op: "read", accountId: "knowledge" });
  assert.equal(photo.length, 2);
  assert.equal(knowledge.length, 2);
  assert.ok(photo.some((row) => row.text === "我喜欢短句开头，不要标题党" && row.kind === "profile"));
  assert.ok(photo.some((row) => row.text === "我每周三更新摄影号" && row.kind === "note"));
  assert.ok(knowledge.some((row) => row.text === "我喜欢长句铺陈和完整论证" && row.kind === "profile"));
  assert.ok(knowledge.some((row) => row.text === "我每周五更新知识号" && row.kind === "note"));

  const photoRaw = await fsp.readFile(memoryFile(dir, "photo"), "utf8");
  const knowledgeRaw = await fsp.readFile(memoryFile(dir, "knowledge"), "utf8");
  assert.ok(photoRaw.includes("短句开头"));
  assert.ok(!photoRaw.includes("长句铺陈"));
  assert.ok(knowledgeRaw.includes("长句铺陈"));
  assert.ok(!knowledgeRaw.includes("短句开头"));
  const parsed = JSON.parse(photoRaw) as { version: number; entries: CreatorMemoryRow[] };
  assert.equal(parsed.version, 1);
  assert.equal(parsed.entries.length, 2);
  if (process.platform !== "win32") {
    assert.equal((await fsp.stat(memoryFile(dir, "photo"))).mode & 0o777, 0o600);
    assert.equal((await fsp.stat(memoryFile(dir, "knowledge"))).mode & 0o777, 0o600);
  }

  const created = await fsp.readdir(path.join(dir, "creator"));
  assert.deepEqual(created, ["accounts"]);
});

test("A07-02: recalling one account never returns the other account's preferences", async (t) => {
  const dir = await tempDir(t);
  await creatorMemory(dir, {
    op: "remember",
    accountId: "photo",
    text: "我喜欢短句开头，不要标题党",
    kind: "profile",
  });
  await creatorMemory(dir, {
    op: "remember",
    accountId: "knowledge",
    text: "我喜欢长句铺陈和完整论证",
    kind: "profile",
  });

  const photoRows = await creatorMemory(dir, { op: "read", accountId: "photo" });
  const knowledgeRows = await creatorMemory(dir, { op: "read", accountId: "knowledge" });
  const photoRecall = recallCreatorMemory(photoRows, "我喜欢什么");
  const knowledgeRecall = recallCreatorMemory(knowledgeRows, "我喜欢什么");
  assert.ok(photoRecall.includes("短句开头"));
  assert.ok(!photoRecall.includes("长句铺陈"));
  assert.ok(knowledgeRecall.includes("长句铺陈"));
  assert.ok(!knowledgeRecall.includes("短句开头"));

  const freshKnowledge = await creatorMemory(dir, { op: "read", accountId: "knowledge" });
  const freshRecall = recallCreatorMemory(freshKnowledge, "我喜欢什么");
  assert.ok(freshRecall.includes("长句铺陈"));
  assert.ok(!freshRecall.includes("标题党"));
});

test("A07-03: forgetting on photo removes only photo's entry and leaves knowledge intact", async (t) => {
  const dir = await tempDir(t);
  const photoBase = await creatorMemory(dir, {
    op: "remember",
    accountId: "photo",
    text: "我喜欢短句开头",
    kind: "profile",
  });
  const photoId = photoBase[0]!.id;
  await creatorMemory(dir, {
    op: "remember",
    accountId: "photo",
    text: "我喜欢冷色调封面",
    kind: "profile",
  });
  const knowledgeBefore = await creatorMemory(dir, {
    op: "remember",
    accountId: "knowledge",
    text: "我喜欢长句铺陈",
    kind: "profile",
  });

  const photoAfter = await creatorMemory(dir, { op: "forget", accountId: "photo", id: photoId });
  assert.equal(photoAfter.length, 1);
  assert.equal(photoAfter[0]!.text, "我喜欢冷色调封面");
  assert.ok(photoAfter.every((row) => row.id !== photoId));

  const knowledgeAfter = await creatorMemory(dir, { op: "read", accountId: "knowledge" });
  assert.deepEqual(knowledgeAfter, knowledgeBefore);
  assert.equal(knowledgeAfter.length, 1);
  assert.equal(knowledgeAfter[0]!.text, "我喜欢长句铺陈");

  const crossForget = await creatorMemory(dir, { op: "forget", accountId: "knowledge", id: photoId });
  assert.deepEqual(crossForget, knowledgeBefore);
  assert.deepEqual(await creatorMemory(dir, { op: "read", accountId: "photo" }), photoAfter);
});

test("A07-04: invalid accountId values are rejected without creating files", async (t) => {
  const dir = await tempDir(t);
  const invalid: unknown[] = [
    "",
    ".",
    "..",
    "../evil",
    "a/b",
    "a b",
    "a".repeat(65),
    "a\0b",
    " photo",
    123,
    null,
  ];
  for (const accountId of invalid) {
    await assert.rejects(
      () => creatorMemory(dir, { op: "read", accountId }),
      /账号标识格式无效/,
      String(accountId),
    );
    await assert.rejects(
      () => creatorMemory(dir, { op: "remember", accountId, text: "偏好", kind: "profile" }),
      /账号标识格式无效/,
      String(accountId),
    );
    await assert.rejects(
      () => creatorMemory(dir, { op: "forget", accountId, id: "mem_x" }),
      /账号标识格式无效/,
      String(accountId),
    );
    await assert.rejects(
      () => creatorMemory(dir, { op: "capture", accountId, text: "记住我喜欢短句" }),
      /账号标识格式无效/,
      String(accountId),
    );
  }
  assert.deepEqual(await fsp.readdir(dir), []);

  const longest = "a".repeat(64);
  const stored = await creatorMemory(dir, { op: "remember", accountId: longest, text: "边界偏好" });
  assert.equal(stored.length, 1);
  assert.equal((await fsp.readFile(memoryFile(dir, longest), "utf8")).includes("边界偏好"), true);
});

test("A07-04: symlinked creator, accounts, account dir or memory file is rejected untouched", async (t) => {
  const dir = await tempDir(t);
  const outside = await tempDir(t);
  const secret = JSON.stringify([
    { id: "secret-1", kind: "profile", text: "外部秘密偏好", at: "2026-01-01T00:00:00.000Z" },
  ]);

  // Symlinked creator directory (legacy and account paths both cross it).
  const outsideCreator = path.join(outside, "creator");
  await fsp.mkdir(outsideCreator, { recursive: true });
  await fsp.writeFile(path.join(outsideCreator, "memory.json"), secret, "utf8");
  await fsp.symlink(outsideCreator, path.join(dir, "creator"), "dir");

  await assert.rejects(() => creatorMemory(dir, { op: "read" }), /软链接/);
  await assert.rejects(
    () => creatorMemory(dir, { op: "remember", text: "越界写入", kind: "profile" }),
    /软链接/,
  );
  await assert.rejects(
    () => creatorMemory(dir, { op: "remember", accountId: "photo", text: "越界写入" }),
    /软链接/,
  );
  await assert.rejects(() => creatorMemory(dir, { op: "read", accountId: "photo" }), /软链接/);
  assert.equal(await fsp.readFile(path.join(outsideCreator, "memory.json"), "utf8"), secret);
  await assert.rejects(() => fsp.readdir(path.join(outsideCreator, "accounts")));

  // Symlinked accounts directory under a real creator directory.
  await fsp.rm(path.join(dir, "creator"));
  await fsp.mkdir(path.join(dir, "creator"), { recursive: true });
  const outsideAccounts = path.join(outside, "accounts");
  await fsp.mkdir(path.join(outsideAccounts, "photo"), { recursive: true });
  await fsp.writeFile(path.join(outsideAccounts, "photo", "memory.json"), secret, "utf8");
  await fsp.symlink(outsideAccounts, path.join(dir, "creator", "accounts"), "dir");

  await assert.rejects(() => creatorMemory(dir, { op: "read", accountId: "photo" }), /软链接/);
  await assert.rejects(
    () => creatorMemory(dir, { op: "remember", accountId: "photo", text: "越界写入" }),
    /软链接/,
  );
  assert.equal(
    await fsp.readFile(path.join(outsideAccounts, "photo", "memory.json"), "utf8"),
    secret,
  );

  // Symlinked account directory under a real accounts directory.
  await fsp.rm(path.join(dir, "creator", "accounts"));
  await fsp.mkdir(path.join(dir, "creator", "accounts"), { recursive: true });
  const outsidePhoto = path.join(outside, "photo-target");
  await fsp.mkdir(outsidePhoto, { recursive: true });
  await fsp.writeFile(path.join(outsidePhoto, "memory.json"), secret, "utf8");
  await fsp.symlink(
    outsidePhoto,
    path.join(dir, "creator", "accounts", "photo"),
    "dir",
  );

  await assert.rejects(() => creatorMemory(dir, { op: "read", accountId: "photo" }), /软链接/);
  await assert.rejects(
    () => creatorMemory(dir, { op: "forget", accountId: "photo", id: "secret-1" }),
    /软链接/,
  );
  assert.equal(await fsp.readFile(path.join(outsidePhoto, "memory.json"), "utf8"), secret);

  // Symlinked memory.json for an account.
  const realPhoto = path.join(dir, "creator", "accounts", "other");
  await fsp.mkdir(realPhoto, { recursive: true });
  const outsideFile = path.join(outside, "memory-target.json");
  await fsp.writeFile(outsideFile, secret, "utf8");
  await fsp.symlink(outsideFile, path.join(realPhoto, "memory.json"), "file");

  await assert.rejects(() => creatorMemory(dir, { op: "read", accountId: "other" }), /软链接/);
  await assert.rejects(
    () => creatorMemory(dir, { op: "remember", accountId: "other", text: "覆盖尝试" }),
    /软链接/,
  );
  await assert.rejects(
    () => creatorMemory(dir, { op: "capture", accountId: "other", text: "记住覆盖尝试" }),
    /软链接/,
  );
  assert.equal(await fsp.readFile(outsideFile, "utf8"), secret);

  // Symlinked memory.json for the legacy path.
  await fsp.rm(path.join(dir, "creator", "memory.json"), { force: true });
  await fsp.symlink(outsideFile, path.join(dir, "creator", "memory.json"), "file");
  await assert.rejects(() => creatorMemory(dir, { op: "read" }), /软链接/);
  await assert.rejects(
    () => creatorMemory(dir, { op: "remember", text: "覆盖尝试" }),
    /软链接/,
  );
  assert.equal(await fsp.readFile(outsideFile, "utf8"), secret);
});

test("legacy accountId undefined keeps the creator/memory.json path and namespace", async (t) => {
  const dir = await tempDir(t);
  const legacy = await creatorMemory(dir, { op: "remember", text: "默认偏好", kind: "profile" });
  assert.equal(legacy.length, 1);
  assert.equal(legacy[0]!.text, "默认偏好");
  await creatorMemory(dir, { op: "remember", accountId: "photo", text: "摄影偏好", kind: "profile" });

  const legacyRows = await creatorMemory(dir, { op: "read" });
  assert.deepEqual(legacyRows, legacy);
  const legacyRaw = await fsp.readFile(memoryFile(dir), "utf8");
  assert.ok(legacyRaw.includes("默认偏好"));
  assert.ok(!legacyRaw.includes("摄影偏好"));
  const photoRows = await creatorMemory(dir, { op: "read", accountId: "photo" });
  assert.equal(photoRows.length, 1);
  assert.equal(photoRows[0]!.text, "摄影偏好");
  assert.deepEqual(await fsp.readdir(path.join(dir, "creator")), ["accounts", "memory.json"]);
});
