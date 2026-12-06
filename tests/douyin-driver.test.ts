import assert from "node:assert/strict";
import test from "node:test";
import {
  DOUYIN_ITEM_LIST_URL,
  DOUYIN_PROFILE_URL,
  DOUYIN_ITEM_LIMIT,
  buildDouyinDraftScript,
  buildDouyinSnapshot,
  buildDouyinSnapshotScript,
  parseDouyinItemList,
  parseDouyinProfile,
} from "../apps/desktop/src/adapters/douyin-driver.ts";

test("parseDouyinProfile maps user_info nickname and follower_count", () => {
  assert.deepEqual(
    parseDouyinProfile({
      user_info: { nickname: "抖音创作号", follower_count: 9876 },
    }),
    { accountName: "抖音创作号", followers: 9876 },
  );
  assert.deepEqual(parseDouyinProfile({}), { accountName: "", followers: 0 });
});

test("parseDouyinItemList sums play_count across at most 50 items", () => {
  const items = Array.from({ length: 60 }, (_, index) => ({
    metrics: { play_count: index + 1 },
  }));
  const stats = parseDouyinItemList({ item_list: items });
  let expected = 0;
  for (let index = 0; index < DOUYIN_ITEM_LIMIT; index += 1) expected += index + 1;
  assert.equal(stats.viewsLast7d, expected);
  assert.deepEqual(parseDouyinItemList({ items: [{ metrics: { play_count: 5 } }] }), {
    viewsLast7d: 5,
  });
  assert.deepEqual(parseDouyinItemList({}), { viewsLast7d: 0 });
});

test("buildDouyinSnapshot produces a platform snapshot", () => {
  const snapshot = buildDouyinSnapshot(
    { accountName: "抖音创作号", followers: 9876 },
    { viewsLast7d: 500 },
    "douyin",
    "2026-12-06T00:00:00.000Z",
  );
  assert.deepEqual(snapshot, {
    platform: "douyin",
    accountName: "抖音创作号",
    followers: 9876,
    viewsLast7d: 500,
    syncedAt: "2026-12-06T00:00:00.000Z",
  });
});

test("buildDouyinSnapshotScript fetches the documented endpoints", () => {
  const script = buildDouyinSnapshotScript();
  assert.ok(script.includes(DOUYIN_PROFILE_URL));
  assert.ok(script.includes(DOUYIN_ITEM_LIST_URL));
  assert.match(script, /credentials: "include"/);
});

test("buildDouyinDraftScript fills title/body and saves a draft without publishing", () => {
  const script = buildDouyinDraftScript({ title: "标题", body: "正文" });
  assert.match(script, /input\[placeholder\*="填写作品标题"\]/);
  assert.match(script, /contenteditable/);
  assert.match(script, /暂存离开/);
  assert.match(script, /creation_id|__DOUYIN_CREATION_ID__/);
  assert.equal(script.includes("发布"), false);
});
