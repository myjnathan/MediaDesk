import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import {
  ADAPTER_USER_AGENT,
  AdapterHttpError,
  AdapterInputError,
  AdapterParseError,
  BasePlatformAdapter,
} from "../apps/desktop/src/adapters/base-adapter.ts";
import { DouyinAdapter } from "../apps/desktop/src/adapters/douyin.ts";
import { XiaohongshuAdapter } from "../apps/desktop/src/adapters/xiaohongshu.ts";
import { WechatMpAdapter } from "../apps/desktop/src/adapters/wechat-mp.ts";
import { WechatChannelsAdapter } from "../apps/desktop/src/adapters/wechat-channels.ts";
import { WoshipmAdapter } from "../apps/desktop/src/adapters/woshipm.ts";
import { SspaiAdapter } from "../apps/desktop/src/adapters/sspai.ts";
import { UisdcAdapter } from "../apps/desktop/src/adapters/uisdc.ts";
import { XAdapter } from "../apps/desktop/src/adapters/x.ts";
import { PLATFORM_ADAPTERS, getPlatformAdapter } from "../apps/desktop/src/adapters/index.ts";
import { SUPPORTED_PLATFORMS } from "../apps/desktop/src/adapters/platforms.ts";

const fixturesDir = path.join(path.dirname(fileURLToPath(import.meta.url)), "fixtures", "adapters");

function fixture(platform: string): string {
  return readFileSync(path.join(fixturesDir, `${platform}.json`), "utf8");
}

const CAPTURED_AT = "2026-12-06T08:00:00.000Z";

test("douyin adapter parses fixture deterministically", () => {
  const adapter = new DouyinAdapter();
  const raw = fixture("douyin");
  const first = adapter.parseFixture(raw, CAPTURED_AT);
  const second = adapter.parseFixture(raw, CAPTURED_AT);
  assert.deepEqual(first, second);
  assert.deepEqual(first, {
    platform: "douyin",
    accountName: "豆豆创作者",
    followers: 158000,
    viewsLast7d: 2400000,
    syncedAt: CAPTURED_AT,
  });
});

test("base adapter exposes secure login window metadata", () => {
  const adapter = new DouyinAdapter();
  assert.ok(adapter instanceof BasePlatformAdapter);
  const meta = adapter.getLoginWindowMetadata();
  assert.equal(meta.platform, "douyin");
  assert.equal(meta.partition, "persist:creatorhub-douyin");
  assert.ok(meta.url.startsWith("https:"));
  assert.equal(meta.userAgent, ADAPTER_USER_AGENT);
  assert.ok(meta.cookieDomains.every((domain) => domain.startsWith(".")));
  assert.equal(meta.window.webPreferences.partition, meta.partition);
  assert.equal(meta.window.webPreferences.nodeIntegration, false);
  assert.equal(meta.window.webPreferences.contextIsolation, true);
  assert.equal(meta.window.webPreferences.sandbox, true);
  assert.equal(meta.window.show, false);
});

test("parse failures raise AdapterParseError without leaking raw fixture", () => {
  const adapter = new DouyinAdapter();
  const invalidFixtures = [
    "{not json",
    JSON.stringify({ user: { nickname: "x" }, stats: { follower_count: -1 }, metrics: { play_count_7d: 1 } }),
    JSON.stringify({ user: { nickname: "" }, stats: { follower_count: 1 }, metrics: { play_count_7d: 1 } }),
    JSON.stringify({ user: { nickname: "x" }, stats: { follower_count: 1.5 }, metrics: { play_count_7d: 1 } }),
    JSON.stringify({ user: { nickname: "x" }, stats: { follower_count: 1 }, metrics: {} }),
  ];
  for (const raw of invalidFixtures) {
    assert.throws(() => adapter.parseFixture(raw, CAPTURED_AT), AdapterParseError);
  }
  assert.throws(() => adapter.parseFixture(fixture("douyin"), "not-a-date"), AdapterParseError);

  const leaked = "session-cookie-secret-value";
  try {
    adapter.parseFixture(`{"leak": "${leaked}"`, CAPTURED_AT);
    assert.fail("expected parse failure");
  } catch (error) {
    assert.ok(error instanceof AdapterParseError);
    assert.ok(!error.message.includes(leaked));
  }
});

test("fetchMetrics injects cookie, parses 2xx, and redacts secrets", async () => {
  const adapter = new DouyinAdapter();
  const secret = "session=super-secret-session-value";
  const calls: Array<{ url: string; init: RequestInit }> = [];
  const fakeFetch: typeof fetch = async (input, init) => {
    calls.push({ url: String(input), init: init ?? {} });
    return new Response(fixture("douyin"), { status: 200 });
  };

  const snapshot = await adapter.fetchMetrics(secret, {
    fetchImpl: fakeFetch,
    now: () => new Date(CAPTURED_AT),
  });
  assert.deepEqual(snapshot, {
    platform: "douyin",
    accountName: "豆豆创作者",
    followers: 158000,
    viewsLast7d: 2400000,
    syncedAt: CAPTURED_AT,
  });
  assert.equal(calls.length, 1);
  const headers = new Headers(calls[0].init.headers);
  assert.equal(headers.get("cookie"), secret);
  assert.equal(headers.get("user-agent"), ADAPTER_USER_AGENT);

  const failingFetch: typeof fetch = async () => new Response("upstream boom", { status: 500 });
  await assert.rejects(
    adapter.fetchMetrics(secret, { fetchImpl: failingFetch }),
    (error: unknown) => {
      assert.ok(error instanceof AdapterHttpError);
      assert.equal(error.status, 500);
      assert.ok(!error.message.includes(secret));
      return true;
    },
  );
});

test("fetchMetrics rejects empty cookies with AdapterInputError", async () => {
  const adapter = new DouyinAdapter();
  const fakeFetch: typeof fetch = async () => new Response(fixture("douyin"), { status: 200 });
  await assert.rejects(adapter.fetchMetrics("   ", { fetchImpl: fakeFetch }), AdapterInputError);
  await assert.rejects(adapter.fetchMetrics("", { fetchImpl: fakeFetch }), AdapterInputError);
});

test("xiaohongshu adapter parses fixture deterministically", () => {
  const adapter = new XiaohongshuAdapter();
  const raw = fixture("xiaohongshu");
  const first = adapter.parseFixture(raw, CAPTURED_AT);
  assert.deepEqual(first, adapter.parseFixture(raw, CAPTURED_AT));
  assert.deepEqual(first, {
    platform: "xiaohongshu",
    accountName: "小红书笔记君",
    followers: 89000,
    viewsLast7d: 560000,
    syncedAt: CAPTURED_AT,
  });
});

test("wechat-mp adapter parses fixture deterministically", () => {
  const adapter = new WechatMpAdapter();
  const raw = fixture("wechat-mp");
  const first = adapter.parseFixture(raw, CAPTURED_AT);
  assert.deepEqual(first, adapter.parseFixture(raw, CAPTURED_AT));
  assert.deepEqual(first, {
    platform: "wechat-mp",
    accountName: "公众号大叔",
    followers: 32000,
    viewsLast7d: 41000,
    syncedAt: CAPTURED_AT,
  });
});

test("adapter parse errors carry the originating platform", () => {
  const cases: Array<[BasePlatformAdapter, string]> = [
    [new XiaohongshuAdapter(), "xiaohongshu"],
    [new WechatMpAdapter(), "wechat-mp"],
    [new WechatChannelsAdapter(), "wechat-channels"],
    [new WoshipmAdapter(), "woshipm"],
    [new SspaiAdapter(), "sspai"],
    [new UisdcAdapter(), "uisdc"],
    [new XAdapter(), "x"],
  ];
  for (const [adapter, platform] of cases) {
    assert.throws(
      () => adapter.parseFixture("{}", CAPTURED_AT),
      (error: unknown) => error instanceof AdapterParseError && error.platform === platform,
    );
  }
});

test("wechat-channels adapter parses fixture deterministically", () => {
  const adapter = new WechatChannelsAdapter();
  const raw = fixture("wechat-channels");
  const first = adapter.parseFixture(raw, CAPTURED_AT);
  assert.deepEqual(first, adapter.parseFixture(raw, CAPTURED_AT));
  assert.deepEqual(first, {
    platform: "wechat-channels",
    accountName: "视频号玩家",
    followers: 76000,
    viewsLast7d: 980000,
    syncedAt: CAPTURED_AT,
  });
});

test("woshipm adapter parses fixture deterministically", () => {
  const adapter = new WoshipmAdapter();
  const raw = fixture("woshipm");
  const first = adapter.parseFixture(raw, CAPTURED_AT);
  assert.deepEqual(first, adapter.parseFixture(raw, CAPTURED_AT));
  assert.deepEqual(first, {
    platform: "woshipm",
    accountName: "产品经理老王",
    followers: 12000,
    viewsLast7d: 54000,
    syncedAt: CAPTURED_AT,
  });
});

test("sspai adapter parses fixture deterministically", () => {
  const adapter = new SspaiAdapter();
  const raw = fixture("sspai");
  const first = adapter.parseFixture(raw, CAPTURED_AT);
  assert.deepEqual(first, adapter.parseFixture(raw, CAPTURED_AT));
  assert.deepEqual(first, {
    platform: "sspai",
    accountName: "少数派作者",
    followers: 5600,
    viewsLast7d: 23000,
    syncedAt: CAPTURED_AT,
  });
});

test("uisdc adapter parses fixture deterministically", () => {
  const adapter = new UisdcAdapter();
  const raw = fixture("uisdc");
  const first = adapter.parseFixture(raw, CAPTURED_AT);
  assert.deepEqual(first, adapter.parseFixture(raw, CAPTURED_AT));
  assert.deepEqual(first, {
    platform: "uisdc",
    accountName: "优设设计师",
    followers: 9100,
    viewsLast7d: 47000,
    syncedAt: CAPTURED_AT,
  });
});

test("registry covers exactly the supported platforms", () => {
  const registered = Object.keys(PLATFORM_ADAPTERS).sort();
  const expected = SUPPORTED_PLATFORMS.map((descriptor) => descriptor.id).sort();
  assert.deepEqual(registered, expected);
  for (const descriptor of SUPPORTED_PLATFORMS) {
    const adapter = getPlatformAdapter(descriptor.id);
    assert.ok(adapter instanceof BasePlatformAdapter);
    assert.deepEqual(adapter.descriptor, descriptor);
  }
});

test("login window metadata matrix is secure for every platform", () => {
  for (const descriptor of SUPPORTED_PLATFORMS) {
    const meta = getPlatformAdapter(descriptor.id).getLoginWindowMetadata();
    assert.equal(meta.platform, descriptor.id);
    assert.equal(meta.partition, `persist:creatorhub-${descriptor.id}`);
    assert.ok(meta.url.startsWith("https://"));
    assert.equal(meta.userAgent, ADAPTER_USER_AGENT);
    assert.ok(meta.cookieDomains.length > 0);
    assert.ok(meta.cookieDomains.every((domain) => domain.startsWith(".")));
    assert.equal(meta.window.webPreferences.partition, meta.partition);
    assert.equal(meta.window.webPreferences.nodeIntegration, false);
    assert.equal(meta.window.webPreferences.contextIsolation, true);
    assert.equal(meta.window.webPreferences.sandbox, true);
    assert.equal(meta.window.show, false);
  }
});

test("fetchMetrics works across all platforms with injected fetch and no leaks", async () => {
  const secret = "session=cross-platform-secret-value";
  for (const descriptor of SUPPORTED_PLATFORMS) {
    const adapter = getPlatformAdapter(descriptor.id);
    const fakeFetch: typeof fetch = async (_input, init) => {
      const headers = new Headers(init?.headers);
      assert.equal(headers.get("cookie"), secret);
      assert.equal(headers.get("user-agent"), ADAPTER_USER_AGENT);
      return new Response(fixture(descriptor.id), { status: 200 });
    };
    const snapshot = await adapter.fetchMetrics(secret, {
      fetchImpl: fakeFetch,
      now: () => new Date(CAPTURED_AT),
    });
    assert.equal(snapshot.platform, descriptor.id);
    assert.equal(snapshot.syncedAt, CAPTURED_AT);
  }
});

test("x adapter reads the nested public_metrics follower path", () => {
  const adapter = new XAdapter();
  const raw = fixture("x");
  const first = adapter.parseFixture(raw, CAPTURED_AT);
  assert.deepEqual(first, adapter.parseFixture(raw, CAPTURED_AT));
  assert.deepEqual(first, {
    platform: "x",
    accountName: "X Creator",
    followers: 4400,
    viewsLast7d: 88000,
    syncedAt: CAPTURED_AT,
  });

  const missingNested = JSON.stringify({ data: { name: "X Creator" }, stats: { impressions_7d: 1 } });
  assert.throws(
    () => adapter.parseFixture(missingNested, CAPTURED_AT),
    (error: unknown) =>
      error instanceof AdapterParseError &&
      error.fieldPath === "data.public_metrics.followers_count",
  );
});
