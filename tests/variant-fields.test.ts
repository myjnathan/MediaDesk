import assert from "node:assert/strict";
import test from "node:test";
import { ChannelVariantStore } from "../packages/core/src/studio/channel-variants.ts";

import { MemoryStorageDriver } from "../packages/core/src/storage/storage-driver.ts";

test("only title or only body override; inherited field follows master", async () => {
  const store = new ChannelVariantStore({ storage: new MemoryStorageDriver() });
  const base = { draftId: "d1", platform: "xiaohongshu" as const, title: "改标题", body: "改正文" };
  await store.save({ ...base, inheritTitle: false, inheritBody: true });
  let r = await store.resolve("d1", "xiaohongshu", "主标题", "主正文");
  assert.equal(r.title, "改标题");
  assert.equal(r.markdown, "主正文");
  await store.save({ ...base, inheritTitle: true, inheritBody: false });
  r = await store.resolve("d1", "xiaohongshu", "主标题", "主正文");
  assert.equal(r.title, "主标题");
  assert.equal(r.markdown, "改正文");
});
test("empty strings override both fields", async () => {
  const store = new ChannelVariantStore({ storage: new MemoryStorageDriver() });
  await store.save({ draftId: "d2", platform: "xiaohongshu", title: "", body: "", inheritTitle: false, inheritBody: false });
  const r = await store.resolve("d2", "xiaohongshu", "主标题", "主正文");
  assert.equal(r.title, "");
  assert.equal(r.markdown, "");
});
test("legacy variants without flags override both; inherit flags restore", async () => {
  const store = new ChannelVariantStore({ storage: new MemoryStorageDriver() });
  await store.save({ draftId: "d3", platform: "xiaohongshu", title: "旧标题", body: "旧正文" });
  let r = await store.resolve("d3", "xiaohongshu", "主标题", "主正文");
  assert.equal(r.title, "旧标题");
  assert.equal(r.markdown, "旧正文");
  await store.save({ draftId: "d3", platform: "xiaohongshu", title: "旧标题", body: "旧正文", inheritTitle: true, inheritBody: true });
  r = await store.resolve("d3", "xiaohongshu", "新主标题", "新主正文");
  assert.equal(r.title, "新主标题");
  assert.equal(r.markdown, "新主正文");
});
test("platforms are isolated", async () => {
  const store = new ChannelVariantStore({ storage: new MemoryStorageDriver() });
  await store.save({ draftId: "d4", platform: "xiaohongshu", title: "小红书", body: "小红书正文" });
  await store.save({ draftId: "d4", platform: "wechat-mp", title: "微信", body: "微信正文" });
  assert.equal((await store.resolve("d4", "xiaohongshu", "主标题", "主正文")).title, "小红书");
  assert.equal((await store.resolve("d4", "wechat-mp", "主标题", "主正文")).title, "微信");
});
test("inherit flags survive restart on the same memory storage", async () => {
  const storage = new MemoryStorageDriver();
  const first = new ChannelVariantStore({ storage });
  await first.save({ draftId: "d5", platform: "xiaohongshu", title: "固定标题", body: "固定正文", inheritTitle: true, inheritBody: false });
  const second = new ChannelVariantStore({ storage });
  const r = await second.resolve("d5", "xiaohongshu", "新主标题", "新主正文");
  assert.equal(r.title, "新主标题");
  assert.equal(r.markdown, "固定正文");
});
