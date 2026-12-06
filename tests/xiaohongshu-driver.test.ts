import assert from "node:assert/strict";
import test from "node:test";
import {
  XHS_PROFILE_URL,
  XHS_STATS_URL,
  buildXhsPublishDraftScript,
  buildXhsSnapshot,
  buildXhsSnapshotScript,
  parseXhsProfile,
  parseXhsStats,
} from "../apps/desktop/src/adapters/xiaohongshu-driver.ts";

test("parseXhsProfile maps name and fans_count", () => {
  assert.deepEqual(
    parseXhsProfile({ data: { name: "小红书创作号", fans_count: 12345 } }),
    { accountName: "小红书创作号", followers: 12345 },
  );
  assert.deepEqual(parseXhsProfile({}), { accountName: "", followers: 0 });
});

test("parseXhsStats maps seven-day metrics with compat fields", () => {
  assert.deepEqual(
    parseXhsStats({
      data: { seven: { view_count: 800, like_count: 30, collect_count: 12 } },
    }),
    { viewsLast7d: 800, likes: 30, collects: 12 },
  );
  assert.deepEqual(parseXhsStats({ data: {} }), {
    viewsLast7d: 0,
    likes: 0,
    collects: 0,
  });
});

test("buildXhsSnapshot produces a platform snapshot", () => {
  const snapshot = buildXhsSnapshot(
    { accountName: "小红书创作号", followers: 12345 },
    { viewsLast7d: 800, likes: 30, collects: 12 },
    "xiaohongshu",
    "2026-12-06T00:00:00.000Z",
  );
  assert.deepEqual(snapshot, {
    platform: "xiaohongshu",
    accountName: "小红书创作号",
    followers: 12345,
    viewsLast7d: 800,
    syncedAt: "2026-12-06T00:00:00.000Z",
  });
});

test("buildXhsSnapshotScript fetches the documented endpoints", () => {
  const script = buildXhsSnapshotScript();
  assert.ok(script.includes(XHS_PROFILE_URL));
  assert.ok(script.includes(XHS_STATS_URL));
  assert.match(script, /credentials: "include"/);
});

test("buildXhsPublishDraftScript fills title/body and saves a draft without publishing", () => {
  const script = buildXhsPublishDraftScript({ title: "标题", body: "正文" });
  assert.match(script, /\[contenteditable="true"\]\[placeholder\*="标题"\]/);
  assert.match(script, /input\[placeholder\*="标题"\]/);
  assert.match(script, /input\[maxlength="20"\]/);
  assert.match(script, /\.tiptap\.ProseMirror/);
  assert.match(script, /_onSaveDraft/);
  assert.match(script, /_onSave/);
  assert.match(script, /_onDraft/);
  assert.match(script, /暂存离开/);
  assert.match(script, /存草稿/);
  assert.equal(script.includes("发布"), false);
});
