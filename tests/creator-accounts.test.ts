import assert from "node:assert/strict";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  createCreatorAccount,
  currentCreatorAccountId,
  getCreatorAccountState,
  selectCreatorAccount,
} from "../apps/desktop/src/main/creator-account.ts";
import { creatorAccountHandlers } from "../apps/desktop/src/main/handlers-accounts.ts";
import { creatorHandlers, creatorTurn } from "../apps/desktop/src/main/creator-tools.ts";
import type { DesktopIpcDependencies } from "../apps/desktop/src/main/ipc-types.ts";
import type { CreatorAccountState } from "../apps/desktop/src/shared/creator-account.ts";
import type { CreatorState } from "../apps/desktop/src/shared/creator-tools.ts";

async function tempDir(t: { after(fn: () => void | Promise<void>): void }): Promise<string> {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), "md-creator-accounts-"));
  t.after(() => fsp.rm(dir, { recursive: true, force: true }));
  return dir;
}

function accountFile(dir: string): string {
  return path.join(dir, "creator", "accounts.json");
}

function memoryFile(dir: string, accountId: string): string {
  return path.join(dir, "creator", "accounts", accountId, "memory.json");
}

const DEFAULT_STATE: CreatorAccountState = {
  currentId: null,
  currentName: "默认账号",
  accounts: [{ id: null, name: "默认账号", builtin: true }],
};

test("A07 accounts start on the legacy default namespace and persist create/select", async (t) => {
  const dir = await tempDir(t);
  assert.deepEqual(await getCreatorAccountState(dir), DEFAULT_STATE);
  assert.equal(await currentCreatorAccountId(dir), null);

  const photo = await createCreatorAccount(dir, "  摄影号  ");
  assert.equal(photo.currentName, "摄影号");
  assert.ok(photo.currentId);
  assert.match(photo.currentId, /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/);
  assert.deepEqual(photo.accounts.map((row) => [row.id, row.name, row.builtin]), [
    [null, "默认账号", true],
    [photo.currentId, "摄影号", false],
  ]);
  assert.equal(await currentCreatorAccountId(dir), photo.currentId);
  if (process.platform !== "win32") {
    assert.equal((await fsp.stat(accountFile(dir))).mode & 0o777, 0o600);
  }
  const stored = JSON.parse(await fsp.readFile(accountFile(dir), "utf8")) as {
    version: number;
    currentId: string | null;
    accounts: Array<{ id: string; name: string }>;
  };
  assert.equal(stored.version, 1);
  assert.equal(stored.currentId, photo.currentId);
  assert.deepEqual(stored.accounts.map((row) => row.name), ["摄影号"]);
  assert.equal("createdAt" in stored.accounts[0]!, true);

  const knowledge = await createCreatorAccount(dir, "知识号");
  assert.equal(knowledge.currentName, "知识号");
  assert.notEqual(knowledge.currentId, photo.currentId);
  assert.equal((await getCreatorAccountState(dir)).currentId, knowledge.currentId);

  const switched = await selectCreatorAccount(dir, photo.currentId);
  assert.equal(switched.currentId, photo.currentId);
  assert.equal(switched.currentName, "摄影号");
  assert.equal((await getCreatorAccountState(dir)).currentId, photo.currentId);
  assert.equal(await currentCreatorAccountId(dir), photo.currentId);

  const back = await selectCreatorAccount(dir, null);
  assert.deepEqual(back, {
    currentId: null,
    currentName: "默认账号",
    accounts: [
      { id: null, name: "默认账号", builtin: true },
      { id: photo.currentId, name: "摄影号", builtin: false },
      { id: knowledge.currentId, name: "知识号", builtin: false },
    ],
  });
  assert.equal(await currentCreatorAccountId(dir), null);
});

test("A07 accounts reject invalid, duplicate and excess names or unknown ids", async (t) => {
  const dir = await tempDir(t);
  for (const name of ["", "   ", "a\nb", "名".repeat(25), 123 as unknown as string]) {
    await assert.rejects(() => createCreatorAccount(dir, name), /账号名称/);
  }
  await createCreatorAccount(dir, "摄影号");
  for (const name of ["摄影号", " 摄影号 ", "默认账号"]) {
    await assert.rejects(() => createCreatorAccount(dir, name), /同名账号/);
  }
  await assert.rejects(() => selectCreatorAccount(dir, "missing"), /账号不存在/);
  await assert.rejects(() => selectCreatorAccount(dir, "../photo"), /账号标识格式无效/);
  for (let i = 0; i < 19; i += 1) await createCreatorAccount(dir, "账号" + i);
  await assert.rejects(() => createCreatorAccount(dir, "第21个"), /最多/);
});

test("A07-04 corrupt or symlinked account registry fails closed without writing outside", async (t) => {
  const dir = await tempDir(t);
  await fsp.mkdir(path.join(dir, "creator"), { recursive: true });
  await fsp.writeFile(accountFile(dir), "{ not json", "utf8");
  await assert.rejects(() => getCreatorAccountState(dir), /账号配置/);
  await assert.rejects(() => currentCreatorAccountId(dir), /账号配置/);
  await assert.rejects(() => selectCreatorAccount(dir, null), /账号配置/);
  await assert.rejects(() => createCreatorAccount(dir, "摄影号"), /账号配置/);

  await fsp.writeFile(
    accountFile(dir),
    JSON.stringify({ version: 1, currentId: "ghost", accounts: [] }),
    "utf8",
  );
  await assert.rejects(() => getCreatorAccountState(dir), /账号配置/);

  const outside = await tempDir(t);
  const outsideCreator = path.join(outside, "creator");
  await fsp.mkdir(outsideCreator, { recursive: true });
  const linked = await tempDir(t);
  await fsp.symlink(outsideCreator, path.join(linked, "creator"), "dir");
  await assert.rejects(() => getCreatorAccountState(linked), /软链接/);
  await assert.rejects(() => createCreatorAccount(linked, "摄影号"), /软链接/);
  await assert.rejects(() => selectCreatorAccount(linked, null), /软链接/);
  assert.deepEqual(await fsp.readdir(outsideCreator), []);
});

test("A07-01..04 creator:accounts IPC validates payloads and reports scoped state", async (t) => {
  const dir = await tempDir(t);
  const handler = creatorAccountHandlers({ dataDir: dir } as unknown as DesktopIpcDependencies)["creator:accounts"]!;
  assert.equal((await handler(undefined)).ok, false);
  const invalid = await handler({ op: "create", name: 42 });
  assert.equal(invalid.ok, false);
  assert.equal(invalid.error.code, "INVALID_PAYLOAD");

  const initial = await handler({ op: "state" });
  assert.ok(initial.ok);
  assert.deepEqual(initial.data, DEFAULT_STATE);

  const created = await handler({ op: "create", name: "摄影号" });
  assert.ok(created.ok, created.ok ? "" : created.error.message);
  const createdState = created.data as CreatorAccountState;
  assert.equal(createdState.currentName, "摄影号");

  const duplicate = await handler({ op: "create", name: "摄影号" });
  assert.equal(duplicate.ok, false);
  assert.equal(duplicate.error.code, "INVALID_PAYLOAD");
  assert.match(duplicate.error.message, /同名账号/);

  const selected = await handler({ op: "select", id: null });
  assert.ok(selected.ok);
  assert.equal((selected.data as CreatorAccountState).currentId, null);

  const unknown = await handler({ op: "select", id: "missing" });
  assert.equal(unknown.ok, false);
  assert.equal(unknown.error.code, "INVALID_PAYLOAD");
  assert.match(unknown.error.message, /账号不存在/);

  const wrongType = await handler({ op: "select", id: 7 });
  assert.equal(wrongType.ok, false);
  assert.equal(wrongType.error.code, "INVALID_PAYLOAD");
});

function creatorHarness(dataDir: string) {
  let config: unknown = null;
  const secrets = new Map<string, string>();
  const deps = {
    dataDir,
    storage: {
      readJson: async () => config,
      writeJson: async (_key: string, value: unknown) => {
        config = structuredClone(value);
      },
    },
    vault: {
      getSecret: (key: string) => secrets.get(key) ?? null,
      setSecret: (key: string, value: string) => {
        secrets.set(key, value);
      },
      flush: async () => undefined,
    },
  } as unknown as DesktopIpcDependencies;
  const call = creatorHandlers(deps)["creator:tools"]!;
  const accounts = creatorAccountHandlers(deps)["creator:accounts"]!;
  const expectOk = (result: Awaited<ReturnType<typeof call>>): CreatorState => {
    assert.ok(result.ok, result.ok ? "" : result.error.message);
    return (result as { ok: true; data: CreatorState }).data;
  };
  const setMemoryConfig = (enabled: boolean) => {
    config = {
      disabled: [],
      custom: [],
      memoryEnabled: enabled,
      searchMode: "off",
      searchProvider: "wiki",
    };
  };
  return { deps, call, accounts, expectOk, setMemoryConfig };
}

test("A07-01..03 photo and knowledge memories stay isolated across switch, correction, forget and restart", async (t) => {
  const dir = await tempDir(t);
  const first = creatorHarness(dir);

  assert.equal(first.expectOk(await first.call({ op: "read" })).memories.length, 0);
  first.expectOk(await first.call({ op: "remember", text: "默认偏好保留", kind: "profile" }));
  assert.ok((await fsp.readFile(path.join(dir, "creator", "memory.json"), "utf8")).includes("默认偏好保留"));

  const photo = await createCreatorAccount(dir, "摄影号");
  const photoId = photo.currentId!;
  first.expectOk(await first.call({ op: "remember", text: "我喜欢短句开头，不要标题党", kind: "profile" }));
  first.expectOk(await first.call({ op: "remember", text: "我每周三更新摄影号", kind: "note" }));
  const spoofed = first.expectOk(await first.call({
    op: "remember",
    text: "仅写入当前账号",
    kind: "note",
    accountId: "knowledge",
  }));
  assert.ok(spoofed.memories.some((row) => row.text === "仅写入当前账号"));

  const knowledge = await createCreatorAccount(dir, "知识号");
  const knowledgeId = knowledge.currentId!;
  first.expectOk(await first.call({ op: "remember", text: "我喜欢长句铺陈和完整论证", kind: "profile" }));
  first.expectOk(await first.call({ op: "remember", text: "我每周五更新知识号", kind: "note" }));

  const readSpoof = first.expectOk(await first.call({ op: "read", accountId: photoId }));
  assert.equal(readSpoof.memories.length, 2);
  assert.ok(readSpoof.memories.some((row) => row.text === "我喜欢长句铺陈和完整论证"));
  assert.ok(readSpoof.memories.every((row) => !row.text.includes("短句开头")));
  const photoRaw = await fsp.readFile(memoryFile(dir, photoId), "utf8");
  const knowledgeRaw = await fsp.readFile(memoryFile(dir, knowledgeId), "utf8");
  assert.ok(photoRaw.includes("短句开头") && !photoRaw.includes("长句铺陈"));
  assert.ok(photoRaw.includes("仅写入当前账号"));
  assert.ok(knowledgeRaw.includes("长句铺陈") && !knowledgeRaw.includes("短句开头"));
  assert.ok(!knowledgeRaw.includes("仅写入当前账号"));

  await selectCreatorAccount(dir, photoId);
  const photoRows = first.expectOk(await first.call({ op: "read" })).memories;
  assert.equal(photoRows.length, 3);
  const active = photoRows.find((row) => row.text === "我喜欢短句开头，不要标题党" && !row.expired)!;
  const corrected = first.expectOk(await first.call({
    op: "remember",
    id: active.id,
    text: "我喜欢短句开头和真实细节",
    kind: "profile",
  }));
  const versions = corrected.memories.filter((row) => row.id === active.id);
  assert.equal(versions.length, 2);
  assert.ok(versions.some((row) => !row.expired && row.text === "我喜欢短句开头和真实细节"));
  assert.ok(versions.some((row) => row.expired && row.text === "我喜欢短句开头，不要标题党"));
  assert.ok(corrected.memories.every((row) => !row.text.includes("长句铺陈")));

  await selectCreatorAccount(dir, knowledgeId);
  const knowledgeRows = first.expectOk(await first.call({ op: "read" })).memories;
  assert.equal(knowledgeRows.length, 2);
  const note = knowledgeRows.find((row) => row.text === "我每周五更新知识号")!;
  const forgotten = first.expectOk(await first.call({ op: "forget", id: note.id }));
  assert.equal(forgotten.memories.length, 1);
  assert.ok(forgotten.memories.every((row) => row.id !== note.id));

  await selectCreatorAccount(dir, photoId);
  const photoAfter = first.expectOk(await first.call({ op: "read" })).memories;
  assert.equal(photoAfter.length, 4);
  assert.ok(photoAfter.some((row) => !row.expired && row.text === "我喜欢短句开头和真实细节"));

  const restarted = creatorHarness(dir);
  const state = await restarted.accounts({ op: "state" });
  assert.ok(state.ok);
  assert.equal((state.data as CreatorAccountState).currentId, photoId);
  const reopened = restarted.expectOk(await restarted.call({ op: "read" })).memories;
  assert.equal(reopened.length, 4);
  assert.ok(reopened.some((row) => row.text === "我喜欢短句开头和真实细节"));
  assert.ok(reopened.every((row) => !row.text.includes("长句铺陈")));
});

test("A07-01..03 creatorTurn loads only the current account's memories for creation", async (t) => {
  const dir = await tempDir(t);
  const { deps, setMemoryConfig } = creatorHarness(dir);
  setMemoryConfig(true);
  const photo = await createCreatorAccount(dir, "摄影号");
  await creatorHandlers(deps)["creator:tools"]!({
    op: "remember",
    text: "我喜欢短句开头，不要标题党",
    kind: "profile",
  });
  const knowledge = await createCreatorAccount(dir, "知识号");
  await creatorHandlers(deps)["creator:tools"]!({
    op: "remember",
    text: "我喜欢长句铺陈和完整论证",
    kind: "profile",
  });

  await selectCreatorAccount(dir, photo.currentId);
  const photoTurn = await creatorTurn(deps, "我喜欢什么开头", "xiaohongshu", undefined, true, false);
  assert.ok(photoTurn.context.includes("短句开头"), photoTurn.context);
  assert.ok(!photoTurn.context.includes("长句铺陈"));
  assert.equal(photoTurn.query, null);

  await selectCreatorAccount(dir, knowledge.currentId);
  const knowledgeTurn = await creatorTurn(deps, "我喜欢什么开头", "xiaohongshu", undefined, true, false);
  assert.ok(knowledgeTurn.context.includes("长句铺陈"), knowledgeTurn.context);
  assert.ok(!knowledgeTurn.context.includes("短句开头"));
  assert.ok(!knowledgeTurn.context.includes("标题党"));

  await fsp.writeFile(accountFile(dir), "{ broken", "utf8");
  await assert.rejects(
    () => creatorTurn(deps, "我喜欢什么开头", "xiaohongshu", undefined, true, false),
    /账号配置/,
  );
});

test("successful account creation or selection invalidates host authority; reads and rejected selection do not", async (t) => {
  const dir = await tempDir(t);
  const { deps } = creatorHarness(dir);
  let revocations = 0;
  const accounts = creatorAccountHandlers(deps, () => { revocations += 1; })["creator:accounts"]!;

  assert.equal((await accounts({ op: "state" })).ok, true);
  assert.equal(revocations, 0);
  const created = await accounts({ op: "create", name: "隔离授权测试账号" });
  assert.equal(created.ok, true);
  assert.equal(revocations, 1);
  assert.equal((await accounts({ op: "select", id: "missing-account" })).ok, false);
  assert.equal(revocations, 1);
  assert.equal((await accounts({ op: "select", id: null })).ok, true);
  assert.equal(revocations, 2);
});
