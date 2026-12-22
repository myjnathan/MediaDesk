import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test, { type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import { SqliteStorageDriver } from "../packages/core/src/storage/sqlite-storage-driver.ts";
import { MemoryStorageDriver } from "../packages/core/src/storage/storage-driver.ts";
import { ScheduleScheduler, ScheduleStore, scheduleDigest, scheduleItemDigest, type ScheduleNotification } from "../packages/core/src/schedule/index.ts";
import { StoryCheckpointStore } from "../apps/desktop/src/main/story-checkpoint.ts";
import { BackgroundDelegateService, delegateCheckpointKey, type DelegateAlert, type DelegateRunner } from "../apps/desktop/src/main/background-delegate.ts";
import { saveWork, workHandlers } from "../apps/desktop/src/main/works.ts";
import { approveEdition, createBilingualDocument, parseGeneratedEdition } from "../apps/desktop/src/main/bilingual-editions.ts";
import { bilingualWorks } from "../apps/desktop/src/main/bilingual-works.ts";
import { bilingualDocDir, listBilingualDocuments, loadBilingualDocument, saveBilingualDocument, writeDocFile } from "../apps/desktop/src/main/bilingual-store.ts";
import type { HandoffJournal, HandoffResult } from "../apps/desktop/src/shared/bilingual.ts";
import { creatorLibrary } from "../apps/desktop/src/main/creator-library.ts";
import { creatorWiki } from "../apps/desktop/src/main/creator-wiki.ts";
import { creatorTurn } from "../apps/desktop/src/main/creator-tools.ts";
import { createCreatorAccount, selectCreatorAccount } from "../apps/desktop/src/main/creator-account.ts";
import { readLlmSettings } from "../apps/desktop/src/main/studio-support.ts";
import { storyTools } from "../apps/desktop/src/main/story-tools.ts";
import { consultationReply, isConsultation } from "../apps/desktop/src/shared/story-intent.ts";
import { switchCreatorAccount } from "../apps/desktop/src/renderer-react/state/app-actions.ts";
import { useAppStore } from "../apps/desktop/src/renderer-react/state/app-store.ts";
import type { DesktopIpcDependencies } from "../apps/desktop/src/main/ipc-types.ts";
import { nestedCards } from "./helpers/craft-floor.ts";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const RENDERER = path.join(ROOT, "apps/desktop/src/renderer-react");
const fixturePages = JSON.parse(await readFile(new URL("./fixtures/factory/holdout/response.txt", import.meta.url), "utf8")) as unknown[];
const X_TEXT = "Three framing habits for rain photos: find side light, lower the camera, and wipe the lens before you shoot.";

function approvedDoc(goal = "双语本地验收") {
  const edition = parseGeneratedEdition({
    xhs: { title: "雨天手机摄影避坑", body: "雨停后先找侧光，让人物与背景分开。手机放低一点，保持地平线水平。", tags: ["摄影", "雨天"], pages: fixturePages },
    x: { text: X_TEXT, posts: [X_TEXT] },
  });
  const doc = createBilingualDocument(edition, { goal });
  return approveEdition(approveEdition(doc, "xhs", 1), "x", 1);
}

async function tempDir(t: TestContext, prefix: string): Promise<string> {
  const dir = await mkdtemp(path.join(tmpdir(), prefix));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }));
  return dir;
}

async function filesUnder(dir: string, extensions: string[]): Promise<string[]> {
  const out: string[] = [];
  async function walk(current: string) {
    for (const entry of await readdir(current, { withFileTypes: true })) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) await walk(full);
      else if (extensions.some((ext) => entry.name.endsWith(ext))) out.push(full);
    }
  }
  await walk(dir);
  return out.sort();
}

const RAW_COLOR = /#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})\b|\b(?:rgba?|hsla?)\s*\(/i;
const ORANGE = /#(?:ff9500|ff9f0a|ff8c00|f97316|ea580c|d94e28)\b/i;
const EMOJI = /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}]/u;

test("U05 (a) Craft Floor tokens, card nesting, core isolation and explicit DeepSeek config", async t => {
  const rendererFiles = await filesUnder(RENDERER, [".ts", ".tsx", ".css", ".mjs", ".js", ".html"]);
  assert.ok(rendererFiles.length > 20);
  for (const file of rendererFiles) {
    const text = await readFile(file, "utf8");
    const rel = path.relative(ROOT, file);
    assert.equal(RAW_COLOR.test(text), false, `${rel} uses a raw color`);
    assert.equal(ORANGE.test(text), false, `${rel} uses banned orange`);
    assert.equal(EMOJI.test(text), false, `${rel} contains an emoji`);
    if (file.endsWith(".tsx")) assert.deepEqual(nestedCards(text), [], `${rel} nests card elements`);
  }
  const tokens = await readFile(path.join(ROOT, "apps/desktop/src/renderer/design-tokens.css"), "utf8");
  for (const token of [
    "--brand-blue", "--brand-blue-strong", "--graphite-900", "--studio-accent", "--studio-bg",
    ".studio-theme-apple", ".studio-theme-paper", ".studio-theme-ink",
  ]) assert.ok(tokens.includes(token), `design-tokens.css missing ${token}`);
  assert.equal(ORANGE.test(tokens), false, "design-tokens.css must not define banned orange");

  for (const file of await filesUnder(path.join(ROOT, "packages/core/src"), [".ts"])) {
    const text = await readFile(file, "utf8");
    assert.doesNotMatch(text, /from\s+["']electron["']|import\(["']electron["']\)/, path.relative(ROOT, file));
  }

  const loader = path.join(ROOT, "apps/desktop/src/main/deepseek-local-config.ts");
  const productionFiles = [
    ...(await filesUnder(path.join(ROOT, "apps/desktop/src"), [".ts", ".tsx"])),
    ...(await filesUnder(path.join(ROOT, "packages"), [".ts"])),
  ];
  for (const file of productionFiles) {
    if (file === loader) continue;
    const text = await readFile(file, "utf8");
    assert.equal(/loadDeepSeekLocalConfig|\.deepseek\.local\.ya?ml/.test(text), false,
      `${path.relative(ROOT, file)} must not auto-load local DeepSeek config`);
  }

  const root = await tempDir(t, "u05-deepseek-");
  const dataDir = path.join(root, "data");
  await mkdir(dataDir, { recursive: true });
  await writeFile(path.join(root, ".deepseek.local.yaml"),
    "api_key: synthetic-not-real\nbase_url: https://example.invalid/v1\nmodel: deepseek-chat\n");
  const previousCwd = process.cwd();
  const previousE2e = process.env.MEDIADESK_E2E;
  try {
    process.chdir(root);
    process.env.MEDIADESK_E2E = "1";
    assert.equal(readLlmSettings({ getSecret: () => null }), null);
    const fetchMock = t.mock.method(globalThis, "fetch", async () => {
      throw Error("synthetic local YAML must never trigger network calls");
    });
    const run = storyTools({
      dataDir, storage: new MemoryStorageDriver(), vault: { getSecret: () => null },
    } as unknown as DesktopIpcDependencies);
    const result = await run({ op: "story-bilingual", goal: "做一套雨天摄影小红书和英文 X" });
    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.error.code, "MISSING_API_KEY");
    assert.equal(fetchMock.mock.callCount(), 0);
  } finally {
    process.chdir(previousCwd);
    if (previousE2e === undefined) delete process.env.MEDIADESK_E2E;
    else process.env.MEDIADESK_E2E = previousE2e;
  }
});

test("U05 (b) non-mutating consultation keeps open draft and bilingual revision untouched", async () => {
  for (const text of ["如果精简文案，会删掉什么？先不要改。", "先别改", "不要精简，只讨论", "仅讨论", "会删掉什么", "能不能精简一下？"]) {
    assert.equal(isConsultation(text), true, text);
  }
  for (const text of ["现在精简当前配文", "第1页标题改为新标题", "不要生成图片，给我写一条英文短帖"]) assert.equal(isConsultation(text), false, text);
  assert.match(consultationReply("如果精简文案，会删掉什么？先不要改。", true, true) ?? "", /双语版本/);
  assert.match(consultationReply("不要精简，只讨论", true, false) ?? "", /草稿/);
  assert.equal(consultationReply("现在精简当前配文", true, true), null);
  assert.equal(consultationReply("不要生成图片，给我写一条英文短帖", true, true), null);
  assert.equal(consultationReply("不要精简，只讨论", false, false), null);

  const doc = approvedDoc("保留当前版本");
  useAppStore.setState({ doc, viewTab: "xhs", cardIndex: 1, busy: false, statusText: "", error: "" });
  const snapshot = structuredClone(doc);
  assert.ok(consultationReply("如果精简文案，会删掉什么？先不要改。", true, true));
  await useAppStore.getState().generateBilingual("   ");
  assert.deepEqual(useAppStore.getState().doc, snapshot);
  assert.equal(useAppStore.getState().busy, false);
  assert.equal(useAppStore.getState().doc?.xhs.revision, 1);
  assert.equal(useAppStore.getState().doc?.xhs.approval, "approved");
  assert.equal(useAppStore.getState().doc?.x.revision, 1);
  assert.equal(useAppStore.getState().doc?.x.approval, "approved");
  useAppStore.setState({ doc: null, viewTab: "xhs", cardIndex: 0, busy: false, statusText: "", error: "", toast: "" });

  const store = await readFile(path.join(RENDERER, "state/app-store.ts"), "utf8");
  assert.match(store, /generateBilingual: async \(input\) => \{[\s\S]*?const goal = input\.trim\(\);\s*\n\s*if \(!goal \|\| get\(\)\.busy\) return;/);
  assert.match(store, /op: "story-bilingual"/);
  assert.match(store, /op: "bilingual-save"/);
  const conversation = await readFile(path.join(RENDERER, "ui/ConversationPane.tsx"), "utf8");
  assert.match(conversation, /generateBilingual/);
  assert.match(conversation, /if \(!text \|\| busy\) return/);
});

test("U05 (c) account switch resets bilingual workspace and isolates library references", async t => {
  const doc = approvedDoc("跨身份切换");
  const accountA = { currentId: "acct-switch-a", currentName: "甲号", accounts: [{ id: "acct-switch-a", name: "甲号", builtin: false }] };
  const accountB = { currentId: "acct-switch-b", currentName: "乙号", accounts: [...accountA.accounts, { id: "acct-switch-b", name: "乙号", builtin: false }] };
  let nextAccount = accountA;
  (globalThis as { window?: unknown }).window = {
    creatorhub: {
      invoke: async (channel: string) => {
        if (channel === "creator:accounts") return { ok: true, data: nextAccount };
        if (channel === "studio:works") return { ok: true, data: [] };
        return { ok: true, data: null };
      },
    },
  };
  try {
    useAppStore.setState({ doc, viewTab: "delivery", chatMessages: [{ id: "u1", role: "user", text: "旧身份说话" }] });
    await switchCreatorAccount({ op: "select", id: "acct-switch-a" });
    assert.equal(useAppStore.getState().doc, null, "account switch must clear an open bilingual document");
    assert.equal(useAppStore.getState().viewTab, "xhs");
    assert.deepEqual(useAppStore.getState().chatMessages, []);
    useAppStore.setState({ doc, viewTab: "x", attachedRefs: [{ id: "library:1", label: "湖面.txt", text: "薄雾", source: "授权文件夹《甲素材》" }] });
    nextAccount = accountB;
    await switchCreatorAccount({ op: "select", id: "acct-switch-b" });
    assert.equal(useAppStore.getState().doc, null, "switching identity must clear the bilingual workspace");
    assert.equal(useAppStore.getState().account?.currentName, "乙号");
    assert.deepEqual(useAppStore.getState().attachedRefs, [], "switching identity must clear library references");
  } finally {
    delete (globalThis as { window?: unknown }).window;
    useAppStore.setState({ doc: null, account: null, chatMessages: [], attachedRefs: [], viewTab: "xhs", busy: false, error: "", statusText: "", toast: "" });
  }

  const root = await tempDir(t, "u05-accounts-");
  const dataDir = path.join(root, "data");
  const folderA = path.join(root, "甲素材");
  const folderB = path.join(root, "乙素材");
  await mkdir(dataDir, { recursive: true });
  await mkdir(folderA, { recursive: true });
  await mkdir(folderB, { recursive: true });
  await writeFile(path.join(folderA, "湖面.txt"), "甲账号薄雾记录", "utf8");
  await writeFile(path.join(folderB, "彩虹.txt"), "乙账号独角兽彩虹", "utf8");
  const lib = async <T>(action: Record<string, unknown>) => (await creatorLibrary(dataDir, action)) as T;
  const wiki = async <T>(action: Record<string, unknown>) => (await creatorWiki(dataDir, action)) as T;
  const attached = await lib<{ folder: { id: string } }>({ op: "attach", path: folderA });
  const createdTopic = await wiki<{ topic: { id: string } }>({
    op: "create", title: "雨雾题材", sources: [{ folderId: attached.folder.id, relPath: "湖面.txt" }], manualOpinion: "只写现场经验",
  });
  await saveBilingualDocument(dataDir, doc);
  const created = await createCreatorAccount(dataDir, "摄影号");
  const attachB = await lib<{ folder: { id: string } }>({ op: "attach", path: folderB, accountId: created.currentId });
  assert.ok(attachB.folder.id);
  await selectCreatorAccount(dataDir, created.currentId);
  assert.deepEqual(await listBilingualDocuments(dataDir), []);
  assert.equal(await loadBilingualDocument(dataDir, doc.id), null);
  const deps = { dataDir, storage: new MemoryStorageDriver(), vault: { getSecret: () => null } } as unknown as DesktopIpcDependencies;
  const turnB = await creatorTurn(deps, "参考独角兽彩虹", "xiaohongshu", undefined, true, true);
  assert.match(turnB.context, /独角兽彩虹/);
  assert.equal(turnB.context.includes("甲账号薄雾记录"), false);
  assert.equal(turnB.context.includes("雨雾题材"), false);

  await selectCreatorAccount(dataDir, null);
  const listed = await listBilingualDocuments(dataDir);
  assert.equal(listed.length, 1);
  assert.equal(listed[0]!.id, doc.id);
  assert.equal((await loadBilingualDocument(dataDir, doc.id))?.xhs.revision, 1);
  const turnA = await creatorTurn(deps, "参考薄雾记录", "xiaohongshu", undefined, true, true);
  assert.match(turnA.context, /甲账号薄雾记录/);
  assert.match(turnA.context, /只写现场经验/);
  await lib({ op: "revoke", folderId: attached.folder.id });
  const afterRevoke = await creatorTurn(deps, "参考薄雾记录", "xiaohongshu", undefined, true, true);
  assert.equal(afterRevoke.context.includes("甲账号薄雾记录"), false);
  const readTopic = await wiki<{ topic: { manualOpinion: string; citations: unknown[] } }>({
    op: "read", topicId: createdTopic.topic.id,
  });
  assert.equal(readTopic.topic.citations.length, 0);
  assert.equal(readTopic.topic.manualOpinion, "只写现场经验");
});

function abortable(signal: AbortSignal, gate: Promise<void> = new Promise<void>(() => undefined)): Promise<void> {
  if (signal.aborted) return Promise.reject(new Error("aborted"));
  return new Promise((resolve, reject) => {
    const onAbort = () => reject(new Error("aborted"));
    signal.addEventListener("abort", onAbort, { once: true });
    gate.then(() => { signal.removeEventListener("abort", onAbort); resolve(); }, reject);
  });
}

test("U05 (d) U01-U04 state integration persists across restart with FIFO SQLite close", async t => {
  const root = await mkdtemp(path.join(tmpdir(), "u05-integration-"));
  const dataDir = path.join(root, "data");
  await mkdir(dataDir, { recursive: true });
  const handles: SqliteStorageDriver[] = [];
  const open = () => {
    const storage = new SqliteStorageDriver({ rootDir: root });
    handles.push(storage);
    return storage;
  };
  t.after(async () => {
    for (const handle of handles) handle.close();
    await rm(root, { recursive: true, force: true, maxRetries: 8, retryDelay: 100 });
  });

  const clock = new Date("2026-12-22T09:00:00.000Z");
  let storage = open();
  let checkpoints = new StoryCheckpointStore(() => clock.getTime(), storage);

  let seq = 0;
  const schedule = new ScheduleStore(storage, { now: () => clock, idFactory: () => `s-${++seq}` });
  const due = await schedule.create({ draftId: "雨雾题材", platform: "xiaohongshu", plannedAt: "2026-12-22T08:30:00.000Z" });
  const notifications: ScheduleNotification[] = [];
  const scheduler = new ScheduleScheduler({ store: schedule, notify: n => { notifications.push(n); }, now: () => clock });
  await scheduler.tick();
  assert.equal(notifications.length, 1);
  assert.equal(notifications[0]!.digest, scheduleDigest([due]));
  await scheduler.tick();
  assert.equal(notifications.length, 1, "unchanged digest must not notify twice");
  const rescheduled = await schedule.reschedule(due.id, "2026-12-22T08:50:00.000Z");
  assert.equal(rescheduled.remindedAt, undefined);
  await scheduler.tick();
  assert.equal(notifications.length, 2);
  assert.notEqual(notifications[1]!.digest, notifications[0]!.digest);
  const notifiedDigest = scheduleItemDigest(rescheduled);

  const pendingOp = checkpoints.beginOperation("story-pending");
  checkpoints.markUnknown("story-unknown");

  const cover = Buffer.from("89504e470d0a1a0a-cover");
  const page = Buffer.from("89504e470d0a1a0a-page");
  const saved = await saveWork(dataDir, "雨雾作品", "雨停后找侧光，蹲低拍倒影，擦干镜头再拍。",
    new Map([["01-封面.png", cover], ["02-图文.png", page]]), "授权文件夹《素材库》 · 湖面.txt");
  const workId = path.basename(saved.directory);

  const doc = approvedDoc();
  await saveBilingualDocument(dataDir, doc);
  await writeDocFile(await bilingualDocDir(dataDir, doc.id), "video.mp4", new Uint8Array([0, 0, 0, 0, 9]));
  await writeDocFile(await bilingualDocDir(dataDir, doc.id), "video.json", JSON.stringify({
    revision: 1, seconds: 3, width: 1080, height: 1440, fps: 25, frames: 300,
    sha256: "3fcf9b057372c9fa967442c894be5c2706ad90d9a54833bc4a9058eecb5a0f69", at: clock.toISOString(),
  }));
  const fetchMock = t.mock.method(globalThis, "fetch", async () => {
    throw Error("handoff and local video readback must not touch the network");
  });
  const u03 = bilingualWorks({ dataDir, storage, checkpoints, vault: { getSecret: () => null } } as unknown as DesktopIpcDependencies);
  const first = await u03({ op: "bilingual-deliver", id: doc.id, action: "handoff", simulate: { "x-en": "mismatch" } });
  assert.ok(first.ok, JSON.stringify(first));
  const firstData = first.data as { results: HandoffResult[]; journal: HandoffJournal };
  assert.equal(firstData.results.find(row => row.target === "xiaohongshu-cn")?.state, "done");
  assert.equal(firstData.results.find(row => row.target === "x-en")?.state, "rejected");
  const retry = await u03({ op: "bilingual-deliver", id: doc.id, action: "handoff" });
  assert.ok(retry.ok, JSON.stringify(retry));
  const retryData = retry.data as { results: HandoffResult[]; journal: HandoffJournal };
  assert.ok(retryData.results.every(row => row.state === "done"));
  assert.equal(retryData.results.find(row => row.target === "xiaohongshu-cn")?.reused, true);
  const videoRead = await u03({ op: "bilingual-video-read", id: doc.id });
  assert.ok(videoRead.ok, JSON.stringify(videoRead));
  const clip = videoRead.data as { video: Uint8Array; meta: { revision: number; width: number; height: number } };
  assert.equal(clip.meta.revision, 1);
  assert.equal(clip.meta.width, 1080);
  assert.equal(clip.meta.height, 1440);
  assert.equal(clip.meta.revision, doc.xhs.revision, "fresh clip must match the current deck revision");
  const journal = JSON.parse(await readFile(path.join(await bilingualDocDir(dataDir, doc.id), "handoff.json"), "utf8")) as HandoffJournal;
  assert.equal(journal.targets["xiaohongshu-cn"]?.state, "done");
  assert.equal(journal.targets["x-en"]?.state, "done");
  assert.equal(fetchMock.mock.callCount(), 0);

  const researchResult = {
    sources: [{ title: "来源", snippet: "有效摘要内容", url: "https://example.org/source" }],
    query: "雨雾", notice: "已核对来源", context: "整理后的授权上下文",
  };
  const calls: string[] = [];
  const alerts: DelegateAlert[] = [];
  let draftEntered!: () => void;
  const enteredDraft = new Promise<void>(resolve => { draftEntered = resolve; });
  let draftAttempts = 0;
  const runner: DelegateRunner = async ({ step, signal }) => {
    calls.push(step);
    if (step === "research") return researchResult;
    draftAttempts++;
    if (draftAttempts === 1) {
      draftEntered();
      await abortable(signal);
    }
    return { candidateTitle: "候选标题", candidateSummary: "候选摘要" };
  };
  const service = new BackgroundDelegateService({
    storage, checkpoints, accountId: async () => "acct-u05", runner, notify: alert => { alerts.push(alert); }, now: () => clock,
  });
  const created = await service.create({ draftId: "雨雾题材", platform: "xiaohongshu" });
  await enteredDraft;
  assert.equal((await service.pause(created.id))?.status, "paused");
  await service.waitForIdle();
  assert.equal(checkpoints.peek(delegateCheckpointKey(created, "research"))?.status, "done");
  assert.equal(checkpoints.peek(delegateCheckpointKey(created, "draft"))?.status, "cancelled");
  assert.equal(alerts.length, 0);
  await service.resume(created.id);
  await service.waitForIdle();
  assert.deepEqual(calls, ["research", "draft", "draft"]);
  const completed = (await service.list())[0]!;
  assert.equal(completed.status, "completed");
  assert.equal(completed.candidateTitle, "候选标题");
  assert.equal(alerts.length, 1);

  let stalledEntered!: () => void;
  const stalled = new Promise<void>(resolve => { stalledEntered = resolve; });
  const secondCalls: string[] = [];
  const blocker = new BackgroundDelegateService({
    storage, checkpoints, accountId: async () => "acct-u05", now: () => clock,
    runner: async ({ step, signal }) => {
      secondCalls.push(step);
      if (step === "research") return researchResult;
      stalledEntered();
      await abortable(signal);
      return {};
    },
  });
  const stalledDelegate = await blocker.create({ draftId: "重启续做", platform: "x" });
  await stalled;
  await blocker.pause(stalledDelegate.id);
  await blocker.waitForIdle();
  assert.deepEqual(secondCalls, ["research", "draft"]);

  let revokedEntered!: () => void;
  const revokedStarted = new Promise<void>(resolve => { revokedEntered = resolve; });
  const revokeCalls: string[] = [];
  const revokeService = new BackgroundDelegateService({
    storage, checkpoints, accountId: async () => "acct-u05", now: () => clock,
    runner: async ({ step, signal }) => {
      revokeCalls.push(step);
      if (step === "research") { revokedEntered(); await abortable(signal); }
      return {};
    },
  });
  const toRevoke = await revokeService.create({ draftId: "撤权题材", platform: "xiaohongshu" });
  await revokedStarted;
  assert.equal((await revokeService.revoke(toRevoke.id))?.status, "revoked");
  await revokeService.waitForIdle();
  assert.deepEqual(revokeCalls, ["research"]);
  assert.equal(checkpoints.peek(delegateCheckpointKey(toRevoke, "research"))?.status, "cancelled");
  assert.equal((await revokeService.resume(toRevoke.id))?.status, "revoked");
  await revokeService.waitForIdle();
  assert.deepEqual(revokeCalls, ["research"]);

  storage.close();
  storage = open();
  checkpoints = new StoryCheckpointStore(() => clock.getTime(), storage);
  const reopenedSchedule = new ScheduleStore(storage, { now: () => clock });
  assert.equal((await reopenedSchedule.list())[0]!.lastNotifiedDigest, notifiedDigest);
  const reopenedNotifications: ScheduleNotification[] = [];
  await new ScheduleScheduler({ store: reopenedSchedule, notify: n => { reopenedNotifications.push(n); }, now: () => clock }).tick();
  assert.equal(reopenedNotifications.length, 0, "restart must not repeat an unchanged schedule digest");
  assert.equal((await reopenedSchedule.scan(clock)).catchUp.length, 0);

  assert.equal(checkpoints.peek("story-pending")?.status, "pending");
  assert.equal(checkpoints.peek("story-unknown")?.status, "unknown");
  assert.equal(checkpoints.resolveOperation("story-pending", pendingOp, { query: "留白", notice: "已核对" }), true);
  const cancelledOp = checkpoints.beginOperation("story-cancel");
  assert.equal(checkpoints.cancelOperation("story-cancel", cancelledOp.opId), true);
  assert.equal(checkpoints.resolveOperation("story-cancel", cancelledOp, { notice: "迟到结果" }), false);
  assert.equal(checkpoints.peek("story-cancel")?.notice, undefined);
  assert.equal(checkpoints.peek(`handoff:default:${doc.id}:x-en`)?.status, "done");
  assert.equal((await loadBilingualDocument(dataDir, doc.id))?.xhs.revision, 1);

  const workHandler = workHandlers({ dataDir, storage, checkpoints, vault: { getSecret: () => null } } as unknown as DesktopIpcDependencies)["studio:works"]!;
  const listedWork = await workHandler({ op: "list" });
  assert.ok(listedWork.ok, JSON.stringify(listedWork));
  const rows = listedWork.data as Array<{ id: string; title: string; count: number }>;
  assert.equal(rows.some(row => row.id === workId && row.title === "雨雾作品"), true);
  const copyRead = await workHandler({ op: "read", id: workId, part: "copy" });
  assert.ok(copyRead.ok, JSON.stringify(copyRead));
  assert.deepEqual(copyRead.data, {
    text: "雨停后找侧光，蹲低拍倒影，擦干镜头再拍。", notice: "授权文件夹《素材库》 · 湖面.txt",
  });
  const pageRead = await workHandler({ op: "read", id: workId, page: 1 });
  assert.ok(pageRead.ok, JSON.stringify(pageRead));
  assert.equal((pageRead.data as { image: string }).image, "data:image/png;base64," + page.toString("base64"));

  const restartCalls: string[] = [];
  const restartAlerts: DelegateAlert[] = [];
  const restarted = new BackgroundDelegateService({
    storage, checkpoints, accountId: async () => "acct-u05", now: () => clock,
    notify: alert => { restartAlerts.push(alert); },
    runner: async ({ step }) => {
      restartCalls.push(step);
      return step === "research" ? researchResult : { candidateTitle: "重启候选", candidateSummary: "重启摘要" };
    },
  });
  await restarted.resumeOnLaunch();
  await restarted.waitForIdle();
  assert.deepEqual(restartCalls, [], "completed or revoked delegates must not rerun on launch");
  assert.equal(restartAlerts.length, 0);
  await restarted.resume(stalledDelegate.id);
  await restarted.waitForIdle();
  assert.deepEqual(restartCalls, ["draft"], "restart resumes only the unfinished step");
  const finished = (await restarted.list()).find(row => row.id === stalledDelegate.id);
  assert.equal(finished?.status, "completed");
  assert.equal(finished?.candidateTitle, "重启候选");
  assert.equal(restartAlerts.length, 1);
  await restarted.resume(stalledDelegate.id);
  await restarted.waitForIdle();
  assert.equal(restartAlerts.length, 1);
  assert.equal(fetchMock.mock.callCount(), 0);
});
