import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test, {type TestContext} from "node:test";
import {saveXhsDraft} from "../apps/desktop/src/main/xhs-draft.ts";
import type {SessionWindow} from "../apps/desktop/src/main/session-types.ts";

const ORIGIN = "https://creator.xiaohongshu.com";
const SAFE_MESSAGE = /^(请|已|未|账号|素材|无法|没有|交接|版本)/;

async function expectFailure(run: () => Promise<unknown>) {
  let error: unknown;
  try {
    await run();
  } catch (caught) {
    error = caught;
  }
  assert.ok(error instanceof Error, "expected the operation to be rejected");
  assert.match(error.message, SAFE_MESSAGE);
  assert.ok(error.message.length <= 240);
  assert.equal(/[\\/]/.test(error.message), false);
  return error.message;
}
const ACCOUNT = "acct-a";
const TITLE = "雨天手机摄影";
const TEXT = "第一行文案\n第二行文案\n第三行文案\n第四行文案";
const VERSION = "v2";
const PAGES = ["封面", "第二页", "第三页", "第四页"].map((label) => Buffer.from(`png:${label}`));

type WorkInput = Parameters<typeof saveXhsDraft>[2];
type Format = Parameters<typeof saveXhsDraft>[3];
type Readback = {
  accountId?: string | null;
  version?: string | null;
  title?: string | null;
  body?: string | null;
  media?: Array<{index?: number; sha256?: string; size?: number; name?: string}> | null;
};

const sha = (value: string | Buffer) => createHash("sha256").update(value).digest("hex");
const clean = (value: string) => value.replace(/\s+/g, "");

function work(overrides: Partial<WorkInput> = {}): WorkInput {
  return {
    title: TITLE,
    text: TEXT,
    version: VERSION,
    media: PAGES,
    seconds: 3,
    totalSeconds: 12,
    segments: [],
    pageDurations: [3, 3, 3, 3],
    destination: "",
    reused: false,
    video: undefined,
    ...overrides,
  } as unknown as WorkInput;
}

function fullReadback(account = ACCOUNT, w = work()): Readback {
  return {
    accountId: sha(`id:${account}`),
    version: w.version,
    title: w.title,
    body: w.text,
    media: w.media.map((bytes, index) => {
      const buffer = Buffer.from(bytes);
      return {index, sha256: sha(buffer), size: buffer.length, name: `${index + 1}.png`};
    }),
  };
}

function journalName(account: string, w: WorkInput, format: Format) {
  const user = sha(`id:${account}`);
  return `.xhs-${sha([user, w.version, format].join("|"))}.json`;
}

interface Page {
  account: string;
  readback: Readback | null;
  ready: string;
}

function simulatedWindow(page: Page) {
  const stats = {uploads: 0, saves: 0, queries: 0, opened: [] as string[]};
  let url = `${ORIGIN}/publish/publish?from=menu_left&target=image`;
  const win: SessionWindow = {
    isDestroyed: () => false,
    currentUrl: () => url,
    pageTitle: () => "小红书创作服务平台",
    readPageText: async () => "",
    async loadURL(next: string) {
      url = next;
      stats.opened.push(next);
    },
    show() {},
    focus() {},
    close() {},
    on() {},
    async evaluate(script: string): Promise<unknown> {
      if (script.includes("personal_info")) return `id:${page.account}`;
      if (script.includes("data-xhs-draft-readback")) {
        stats.queries += 1;
        return page.readback;
      }
      if (script.includes("未找到草稿箱入口")) {
        const match = script.match(/clean\(("(?:\\.|[^"\\])*")\)/);
        const title = match ? (JSON.parse(match[1]) as string) : null;
        return Boolean(page.readback && title && clean(String(page.readback.title ?? "")) === clean(title));
      }
      if (script.includes("DataTransfer")) {
        stats.uploads += 1;
        return true;
      }
      if (script.includes("insertText")) return true;
      if (script.includes("document.body.innerText") && script.includes("草稿存储于")) {
        return Boolean(page.readback);
      }
      if (script.includes("暂存离开") && script.includes("requested")) {
        stats.saves += 1;
        return "requested";
      }
      if (script.includes("box?clean(box.textContent)")) return page.ready;
      throw new Error(`unexpected script: ${script.slice(0, 80)}`);
    },
  };
  return {win, stats};
}

async function tempDir(t: TestContext, prefix: string) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), prefix));
  t.after(() => fs.rm(dir, {recursive: true, force: true}));
  return dir;
}

async function setup(
  t: TestContext,
  page: Page,
  options: {prior?: boolean; w?: WorkInput; format?: Format} = {},
) {
  const w = options.w ?? work();
  const format = options.format ?? "images";
  const folder = await tempDir(t, "xhs-draft-verify-");
  const journal = path.join(folder, journalName(page.account, w, format));
  if (options.prior !== false) {
    await fs.writeFile(journal, JSON.stringify({state: "saving", version: w.version, format, at: "t0"}), {flag: "wx"});
  }
  const {win, stats} = simulatedWindow(page);
  const state = async () => JSON.parse(await fs.readFile(journal, "utf8")).state as string;
  const run = () => saveXhsDraft(async () => win, folder, w, format);
  return {folder, journal, win, stats, state, run};
}

test("restart with only a title readback stays pending and never verifies", async t => {
  const w = work();
  const s = await setup(t, {account: ACCOUNT, readback: {title: w.title}, ready: "草稿箱(1)"});
  await expectFailure(s.run);
  assert.equal(await s.state(), "pending");
  assert.equal(s.stats.uploads, 0);
  assert.equal(s.stats.saves, 0);
});

test("restart rejects same-title draft with missing media as pending", async t => {
  const w = work();
  const full = fullReadback();
  const s = await setup(t, {account: ACCOUNT, readback: {...full, media: null}, ready: "草稿箱(1)"});
  await expectFailure(s.run);
  assert.equal(await s.state(), "pending");
  assert.equal(s.stats.uploads, 0);
});

test("restart rejects reordered media even when title matches", async t => {
  const full = fullReadback();
  const reordered = {...full, media: [...(full.media ?? [])].reverse()};
  const s = await setup(t, {account: ACCOUNT, readback: reordered, ready: "草稿箱(1)"});
  await expectFailure(s.run);
  assert.notEqual(await s.state(), "verified");
  assert.equal(s.stats.uploads, 0);
  assert.equal(s.stats.saves, 0);
});

test("restart rejects altered body even when title matches", async t => {
  const full = fullReadback();
  const s = await setup(t, {account: ACCOUNT, readback: {...full, body: "被改过的正文"}, ready: "草稿箱(1)"});
  await expectFailure(s.run);
  assert.notEqual(await s.state(), "verified");
  assert.equal(s.stats.uploads, 0);
});

test("restart rejects stale version even when title and media match", async t => {
  const full = fullReadback();
  const s = await setup(t, {account: ACCOUNT, readback: {...full, version: "v1"}, ready: "草稿箱(1)"});
  await expectFailure(s.run);
  assert.notEqual(await s.state(), "verified");
});

test("restart rejects wrong account even when title and media match", async t => {
  const full = fullReadback();
  const s = await setup(t, {account: ACCOUNT, readback: {...full, accountId: sha("id:acct-b")}, ready: "草稿箱(1)"});
  await expectFailure(s.run);
  assert.notEqual(await s.state(), "verified");
});

test("restart with complete matching readback verifies without re-upload or save click", async t => {
  const s = await setup(t, {account: ACCOUNT, readback: fullReadback(), ready: "草稿箱(1)"});
  const result = await s.run();
  assert.match(result, /草稿/);
  assert.equal(await s.state(), "verified");
  assert.equal(s.stats.uploads, 0);
  assert.equal(s.stats.saves, 0);
  assert.equal(s.stats.queries, 1);
});

test("restart pending keeps another verified target journal untouched", async t => {
  const w = work();
  const page: Page = {account: ACCOUNT, readback: {title: w.title}, ready: "草稿箱(1)"};
  const s = await setup(t, page);
  const other = path.join(s.folder, journalName(ACCOUNT, work({version: "v3"}), "video"));
  await fs.writeFile(other, JSON.stringify({state: "verified", version: "v3", format: "video", at: "t0"}), {flag: "wx"});
  await expectFailure(s.run);
  assert.equal(await s.state(), "pending");
  assert.deepEqual(JSON.parse(await fs.readFile(other, "utf8")), {
    state: "verified", version: "v3", format: "video", at: "t0",
  });
  assert.equal(s.stats.uploads, 0);
});

test("fresh upload with complete matching readback verifies once", async t => {
  const s = await setup(t, {account: ACCOUNT, readback: fullReadback(), ready: "草稿箱(0)"}, {prior: false});
  const result = await s.run();
  assert.match(result, /草稿/);
  assert.equal(await s.state(), "verified");
  assert.equal(s.stats.uploads, 1);
  assert.equal(s.stats.saves, 1);
  assert.equal(s.stats.queries, 1);
});

test("post-save title-only readback stays pending instead of verified", async t => {
  const w = work();
  const s = await setup(t, {account: ACCOUNT, readback: {title: w.title}, ready: "草稿箱(0)"}, {prior: false});
  await expectFailure(s.run);
  assert.equal(await s.state(), "pending");
  assert.equal(s.stats.uploads, 1);
  assert.equal(s.stats.saves, 1);
});

test("post-save altered body is rejected instead of verified", async t => {
  const full = fullReadback();
  const s = await setup(t, {account: ACCOUNT, readback: {...full, body: "被改过的正文"}, ready: "草稿箱(0)"}, {prior: false});
  await expectFailure(s.run);
  assert.notEqual(await s.state(), "verified");
  assert.equal(s.stats.uploads, 1);
  assert.equal(s.stats.saves, 1);
});
