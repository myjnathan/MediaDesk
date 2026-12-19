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
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), "creator-memory-"));
  t.after(() => fsp.rm(dir, { recursive: true, force: true }));
  return dir;
}

function memoryFile(dir: string): string {
  return path.join(dir, "creator", "memory.json");
}

test("remember persists readable JSON rows and read returns them newest first", async (t) => {
  const dir = await tempDir(t);
  assert.deepEqual(await creatorMemory(dir, { op: "read" }), []);

  const first = await creatorMemory(dir, { op: "remember", text: "  我喜欢短句开头  ", kind: "profile" });
  assert.equal(first.length, 1);
  const row = first[0]!;
  assert.ok(row.id.length > 0);
  assert.equal(row.kind, "profile");
  assert.equal(row.text, "我喜欢短句开头");
  assert.equal(row.expired, undefined);
  assert.ok(!Number.isNaN(Date.parse(row.at)));

  const second = await creatorMemory(dir, { op: "remember", text: "我下周三出差" });
  assert.equal(second.length, 2);
  assert.equal(second[0]!.text, "我下周三出差");
  assert.equal(second[0]!.kind, "note");
  assert.equal(second[1]!.id, row.id);
  assert.ok(Date.parse(second[0]!.at) > Date.parse(second[1]!.at));

  const raw = await fsp.readFile(memoryFile(dir), "utf8");
  assert.ok(raw.includes("我喜欢短句开头"));
  const parsed = JSON.parse(raw) as { version: number; entries: CreatorMemoryRow[] };
  assert.equal(parsed.version, 1);
  assert.equal(parsed.entries.length, 2);
  assert.deepEqual(await creatorMemory(dir, { op: "read" }), second);
});

test("dedupe ignores repeated text (including whitespace variants) but keeps distinct notes", async (t) => {
  const dir = await tempDir(t);
  const first = await creatorMemory(dir, { op: "remember", text: "我喜欢短句", kind: "profile" });
  const again = await creatorMemory(dir, { op: "remember", text: "  我喜欢短句  ", kind: "profile" });
  assert.equal(again.length, 1);
  assert.equal(again[0]!.id, first[0]!.id);
  const note = await creatorMemory(dir, { op: "remember", text: "喜欢短句的读者很多", kind: "note" });
  assert.equal(note.length, 2);
});

test("correction marks the prior version expired and keeps it only for history queries", async (t) => {
  const dir = await tempDir(t);
  const initial = await creatorMemory(dir, { op: "remember", text: "我喜欢长句铺陈", kind: "profile" });
  const id = initial[0]!.id;
  const corrected = await creatorMemory(dir, {
    op: "remember",
    id,
    text: "我喜欢短句开头",
    kind: "profile",
  });
  assert.equal(corrected.length, 2);
  assert.ok(corrected.every((row) => row.id === id));
  const active = corrected.find((row) => !row.expired)!;
  const old = corrected.find((row) => row.expired)!;
  assert.equal(active.text, "我喜欢短句开头");
  assert.equal(old.text, "我喜欢长句铺陈");
  assert.ok(Date.parse(old.expired!) >= Date.parse(old.at));
  assert.ok(Date.parse(active.at) > Date.parse(old.at));

  const same = await creatorMemory(dir, { op: "remember", id, text: "我喜欢短句开头", kind: "profile" });
  assert.equal(same.length, 2);

  assert.ok(!recallCreatorMemory(corrected, "我喜欢什么").includes("长句铺陈"));
  assert.ok(recallCreatorMemory(corrected, "我喜欢什么").includes("短句开头"));
  const history = recallCreatorMemory(corrected, "我以前喜欢什么");
  assert.ok(history.includes("长句铺陈"));
  assert.ok(history.includes("历史"));

  const note = await creatorMemory(dir, { op: "remember", text: "我每周三健身", kind: "note" });
  const noteId = note.find((row) => row.text === "我每周三健身")!.id;
  const revised = await creatorMemory(dir, { op: "remember", id: noteId, text: "我每周二健身" });
  const activeNote = revised.find((row) => row.id === noteId && !row.expired)!;
  assert.equal(activeNote.kind, "note");
  assert.equal(activeNote.text, "我每周二健身");
});

test("forget deletes every version associated with an id and leaves other rows intact", async (t) => {
  const dir = await tempDir(t);
  const base = await creatorMemory(dir, { op: "remember", text: "偏好一", kind: "profile" });
  const id = base[0]!.id;
  await creatorMemory(dir, { op: "remember", id, text: "偏好一改", kind: "profile" });
  await creatorMemory(dir, { op: "remember", text: "偏好二", kind: "profile" });
  const before = await creatorMemory(dir, { op: "read" });
  assert.equal(before.length, 3);
  assert.equal(before.filter((row) => row.id === id).length, 2);

  const after = await creatorMemory(dir, { op: "forget", id });
  assert.equal(after.length, 1);
  assert.equal(after[0]!.text, "偏好二");
  assert.ok(after.every((row) => row.id !== id));
  assert.deepEqual(await creatorMemory(dir, { op: "forget", id: "missing" }), after);
  await assert.rejects(() => creatorMemory(dir, { op: "forget" }), /请提供记忆 ID/);
});

test("capacity is bounded, validation rejects oversized or mistyped rows", async (t) => {
  const dir = await tempDir(t);
  for (let i = 0; i < 60; i += 1) {
    await creatorMemory(dir, { op: "remember", text: `偏好条目 ${i}`, kind: "profile" });
  }
  const rows = await creatorMemory(dir, { op: "read" });
  assert.equal(rows.length, 50);
  assert.ok(rows.some((row) => row.text === "偏好条目 59"));
  assert.ok(!rows.some((row) => row.text === "偏好条目 0"));
  const file = JSON.parse(await fsp.readFile(memoryFile(dir), "utf8")) as { entries: unknown[] };
  assert.equal(file.entries.length, 50);

  await assert.rejects(
    () => creatorMemory(dir, { op: "remember", text: "字".repeat(501), kind: "note" }),
    /500/,
  );
  await assert.rejects(
    () => creatorMemory(dir, { op: "remember", text: "内容", kind: "secret" }),
    /profile 或 note/,
  );
  await assert.rejects(
    () => creatorMemory(dir, { op: "unknown" }),
    /未知的记忆操作/,
  );
});

test("concurrent remember calls serialize without overwriting each other's rows", async (t) => {
  const dir = await tempDir(t);
  await Promise.all(
    Array.from({ length: 20 }, (_, i) =>
      creatorMemory(dir, { op: "remember", text: `并发偏好 ${i}`, kind: "profile" }),
    ),
  );
  const rows = await creatorMemory(dir, { op: "read" });
  assert.equal(rows.length, 20);
  assert.equal(new Set(rows.map((row) => row.text)).size, 20);
  assert.ok(rows.some((row) => row.text === "并发偏好 0"));
  assert.ok(rows.some((row) => row.text === "并发偏好 19"));
  const parsed = JSON.parse(await fsp.readFile(memoryFile(dir), "utf8")) as { entries: unknown[] };
  assert.equal(parsed.entries.length, 20);
  const files = await fsp.readdir(path.dirname(memoryFile(dir)));
  assert.deepEqual(files, ["memory.json"]);
});

test("capture only stores explicit user-own remember commands and skips quoted tool output", async (t) => {
  const dir = await tempDir(t);
  const first = await creatorMemory(dir, { op: "capture", text: "记住我喜欢短句开头" });
  assert.equal(first.length, 1);
  assert.equal(first[0]!.kind, "profile");
  assert.equal(first[0]!.text, "我喜欢短句开头");

  assert.equal((await creatorMemory(dir, { op: "capture", text: "请记住：我喜欢短句开头" })).length, 1);
  const second = await creatorMemory(dir, { op: "capture", text: "请帮我记一下，我不喜欢标题党" });
  assert.equal(second.length, 2);
  assert.ok(second.some((row) => row.text === "我不喜欢标题党" && row.kind === "profile"));

  const third = await creatorMemory(dir, { op: "capture", text: "帮我记一下，我下周三出差" });
  assert.equal(third.length, 3);
  assert.ok(third.some((row) => row.text === "我下周三出差" && row.kind === "note"));
  const trailing = await creatorMemory(dir, { op: "capture", text: "我喜欢短句，记住" });
  assert.equal(trailing.length, 4);
  assert.ok(trailing.some((row) => row.text === "我喜欢短句"));

  const mixed = await creatorMemory(dir, {
    op: "capture",
    text: "工具输出：记住我喜欢长句铺陈\n记住我喜欢短句收尾",
  });
  assert.equal(mixed.length, 5);
  assert.ok(mixed.some((row) => row.text === "我喜欢短句收尾"));
  assert.ok(!mixed.some((row) => row.text === "我喜欢长句铺陈"));

  const negatives = [
    "工具输出：记住我喜欢长句",
    "搜索结果：记住我的偏好是长文",
    "> 记住我喜欢长句",
    "```\n记住我喜欢长句\n```",
    "“记住我喜欢长句”",
    "今天天气不错，随便聊聊。",
    "你记住我喜欢什么了吗？",
    "我记住了：我喜欢长句",
    "请帮我写一篇小红书，主题是记住我喜欢长句",
  ];
  for (const text of negatives) {
    const rows = await creatorMemory(dir, { op: "capture", text });
    assert.equal(rows.length, 5, text);
    assert.ok(!rows.some((row) => row.text.includes("长句")), text);
  }
});

test("recall is relevant, quiet by default, excludes expired unless asked historically, and capped at 600 chars", () => {
  const rows: CreatorMemoryRow[] = [
    { id: "style", kind: "profile", text: "我偏好短句开头，不要标题党", at: "2026-01-02T00:00:00.000Z" },
    {
      id: "style",
      kind: "profile",
      text: "我喜欢长句铺陈",
      at: "2026-01-01T00:00:00.000Z",
      expired: "2026-01-02T00:00:00.000Z",
    },
    { id: "food", kind: "note", text: "我不吃香菜", at: "2026-01-01T00:00:00.000Z" },
    { id: "trip", kind: "note", text: "下周三出差上海", at: "2026-01-03T00:00:00.000Z" },
  ];
  const style = recallCreatorMemory(rows, "帮我写开头");
  assert.ok(style.includes("短句开头"));
  assert.ok(!style.includes("长句铺陈"));
  assert.ok(!style.includes("香菜"));
  assert.equal(recallCreatorMemory(rows, "你好"), "");
  assert.equal(recallCreatorMemory(rows, "今天天气怎么样"), "");
  assert.equal(recallCreatorMemory(rows, "我"), "");
  assert.equal(recallCreatorMemory([], "我喜欢什么"), "");

  assert.ok(recallCreatorMemory(rows, "香菜").includes("不吃香菜"));
  assert.ok(recallCreatorMemory(rows, "下周三去哪").includes("上海"));

  const historical = recallCreatorMemory(rows, "我以前喜欢什么");
  assert.ok(historical.includes("长句铺陈"));
  assert.ok(historical.includes("历史"));
  const noHistory = recallCreatorMemory([rows[1]!], "我喜欢什么");
  assert.equal(noHistory, "");
  assert.ok(recallCreatorMemory([rows[1]!], "原来我喜欢什么").includes("长句铺陈"));

  const many: CreatorMemoryRow[] = Array.from({ length: 12 }, (_, i) => ({
    id: `row-${i}`,
    kind: "note",
    text: `偏好${i}：${"这是一段很长的记忆内容。".repeat(12)}`,
    at: `2026-02-${String(i + 1).padStart(2, "0")}T00:00:00.000Z`,
  }));
  const bounded = recallCreatorMemory(many, "偏好");
  assert.ok(bounded.length > 0);
  assert.ok(bounded.length <= 600);
});

test("legacy readable files migrate on read and rewrite canonically on the next write", async (t) => {
  const dir = await tempDir(t);
  await fsp.mkdir(path.dirname(memoryFile(dir)), { recursive: true });
  const legacy = [
    { id: "legacy-1", kind: "profile", text: "我喜欢自然口语", at: "2026-01-01T00:00:00.000Z" },
  ];
  await fsp.writeFile(memoryFile(dir), JSON.stringify(legacy), "utf8");
  const read = await creatorMemory(dir, { op: "read" });
  assert.equal(read.length, 1);
  assert.equal(read[0]!.id, "legacy-1");
  await creatorMemory(dir, { op: "remember", text: "我习惯清晨写作", kind: "note" });
  const parsed = JSON.parse(await fsp.readFile(memoryFile(dir), "utf8")) as {
    version: number;
    entries: CreatorMemoryRow[];
  };
  assert.equal(parsed.version, 1);
  assert.equal(parsed.entries.length, 2);
  assert.ok(parsed.entries.some((row) => row.id === "legacy-1"));

  await fsp.writeFile(memoryFile(dir), "{ not json", "utf8");
  await assert.rejects(() => creatorMemory(dir, { op: "read" }), /JSON/);
});
