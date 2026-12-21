import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { deflateSync } from "node:zlib";
import type { DesktopIpcDependencies } from "../apps/desktop/src/main/ipc-types.ts";
import type { IpcResult } from "../apps/desktop/src/shared/ipc-contract.ts";
import { workHandlers } from "../apps/desktop/src/main/works.ts";
import { StoryCheckpointStore } from "../apps/desktop/src/main/story-checkpoint.ts";
import { SqliteStorageDriver } from "../packages/core/src/storage/sqlite-storage-driver.ts";
import { parseBilingualEdition } from "../apps/desktop/src/main/story-bilingual.ts";
import { createCreatorAccount, selectCreatorAccount } from "../apps/desktop/src/main/creator-account.ts";
import {
  approveEdition, createBilingualDocument, editBilingualEdition, reorderEditionCard, restoreEdition, setEditionCardLock,
} from "../apps/desktop/src/main/bilingual-editions.ts";
import {
  handoffExpectation, previewTarget, runHandoff, simulateReadback, verifyHandoffReadback,
} from "../apps/desktop/src/main/bilingual-handoff.ts";
import { emptyHandoffJournal } from "../apps/desktop/src/main/bilingual-delivery.ts";
import { renderBilingualVideo } from "../apps/desktop/src/main/bilingual-video.ts";
import { decodeFirstFrame, inspectVideo, videoAvailable } from "../apps/desktop/src/main/video-encoder.ts";
import {
  bilingualDocDir, loadBilingualDocument, saveBilingualDocument,
} from "../apps/desktop/src/main/bilingual-store.ts";
import type {
  BilingualDocument, HandoffJournal, HandoffResult, HandoffTarget,
} from "../apps/desktop/src/shared/bilingual.ts";
import { wantsBilingualEdition, xPreviewMode } from "../apps/desktop/src/shared/bilingual.ts";
import {
  SAFE_ZONE, clampScrub, initialPreviewState, toggleMask, toggleMute, videoFreshness,
} from "../apps/desktop/src/renderer-react/story/video-stage-model.ts";

const scenes = await readFile(new URL("./fixtures/factory/holdout/response.txt", import.meta.url), "utf8");
const fixturePages = JSON.parse(scenes) as Array<Record<string, unknown>>;
const X_TEXT = "Three framing habits for rain photos: find side light, lower the camera, and wipe the lens before you shoot.";

function generatedEdition() {
  return parseBilingualEdition(JSON.stringify({
    xhs: {
      title: "雨天手机摄影避坑",
      body: "雨停后先找侧光，让人物与背景分开。手机放低一点，保持地平线水平。最后擦干镜头再按快门。",
      tags: ["摄影", "手机摄影", "雨天"],
      pages: fixturePages,
    },
    x: { text: X_TEXT, posts: [X_TEXT] },
  }));
}

const closeHooks = new WeakMap<TestContext, Array<() => void>>();
async function tempDir(t: TestContext, prefix: string) {
  const dir = await mkdtemp(join(tmpdir(), prefix));
  const closers = closeHooks.get(t) ?? [];
  closeHooks.set(t, closers);
  t.after(async () => {
    for (const close of closers.splice(0)) close();
    await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  });
  return dir;
}

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (const byte of buf) {
    c ^= byte;
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4), crc = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}

function pngPage(seed: number): Buffer {
  const width = 1080, height = 1440, stride = width * 3 + 1;
  const row = Buffer.alloc(stride);
  for (let x = 0; x < width; x++) {
    row[1 + x * 3] = 40 + seed * 30;
    row[2 + x * 3] = 90 + seed * 20;
    row[3 + x * 3] = 120 + seed * 15;
  }
  const raw = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) row.copy(raw, y * stride);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

test("bilingual copy detection separates English X threads from Chinese XHS decks", () => {
  assert.equal(wantsBilingualEdition("用这份提纲做小红书中文四页和英文 X 纯文字版本"), true);
  assert.equal(wantsBilingualEdition("把这篇图文精简一下"), false);
  assert.equal(xPreviewMode({ text: X_TEXT, posts: [X_TEXT] }), "single");
  assert.equal(xPreviewMode({ text: X_TEXT, posts: [X_TEXT, "Second post in English."] }), "thread");
  const doc = createBilingualDocument(generatedEdition(), { goal: "一次生成两版" }, new Date("2026-12-22T01:00:00.000Z"));
  assert.equal(doc.xhs.cards.length, 4);
  assert.equal(doc.x.includeCards, false);
  assert.deepEqual(doc.x.cards, []);
  assert.equal(doc.xhs.revision, 1);
  assert.equal(doc.x.revision, 1);
});

test("localized edits, locks and reorder keep Chinese XHS and English X independent", () => {
  const doc = createBilingualDocument(generatedEdition(), { goal: "做一套雨天摄影小红书和英文 X" }, new Date("2026-12-22T01:01:00.000Z"));
  const cardId = doc.xhs.cards[1]!.id;
  const xhsEdited = editBilingualEdition(doc, "xhs", {
    source: "manual", cardId, title: "新的中文标题", caption: "新的中文配文长度需要足够八个字。",
  }, new Date("2026-12-22T01:02:00.000Z"));
  assert.equal(xhsEdited.xhs.cards[1]!.title, "新的中文标题");
  assert.equal(xhsEdited.xhs.cards[0]!.title, doc.xhs.cards[0]!.title);
  assert.equal(xhsEdited.xhs.revision, 2);
  assert.equal(xhsEdited.xhs.approval, "unapproved");
  assert.deepEqual(xhsEdited.x, doc.x);
  const xText = "Updated English post: three framing habits for rainy days.";
  const xEdited = editBilingualEdition(xhsEdited, "x", {
    source: "manual", text: xText, posts: [xText],
  }, new Date("2026-12-22T01:03:00.000Z"));
  assert.equal(xEdited.x.revision, 2);
  assert.equal(xEdited.x.posts[0], xText);
  assert.deepEqual(xEdited.xhs, xhsEdited.xhs);
  const withCards = editBilingualEdition(xEdited, "x", { source: "manual", includeCards: true });
  assert.equal(withCards.x.includeCards, true);
  assert.equal(withCards.x.cards.length, 4);
  assert.equal(withCards.x.revision, 3);
  assert.deepEqual(withCards.xhs, xEdited.xhs);
  const copyEdited = editBilingualEdition(xEdited, "xhs", {
    source: "manual", deckTitle: "新标题", body: "新的正文内容保持简洁", tags: ["#摄影", "雨天"],
  }, new Date("2026-12-22T01:04:00.000Z"));
  assert.equal(copyEdited.xhs.title, "新标题");
  assert.deepEqual(copyEdited.xhs.tags, ["摄影", "雨天"]);
  assert.deepEqual(copyEdited.x, xEdited.x);
  const locked = setEditionCardLock(copyEdited, "xhs", cardId, true);
  assert.equal(locked.xhs.revision, copyEdited.xhs.revision);
  assert.equal(locked.xhs.cards[1]!.locked, true);
  assert.throws(() => editBilingualEdition(locked, "xhs", { source: "chat", cardId, title: "对话新标题" }), /锁定/);
  const manual = editBilingualEdition(locked, "xhs", { source: "manual", cardId, title: "手动新标题" });
  assert.equal(manual.xhs.cards[1]!.title, "手动新标题");
  assert.equal(manual.xhs.cards[1]!.locked, true);
  const reordered = reorderEditionCard(manual, "xhs", cardId, 1);
  assert.equal(reordered.xhs.cards[2]!.id, cardId);
  assert.equal(reordered.xhs.cards[2]!.locked, true);
  assert.equal(reordered.xhs.revision, manual.xhs.revision + 1);
  assert.deepEqual(reordered.x, manual.x);
  assert.throws(() => editBilingualEdition(reordered, "xhs", {
    source: "manual", cardId, title: "这是一个超过十一个字长度的中文标题啊",
  }), /未通过检查/);
});

test("restore creates a new snapshot and invalidates only the restored edition approval", () => {
  const doc = createBilingualDocument(generatedEdition(), { goal: "双语版本恢复" }, new Date("2026-12-22T02:00:00.000Z"));
  const approved = approveEdition(approveEdition(doc, "xhs", 1), "x", 1);
  assert.equal(approved.xhs.approval, "approved");
  assert.equal(approved.x.approval, "approved");
  const cardId = approved.xhs.cards[0]!.id;
  const edited = editBilingualEdition(approved, "xhs", { source: "manual", cardId, title: "修改后的中文标题" });
  assert.equal(edited.xhs.revision, 2);
  assert.equal(edited.xhs.approval, "unapproved");
  assert.equal(edited.x.approval, "approved");
  const xSnapshot = structuredClone(edited.x);
  const reapproved = approveEdition(edited, "xhs", 2);
  const restored = restoreEdition(reapproved, "xhs", 1);
  assert.equal(restored.xhs.revision, 3);
  assert.equal(restored.xhs.approval, "unapproved");
  assert.equal(restored.xhs.cards[0]!.title, approved.xhs.cards[0]!.title);
  assert.deepEqual(restored.x, xSnapshot);
  assert.equal(restored.x.approval, "approved");
  assert.equal(restored.x.revision, 1);
  assert.ok(restored.xhs.history.some(entry => entry.revision === 1));
  assert.ok(restored.xhs.history.some(entry => entry.revision === 2));
  assert.throws(() => approveEdition(restored, "xhs", 2), /版本/);
  const xEdited = editBilingualEdition(restored, "x", {
    source: "manual", posts: ["First thread post in English.", "Second thread post in English."],
  });
  assert.equal(xEdited.x.revision, 2);
  assert.equal(xEdited.xhs.revision, 3);
  const xRestored = restoreEdition(xEdited, "x", 1);
  assert.equal(xRestored.x.revision, 3);
  assert.equal(xRestored.x.posts.length, 1);
  assert.deepEqual(xRestored.xhs, xEdited.xhs);
});

async function decoded<T>(result: IpcResult<unknown>): Promise<T> {
  assert.equal(result.ok, true, JSON.stringify(result));
  if (!result.ok) throw Error("unexpected failure");
  return result.data as T;
}

test("works handler saves, reopens, restores, isolates accounts and persists simulated handoff", async t => {
  const dataDir = await tempDir(t, "bilingual-store-");
  const storage = new SqliteStorageDriver({ rootDir: dataDir });
  closeHooks.get(t)?.push(() => storage.close());
  const checkpoints = new StoryCheckpointStore(Date.now, storage);
  const deps = { dataDir, storage, checkpoints } as unknown as DesktopIpcDependencies;
  const handler = workHandlers(deps)["studio:works"]!;
  const saved = await decoded<BilingualDocument>(await handler({
    op: "bilingual-save", goal: "保存并重开双语作品", edition: generatedEdition(),
    notice: "来源示例", sources: [{ title: "来源", snippet: "摘要", url: "https://example.org/source", date: "2026-12-20" }],
  }));
  assert.equal(saved.xhs.cards.length, 4);
  const edited = await decoded<BilingualDocument>(await handler({
    op: "bilingual-edit", id: saved.id, edition: "xhs",
    edit: { source: "manual", cardId: saved.xhs.cards[0]!.id, title: "重新打开的中文标题" },
  }));
  assert.equal(edited.xhs.revision, 2);
  const locked = await decoded<BilingualDocument>(await handler({
    op: "bilingual-lock", id: saved.id, edition: "xhs", cardId: edited.xhs.cards[0]!.id, locked: true,
  }));
  assert.equal(locked.xhs.cards[0]!.locked, true);
  const blocked = await handler({
    op: "bilingual-edit", id: saved.id, edition: "xhs",
    edit: { source: "chat", cardId: edited.xhs.cards[0]!.id, title: "对话改写" },
  });
  assert.equal(blocked.ok, false);
  const reordered = await decoded<BilingualDocument>(await handler({
    op: "bilingual-reorder", id: saved.id, edition: "xhs", cardId: edited.xhs.cards[0]!.id, delta: 1,
  }));
  assert.equal(reordered.xhs.cards[1]!.id, edited.xhs.cards[0]!.id);
  const approvedXhs = await decoded<BilingualDocument>(await handler({
    op: "bilingual-approve", id: saved.id, edition: "xhs", revision: reordered.xhs.revision,
  }));
  const approvedBoth = await decoded<BilingualDocument>(await handler({
    op: "bilingual-approve", id: saved.id, edition: "x", revision: approvedXhs.x.revision,
  }));
  assert.equal(approvedBoth.xhs.approval, "approved");
  assert.equal(approvedBoth.x.approval, "approved");
  const preview = await decoded<{ mode: string; platform: string }>(await handler({
    op: "bilingual-deliver", id: saved.id, action: "preview", target: "x-en",
  }));
  assert.equal(preview.mode, "local-preview");
  assert.equal(preview.platform, "x");
  const handoff = await decoded<{ results: HandoffResult[]; journal: HandoffJournal }>(await handler({
    op: "bilingual-deliver", id: saved.id, action: "handoff", simulate: { "x-en": "mismatch" },
  }));
  assert.equal(handoff.results.find(row => row.target === "xiaohongshu-cn")?.state, "done");
  assert.equal(handoff.results.find(row => row.target === "x-en")?.state, "rejected");
  const retried = await decoded<{ results: HandoffResult[]; journal: HandoffJournal }>(await handler({
    op: "bilingual-deliver", id: saved.id, action: "handoff",
  }));
  assert.ok(retried.results.every(row => row.state === "done"));
  assert.equal(retried.results.find(row => row.target === "xiaohongshu-cn")?.reused, true);
  assert.equal(retried.results.find(row => row.target === "x-en")?.submitted, true);

  const reopenedDeps = { dataDir, storage, checkpoints: new StoryCheckpointStore(Date.now, storage) } as unknown as DesktopIpcDependencies;
  const reopened = workHandlers(reopenedDeps)["studio:works"]!;
  const loaded = await decoded<BilingualDocument>(await reopened({ op: "bilingual-load", id: saved.id }));
  assert.equal(loaded.xhs.revision, reordered.xhs.revision);
  assert.equal(loaded.xhs.cards[1]!.locked, true);
  const status = await decoded<{ journal: HandoffJournal }>(await reopened({ op: "bilingual-deliver", id: saved.id, action: "status" }));
  assert.equal(status.journal.targets["x-en"]?.state, "done");
  const list = await decoded<Array<{ id: string }>>(await reopened({ op: "bilingual-list" }));
  assert.equal(list.some(row => row.id === saved.id), true);

  const created = await createCreatorAccount(dataDir, "第二个身份");
  assert.ok(created.currentId);
  await selectCreatorAccount(dataDir, created.currentId);
  const isolated = await reopened({ op: "bilingual-load", id: saved.id });
  assert.equal(isolated.ok, false);
  const isolatedList = await decoded<Array<{ id: string }>>(await reopened({ op: "bilingual-list" }));
  assert.deepEqual(isolatedList, []);
  await selectCreatorAccount(dataDir, null);
});

test("simulated multi-target handoff enforces strict readback and partial failure recovery", async t => {
  const dataDir = await tempDir(t, "bilingual-handoff-");
  const storage = new SqliteStorageDriver({ rootDir: dataDir });
  closeHooks.get(t)?.push(() => storage.close());
  const checkpoints = new StoryCheckpointStore(Date.now, storage);
  const fetchMock = t.mock.method(globalThis, "fetch", async () => {
    throw Error("local handoff must never touch the network");
  });
  const doc = createBilingualDocument(generatedEdition(), { goal: "本地模拟交接" });
  const unapproved = await runHandoff(doc, emptyHandoffJournal(), {});
  assert.ok(unapproved.results.every(row => row.state === "rejected"));
  const approved = approveEdition(approveEdition(doc, "xhs", 1), "x", 1);
  const xhs = handoffExpectation(approved, "xiaohongshu-cn");
  const x = handoffExpectation(approved, "x-en");
  if (xhs.target !== "xiaohongshu-cn" || x.target !== "x-en") throw Error("unexpected target");
  const xhsFull = simulateReadback({ target: "xiaohongshu-cn", expected: xhs, action: "submit" });
  const xFull = simulateReadback({ target: "x-en", expected: x, action: "submit" });
  assert.ok(xhsFull && xFull);
  assert.equal(verifyHandoffReadback(xhs, xhsFull).state, "verified");
  assert.equal(verifyHandoffReadback(x, xFull).state, "verified");
  assert.equal(verifyHandoffReadback(xhs, { title: xhs.title }).state, "pending");
  assert.equal(verifyHandoffReadback(x, { text: x.text }).state, "pending");
  assert.equal(verifyHandoffReadback(xhs, { ...xhsFull, accountId: "other-account" }).state, "rejected");
  assert.equal(verifyHandoffReadback(xhs, { ...xhsFull, version: "v9-stale" }).state, "rejected");
  assert.equal(verifyHandoffReadback(xhs, { ...xhsFull, title: "改过的标题" }).state, "rejected");
  assert.equal(verifyHandoffReadback(x, { ...xFull, posts: ["single mismatch"] }).state, "rejected");
  const reversed = (xhsFull.media as Array<{ index: number; sha256: string; size: number }>).slice().reverse();
  assert.equal(verifyHandoffReadback(xhs, { ...xhsFull, media: reversed }).state, "rejected");
  assert.equal(verifyHandoffReadback(xhs, { ...xhsFull, media: null }).state, "pending");

  const calls: string[] = [];
  const simulator = (input: Parameters<typeof simulateReadback>[0]) => {
    calls.push(input.target + ":" + input.action + ":" + (input.scenario ?? "ok"));
    return simulateReadback(input);
  };
  const first = await runHandoff(approved, emptyHandoffJournal(), { simulate: { "x-en": "mismatch" } }, { simulator, checkpoints });
  const find = (rows: HandoffResult[], target: HandoffTarget) => rows.find(row => row.target === target)!;
  assert.equal(find(first.results, "xiaohongshu-cn").state, "done");
  assert.equal(find(first.results, "x-en").state, "rejected");
  assert.deepEqual(calls, ["xiaohongshu-cn:submit:ok", "x-en:submit:mismatch"]);
  assert.equal(first.journal.targets["xiaohongshu-cn"]?.receipt?.version, xhs.version);
  assert.equal(checkpoints.peek("handoff:default:" + approved.id + ":xiaohongshu-cn")?.status, "done");
  const second = await runHandoff(approved, first.journal, {}, { simulator, checkpoints });
  assert.equal(find(second.results, "xiaohongshu-cn").state, "done");
  assert.equal(find(second.results, "xiaohongshu-cn").reused, true);
  assert.equal(find(second.results, "xiaohongshu-cn").submitted, false);
  assert.equal(find(second.results, "x-en").state, "done");
  assert.equal(calls.filter(call => call === "xiaohongshu-cn:submit:ok").length, 1);
  assert.equal(calls.filter(call => call === "x-en:submit:ok").length, 1);
  assert.equal(calls.length, 3);
  const third = await runHandoff(approved, second.journal, {}, { simulator, checkpoints });
  assert.equal(calls.length, 3);
  assert.ok(third.results.every(row => row.state === "done" && row.reused && !row.submitted));

  const pendingCalls: string[] = [];
  const pendingSim = (input: Parameters<typeof simulateReadback>[0]) => {
    pendingCalls.push(input.action);
    return simulateReadback(input);
  };
  const missing = await runHandoff(approved, emptyHandoffJournal(), {
    targets: ["xiaohongshu-cn"], simulate: { "xiaohongshu-cn": "missing" },
  }, { simulator: pendingSim });
  assert.equal(find(missing.results, "xiaohongshu-cn").state, "pending");
  assert.equal(missing.journal.targets["xiaohongshu-cn"]?.state, "pending");
  const queried = await runHandoff(approved, missing.journal, { targets: ["xiaohongshu-cn"] }, { simulator: pendingSim });
  assert.equal(find(queried.results, "xiaohongshu-cn").state, "done");
  assert.deepEqual(pendingCalls, ["submit", "query"]);

  const unknownCalls: string[] = [];
  const unknownSim = (input: Parameters<typeof simulateReadback>[0]) => {
    unknownCalls.push(input.action);
    return simulateReadback(input);
  };
  const unknown = await runHandoff(approved, emptyHandoffJournal(), {
    targets: ["x-en"], simulate: { "x-en": "error" },
  }, { simulator: unknownSim, checkpoints });
  assert.equal(find(unknown.results, "x-en").state, "pending");
  assert.equal(unknown.journal.targets["x-en"]?.unknown, true);
  assert.equal(checkpoints.peek("handoff:default:" + approved.id + ":x-en")?.status, "unknown");
  const blocked = await runHandoff(approved, unknown.journal, { targets: ["x-en"] }, { simulator: unknownSim, checkpoints });
  assert.equal(find(blocked.results, "x-en").state, "pending");
  assert.equal(find(blocked.results, "x-en").reused, true);
  assert.deepEqual(unknownCalls, ["submit"]);
  const confirmed = await runHandoff(approved, unknown.journal, {
    targets: ["x-en"], confirmRetry: true,
  }, { simulator: unknownSim, checkpoints });
  assert.equal(find(confirmed.results, "x-en").state, "done");
  assert.equal(checkpoints.peek("handoff:default:" + approved.id + ":x-en")?.status, "done");
  assert.deepEqual(unknownCalls, ["submit", "submit"]);

  const preview = previewTarget(approved, "x-en");
  assert.equal(preview.mode, "local-preview");
  assert.equal(preview.approved, true);
  assert.match(preview.note, /未连接平台/);
  assert.equal(preview.posts?.length, 1);
  assert.equal(fetchMock.mock.callCount(), 0);
});

test("video preview state keeps mask, mute and stale re-render without mutating cards", () => {
  let state = initialPreviewState();
  assert.equal(state.masked, false);
  assert.equal(state.muted, false);
  state = toggleMask(state);
  assert.equal(state.masked, true);
  assert.equal(state.muted, false);
  state = toggleMute(state);
  assert.equal(toggleMask(state).masked, false);
  assert.equal(toggleMute(state).muted, false);
  assert.ok(SAFE_ZONE.bottom > 0 && SAFE_ZONE.right > 0 && SAFE_ZONE.top > 0);
  assert.equal(clampScrub(-5, 12), 0);
  assert.equal(clampScrub(99, 12), 12);
  assert.equal(clampScrub(3.14159, 12), 3.14);
  assert.equal(videoFreshness(undefined, 2), "empty");
  assert.equal(videoFreshness(1, 2), "stale");
  assert.equal(videoFreshness(2, 2), "fresh");
  const doc = createBilingualDocument(generatedEdition(), { goal: "视频与卡片互不破坏" });
  const edited = editBilingualEdition(doc, "xhs", {
    source: "manual", cardId: doc.xhs.cards[0]!.id, title: "重新生成前的标题",
  });
  assert.equal(doc.xhs.cards.length, 4);
  assert.equal(edited.xhs.cards.length, 4);
  assert.equal(doc.xhs.cards[0]!.title, fixturePages[0]!.title);
  assert.equal(videoFreshness(doc.xhs.revision, edited.xhs.revision), "stale");
  assert.equal(videoFreshness(edited.xhs.revision, edited.xhs.revision), "fresh");
});

test("code video encodes a verified 3:4 MP4 and degrades cleanly when ffmpeg is unavailable", async t => {
  const dataDir = await tempDir(t, "bilingual-video-");
  const doc = createBilingualDocument(generatedEdition(), { goal: "生成 3:4 代码视频" });
  await saveBilingualDocument(dataDir, doc);
  const dir = await bilingualDocDir(dataDir, doc.id);
  const frames = [0, 1, 2, 3].map(seed => pngPage(seed));
  await assert.rejects(() => renderBilingualVideo(dataDir, doc.id, doc.xhs.revision, frames, 3, {
    available: async () => false,
  }), /FFmpeg|ffprobe/);
  assert.equal((await readdir(dir)).includes("video.mp4"), false);
  await assert.rejects(() => renderBilingualVideo(dataDir, doc.id, doc.xhs.revision - 1, frames, 3, {
    available: async () => false,
  }), /源稿已更新/);
  await assert.rejects(() => renderBilingualVideo(dataDir, doc.id, doc.xhs.revision, [frames[0]], 3, {
    available: async () => false,
  }), /四张卡片/);
  const reloaded = await loadBilingualDocument(dataDir, doc.id);
  assert.equal(reloaded?.xhs.cards.length, 4);
  if (!(await videoAvailable())) {
    t.diagnostic("ffmpeg/ffprobe unavailable; verified graceful fallback only");
    return;
  }
  const result = await renderBilingualVideo(dataDir, doc.id, doc.xhs.revision, frames, 3);
  const mp4 = Buffer.from(result.video);
  assert.equal(mp4.toString("ascii", 4, 8), "ftyp");
  assert.equal(result.meta.width, 1080);
  assert.equal(result.meta.height, 1440);
  assert.equal(result.meta.fps, 25);
  assert.equal(result.meta.frames, 300);
  assert.equal(result.meta.revision, doc.xhs.revision);
  const probe = await inspectVideo(mp4);
  assert.equal(probe.codec, "h264");
  assert.equal(probe.width, 1080);
  assert.equal(probe.height, 1440);
  assert.equal(probe.frames, 300);
  const frame = await decodeFirstFrame(mp4);
  assert.equal(frame.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
  const files = await readdir(dir);
  assert.equal(files.includes("video.mp4"), true);
  assert.equal(files.includes("video.json"), true);
});
