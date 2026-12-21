import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import type { DesktopIpcDependencies } from "../apps/desktop/src/main/ipc-types.ts";
import { bilingualWorks } from "../apps/desktop/src/main/bilingual-works.ts";
import {
  approveEdition,
  createBilingualDocument,
  parseGeneratedEdition,
} from "../apps/desktop/src/main/bilingual-editions.ts";
import {
  bilingualDocDir,
  loadBilingualDocument,
  saveBilingualDocument,
  writeDocFile,
} from "../apps/desktop/src/main/bilingual-store.ts";
import { renderBilingualVideo } from "../apps/desktop/src/main/bilingual-video.ts";
import { StoryCheckpointStore } from "../apps/desktop/src/main/story-checkpoint.ts";
import { createCreatorAccount } from "../apps/desktop/src/main/creator-account.ts";
import type {
  BilingualDocument,
  HandoffJournal,
  HandoffResult,
} from "../apps/desktop/src/shared/bilingual.ts";
import { wantsBilingualEdition } from "../apps/desktop/src/shared/bilingual.ts";
import {
  localReply,
  offlineRe,
  wantsStory,
} from "../apps/desktop/src/shared/story-intent.ts";
import { useBilingualStore } from "../apps/desktop/src/renderer-react/story/bilingual-store.ts";
import { nestedCards } from "./helpers/craft-floor.ts";

const fixturePages = JSON.parse(
  await readFile(new URL("./fixtures/factory/holdout/response.txt", import.meta.url), "utf8"),
) as unknown[];
const X_TEXT = "Three framing habits for rain photos: find side light, lower the camera, and wipe the lens before you shoot.";

function generatedEdition() {
  return parseGeneratedEdition({
    xhs: {
      title: "雨天手机摄影避坑",
      body: "雨停后先找侧光，让人物与背景分开。手机放低一点，保持地平线水平。最后擦干镜头再按快门。",
      tags: ["摄影", "手机摄影", "雨天"],
      pages: fixturePages,
    },
    x: { text: X_TEXT, posts: [X_TEXT] },
  });
}

function approvedDoc(goal = "双语加固回归") {
  const doc = createBilingualDocument(generatedEdition(), { goal });
  return approveEdition(approveEdition(doc, "xhs", 1), "x", 1);
}

async function tempDir(t: TestContext, prefix: string): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), prefix));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }));
  return dir;
}

function sha256(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

function pngHeader(seed: number): Buffer {
  const bytes = Buffer.alloc(128);
  Buffer.from("89504e470d0a1a0a", "hex").copy(bytes, 0);
  bytes.writeUInt32BE(1080, 16);
  bytes.writeUInt32BE(1440, 20);
  bytes[24] = seed;
  return bytes;
}

function worksFor(dataDir: string, checkpoints = new StoryCheckpointStore(Date.now)) {
  return bilingualWorks({ dataDir, checkpoints } as unknown as DesktopIpcDependencies);
}

test("intent classification rejects negated images, trailing-space questions and offline-first noise", () => {
  for (const text of [
    "帮我写一篇小红书，不要配图",
    "做一个小红书图文，不用配图",
    "生成图文，不需要配图",
    "做小红书帖子，无需配图",
  ]) assert.equal(wantsStory(text), false, text);
  assert.equal(wantsStory("写一篇小红书帖子？ "), false);
  for (const text of [
    "帮我写一篇小红书，讲解月食",
    "查一下月食，做成图文",
    "给我做一组图解并转视频",
  ]) assert.equal(wantsStory(text), true, text);

  assert.equal(offlineRe.test("写一个关于 offline-first 架构的英文 X 帖子"), false);
  assert.equal(offlineRe.test("用 offline-mode 整理这段文字"), false);
  assert.equal(localReply("写一个关于 offline-first 架构的英文 X 帖子"), "");
  assert.equal(offlineRe.test("用 offline 整理这段文字"), true);
  assert.equal(offlineRe.test("关闭联网，整理这段文字"), true);
});

test("wantsBilingualEdition guards negations, questions and holds while keeping real requests", () => {
  for (const text of [
    "先不要生成小红书和英文 X",
    "怎么把小红书转成英文 X？",
    "做个小红书图文，不要转英文",
    "只做讨论，先别改小红书和英文 X",
  ]) assert.equal(wantsBilingualEdition(text), false, text);
  for (const text of [
    "用这份提纲做小红书中文四页和英文 X 纯文字版本",
    "帮我做一套小红书中文版和英文 X 双语版本",
  ]) assert.equal(wantsBilingualEdition(text), true, text);
  assert.equal(wantsBilingualEdition("把这篇图文精简一下"), false);
});

test("concurrent composer edit, lock and reorder serialize without lost updates", async t => {
  const dataDir = await tempDir(t, "hardening-composer-");
  const works = worksFor(dataDir);
  const saved = await works({ op: "bilingual-save", goal: "并发修改", edition: generatedEdition() });
  assert.ok(saved.ok, JSON.stringify(saved));
  const doc = saved.data as BilingualDocument;
  const [c0, c1, c2] = doc.xhs.cards;
  const results = await Promise.all([
    works({ op: "bilingual-edit", id: doc.id, edition: "xhs", edit: { source: "manual", cardId: c0!.id, title: "并发标题一" } }),
    works({ op: "bilingual-edit", id: doc.id, edition: "xhs", edit: { source: "manual", cardId: c1!.id, title: "并发标题二" } }),
    works({ op: "bilingual-lock", id: doc.id, edition: "xhs", cardId: c2!.id, locked: true }),
    works({ op: "bilingual-reorder", id: doc.id, edition: "xhs", cardId: c0!.id, delta: 1 }),
  ]);
  assert.ok(results.every(result => result.ok), JSON.stringify(results));
  const loaded = await loadBilingualDocument(dataDir, doc.id);
  assert.equal(loaded?.xhs.cards.find(card => card.id === c0!.id)?.title, "并发标题一");
  assert.equal(loaded?.xhs.cards.find(card => card.id === c1!.id)?.title, "并发标题二");
  assert.equal(loaded?.xhs.cards.find(card => card.id === c2!.id)?.locked, true);
  assert.equal(loaded?.xhs.revision, doc.xhs.revision + 3);
});

test("concurrent handoff serializes through the per-document lock with zero duplicates", async t => {
  const dataDir = await tempDir(t, "hardening-delivery-");
  const checkpoints = new StoryCheckpointStore(Date.now);
  const works = worksFor(dataDir, checkpoints);
  const doc = approvedDoc("并发交接");
  await saveBilingualDocument(dataDir, doc);
  const [first, second] = await Promise.all([
    works({ op: "bilingual-deliver", id: doc.id, action: "handoff" }),
    works({ op: "bilingual-deliver", id: doc.id, action: "handoff" }),
  ]);
  assert.ok(first.ok && second.ok, JSON.stringify([first, second]));
  const rows = [first, second].flatMap(result =>
    result.ok ? ((result.data as { results: HandoffResult[] }).results) : []);
  for (const target of ["xiaohongshu-cn", "x-en"] as const) {
    const targetRows = rows.filter(row => row.target === target);
    assert.equal(targetRows.filter(row => row.submitted).length, 1, target);
    assert.equal(targetRows.filter(row => row.reused).length, 1, target);
    assert.ok(targetRows.every(row => row.state === "done"), target);
  }
  assert.equal(checkpoints.peek(`handoff:default:${doc.id}:xiaohongshu-cn`)?.status, "done");
});

test("handoff uses the real creator account and scoped checkpoint key", async t => {
  const dataDir = await tempDir(t, "hardening-account-");
  const checkpoints = new StoryCheckpointStore(Date.now);
  const works = worksFor(dataDir, checkpoints);
  const account = await createCreatorAccount(dataDir, "第二身份");
  assert.ok(account.currentId);
  const doc = approvedDoc("账号范围交接");
  await saveBilingualDocument(dataDir, doc);
  const result = await works({ op: "bilingual-deliver", id: doc.id, action: "handoff", targets: ["xiaohongshu-cn"] });
  assert.ok(result.ok, JSON.stringify(result));
  const journal = (result.data as { journal: HandoffJournal }).journal;
  assert.equal(journal.targets["xiaohongshu-cn"]?.receipt?.accountId, account.currentId);
  assert.equal(checkpoints.peek(`handoff:${account.currentId}:${doc.id}:xiaohongshu-cn`)?.status, "done");
});

test("corrupt documents and handoff journals fail closed", async t => {
  const dataDir = await tempDir(t, "hardening-corrupt-");
  const works = worksFor(dataDir);
  const saved = await works({ op: "bilingual-save", goal: "损坏拒收", edition: generatedEdition() });
  assert.ok(saved.ok, JSON.stringify(saved));
  const doc = saved.data as BilingualDocument;
  const dir = await bilingualDocDir(dataDir, doc.id);
  const original = await readFile(join(dir, "edition.json"), "utf8");
  const truncated = JSON.parse(original) as BilingualDocument;
  truncated.xhs.cards = truncated.xhs.cards.slice(0, 2);
  await writeDocFile(dir, "edition.json", JSON.stringify(truncated));
  await assert.rejects(() => loadBilingualDocument(dataDir, doc.id), /损坏/);
  await writeDocFile(dir, "edition.json", original);

  const approved = approvedDoc("损坏交接记录");
  await saveBilingualDocument(dataDir, approved);
  const approvedDir = await bilingualDocDir(dataDir, approved.id);
  await writeDocFile(approvedDir, "handoff.json", JSON.stringify({
    schemaVersion: 1,
    targets: { "weibo-cn": { state: "done" } },
  }));
  const status = await works({ op: "bilingual-deliver", id: approved.id, action: "status" });
  assert.equal(status.ok, false, JSON.stringify(status));
  if (!status.ok) assert.match(status.error.message, /交接记录损坏/);

  await writeDocFile(approvedDir, "handoff.json", JSON.stringify({
    schemaVersion: 1,
    targets: { "x-en": { state: "bogus" } },
  }));
  const broken = await works({ op: "bilingual-deliver", id: approved.id, action: "status" });
  assert.equal(broken.ok, false, JSON.stringify(broken));
});

test("video readback rejects tampered bytes and stale revisions", async t => {
  const dataDir = await tempDir(t, "hardening-video-read-");
  const works = worksFor(dataDir);
  const doc = approvedDoc("短片校验");
  await saveBilingualDocument(dataDir, doc);
  const dir = await bilingualDocDir(dataDir, doc.id);
  const mp4 = Buffer.from("stored-bilingual-clip");
  const meta = {
    revision: 1, seconds: 3, width: 1080, height: 1440, fps: 25, frames: 300,
    sha256: sha256(mp4), at: "2026-12-22T00:00:00.000Z",
  };
  await writeDocFile(dir, "video.mp4", mp4);
  await writeDocFile(dir, "video.json", JSON.stringify(meta));
  const valid = await works({ op: "bilingual-video-read", id: doc.id });
  assert.ok(valid.ok, JSON.stringify(valid));

  await writeDocFile(dir, "video.mp4", Buffer.from("tampered-bilingual-clip"));
  const tampered = await works({ op: "bilingual-video-read", id: doc.id });
  assert.equal(tampered.ok, false, JSON.stringify(tampered));
  if (!tampered.ok) {
    assert.equal(tampered.error.message, "短片校验未通过或与当前图文版本不一致，请重新生成短片。");
  }

  await writeDocFile(dir, "video.mp4", mp4);
  const edited = await works({
    op: "bilingual-edit", id: doc.id, edition: "xhs",
    edit: { source: "manual", cardId: doc.xhs.cards[0]!.id, title: "改稿后短片过期" },
  });
  assert.ok(edited.ok, JSON.stringify(edited));
  const stale = await works({ op: "bilingual-video-read", id: doc.id });
  assert.equal(stale.ok, false, JSON.stringify(stale));
  if (!stale.ok) {
    assert.equal(stale.error.message, "短片校验未通过或与当前图文版本不一致，请重新生成短片。");
  }
});

test("render rejects when the source revision changes during encoding without writing stale video", async t => {
  const dataDir = await tempDir(t, "hardening-video-render-");
  const doc = createBilingualDocument(generatedEdition(), { goal: "编码期间改稿" });
  await saveBilingualDocument(dataDir, doc);
  const frames = [0, 1, 2, 3].map(seed => pngHeader(seed));
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  let started!: () => void;
  const encodeStarted = new Promise<void>(resolve => { started = resolve; });
  const pending = renderBilingualVideo(dataDir, doc.id, doc.xhs.revision, frames, 3, {
    available: async () => true,
    encode: async () => {
      started();
      await gate;
      return Buffer.from("encoded-mp4-during-edit");
    },
  });
  await encodeStarted;
  const edited = await worksFor(dataDir)({
    op: "bilingual-edit", id: doc.id, edition: "xhs",
    edit: { source: "manual", cardId: doc.xhs.cards[0]!.id, title: "编码期间改稿标题" },
  });
  assert.ok(edited.ok, JSON.stringify(edited));
  release();
  await assert.rejects(() => pending, /源稿已更新/);
  const dir = await bilingualDocDir(dataDir, doc.id);
  const files = await readdir(dir);
  assert.equal(files.includes("video.mp4"), false);
  assert.equal(files.includes("video.json"), false);
});

test("renderer chatEdit refuses while busy and restores busy state after failure", async () => {
  const doc = approvedDoc("忙碌保护");
  useBilingualStore.setState({ doc, tab: "xhs", cardIndex: 0, busy: "正在保存…", note: "", error: "", video: undefined });
  const blocked = await useBilingualStore.getState().chatEdit("title", "忙碌时标题", 0);
  assert.equal(blocked, null);
  assert.equal(useBilingualStore.getState().busy, "正在保存…");
  assert.deepEqual(useBilingualStore.getState().doc, doc);
  useBilingualStore.setState({ doc, busy: "", note: "", error: "" });
  const failed = await useBilingualStore.getState().chatEdit("title", "无桥接时标题", 0);
  assert.equal(typeof failed, "string");
  assert.equal(useBilingualStore.getState().busy, "");
  assert.deepEqual(useBilingualStore.getState().doc, doc);
  useBilingualStore.setState({ doc: null, tab: "xhs", cardIndex: 0, busy: "", note: "", error: "", video: undefined });
});

test("LlmSection provider hub uses flat hairline sections with zero nested cards", async () => {
  const llm = await readFile(
    new URL("../apps/desktop/src/renderer-react/components/accounts/LlmSection.tsx", import.meta.url), "utf8");
  const list = await readFile(
    new URL("../apps/desktop/src/renderer-react/components/accounts/ProviderCardList.tsx", import.meta.url), "utf8");
  const css = await readFile(
    new URL("../apps/desktop/src/renderer-react/styles/llm-hub-flat.css", import.meta.url), "utf8");
  const tokens = await readFile(
    new URL("../apps/desktop/src/renderer/design-tokens.css", import.meta.url), "utf8");
  assert.deepEqual(nestedCards(llm), []);
  assert.deepEqual(nestedCards(list), []);
  assert.doesNotMatch(llm, /bento-card|accounts-config-card/);
  const rootClass = /<section id="llm-switcher-hub"[^>]*className="([^"]*)"/.exec(llm)?.[1] ?? "";
  assert.ok(rootClass.length > 0, "LlmSection root must keep a flat class");
  assert.equal(rootClass.split(/\s+/).some(token => /^(?:card|[a-z0-9-]+-card)$/.test(token)), false);
  assert.match(css, /\.llm-switcher-hub\s*\{[^}]*border-top:\s*1px solid var\(--line\)/);
  assert.match(tokens, /--line:\s*var\(--[a-z0-9-]+\);/);
  assert.match(list, /llm-provider-card/);
});
