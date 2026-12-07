import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { AdapterParseError } from "../apps/desktop/src/adapters/base-adapter.ts";
import { getPlatformAdapter } from "../apps/desktop/src/adapters/index.ts";
import {
  LIVE_ENDPOINTS,
  buildMetricsRequest,
  parseLiveMetrics,
} from "../apps/desktop/src/adapters/live-metrics.ts";
import {
  LIVE_DRAFT_ENDPOINTS,
  LIVE_DRAFT_PLATFORMS,
  DraftUnsupportedError,
  buildDraftRequest,
  createLiveDraftTransport,
} from "../apps/desktop/src/adapters/draft-push.ts";
import {
  HumanActionRequiredError,
  SessionExpiredError,
  SessionNotReadyError,
} from "../apps/desktop/src/adapters/session-protocol.ts";
import type { PlatformId } from "../apps/desktop/src/adapters/platforms.ts";
import type { SessionContext } from "../apps/desktop/src/adapters/session-protocol.ts";

const REPO_ROOT = fileURLToPath(new URL("..", import.meta.url));
const LIVE_FIXTURES = path.join(REPO_ROOT, "tests/fixtures/adapters/live");
const CAPTURED_AT = "2026-12-06T00:00:00.000Z";

function liveFixture(platform: string): string {
  return fs.readFileSync(path.join(LIVE_FIXTURES, `${platform}.json`), "utf8");
}

function sessionFor(
  platform: PlatformId,
  overrides: Partial<SessionContext> = {},
): SessionContext {
  return {
    platform,
    partition: `persist:mediadesk-${platform}`,
    cookieHeader: "sessionid=live-secret",
    userAgent: "LiveAgent/1.0",
    capturedAt: CAPTURED_AT,
    ...(platform === "x"
      ? {
          csrfToken: "csrf-token",
          bearerToken: "bearer-token",
          draftEndpoint: "https://verified.example/x/draft",
        }
      : {}),
    ...(["wechat-channels", "sspai", "woshipm", "uisdc"].includes(platform)
      ? { draftEndpoint: `https://verified.example/${platform}/draft` }
      : {}),
    ...overrides,
  };
}

function headersOf(init: RequestInit): Record<string, string> {
  return init.headers as Record<string, string>;
}

// --- Task 6/7: live metrics requests and parsing -----------------------------

test("buildMetricsRequest injects session cookie/UA, X tokens, and the WeChat URL token", () => {
  for (const platform of ["douyin", "xiaohongshu", "wechat-mp"] as const) {
    const request = buildMetricsRequest(platform, sessionFor(platform));
    assert.equal(request.init.method, "GET");
    assert.deepEqual(headersOf(request.init), {
      Cookie: "sessionid=live-secret",
      "User-Agent": "LiveAgent/1.0",
    });
  }
  assert.equal(
    buildMetricsRequest("douyin", sessionFor("douyin")).url,
    LIVE_ENDPOINTS.douyin.url,
  );

  const x = buildMetricsRequest("x", sessionFor("x"));
  const xHeaders = headersOf(x.init);
  assert.equal(xHeaders.Cookie, "sessionid=live-secret");
  assert.equal(xHeaders["User-Agent"], "LiveAgent/1.0");
  assert.equal(xHeaders["X-CSRF-Token"], "csrf-token");
  assert.equal(xHeaders.Authorization, "Bearer bearer-token");

  const wechat = buildMetricsRequest("wechat-mp", sessionFor("wechat-mp", { urlToken: "url-token" }));
  assert.ok(wechat.url.endsWith("?token=url-token"));
});

test("parseLiveMetrics maps every live fixture to the expected snapshot", () => {
  const expected = {
    x: { accountName: "<account>", followers: 12345, viewsLast7d: 67890 },
    douyin: { accountName: "<account>", followers: 2233, viewsLast7d: 99887 },
    xiaohongshu: { accountName: "<account>", followers: 4455, viewsLast7d: 123456 },
    "wechat-mp": { accountName: "测试公众号", followers: 5566, viewsLast7d: 778899 },
    "wechat-channels": { accountName: "视频号创作者", followers: 9900, viewsLast7d: 120000 },
    sspai: { accountName: "少数派作者", followers: 5600, viewsLast7d: 23000 },
    woshipm: { accountName: "产品经理", followers: 3400, viewsLast7d: 41000 },
    uisdc: { accountName: "优设设计师", followers: 2700, viewsLast7d: 18000 },
  } as const;

  for (const platform of LIVE_DRAFT_PLATFORMS) {
    const contentType = platform === "wechat-mp" ? "text/html; charset=utf-8" : "application/json";
    const snapshot = parseLiveMetrics(platform, liveFixture(platform), contentType, CAPTURED_AT);
    assert.deepEqual(snapshot, {
      platform,
      ...expected[platform],
      syncedAt: CAPTURED_AT,
    });
  }
});

test("parseLiveMetrics rejects bad JSON and incomplete WeChat HTML without partial snapshots", () => {
  assert.throws(
    () => parseLiveMetrics("douyin", "{not-json", "application/json", CAPTURED_AT),
    (error: unknown) =>
      error instanceof AdapterParseError && error.fieldPath === "$",
  );

  const brokenWechat = `<div id="nick_name">公众号</div><span id="total_followers">1</span>`;
  assert.throws(
    () => parseLiveMetrics("wechat-mp", brokenWechat, "text/html", CAPTURED_AT),
    (error: unknown) =>
      error instanceof AdapterParseError && error.fieldPath === "stat.weekly_reads",
  );
});

test("adapter fetchMetrics forwards caller UA/headers and maps session failures", async () => {
  const adapter = getPlatformAdapter("douyin");
  let seen: Headers | undefined;
  await adapter.fetchMetrics("sessionid=abc", {
    userAgent: "CallerUA/2.0",
    headers: { "X-CSRF-Token": "csrf-xyz" },
    now: () => new Date(CAPTURED_AT),
    fetchImpl: async (_url, init) => {
      seen = new Headers(init?.headers);
      return new Response(liveFixture("douyin"), { status: 200 });
    },
  });
  assert.equal(seen!.get("cookie"), "sessionid=abc");
  assert.equal(seen!.get("user-agent"), "CallerUA/2.0");
  assert.equal(seen!.get("x-csrf-token"), "csrf-xyz");

  for (const status of [401, 403]) {
    await assert.rejects(
      adapter.fetchMetrics("sessionid=leaky-secret", {
        fetchImpl: async () => new Response("", { status }),
      }),
      (error: unknown) => {
        assert.ok(error instanceof SessionExpiredError);
        assert.ok(!error.message.includes("leaky-secret"));
        return true;
      },
    );
  }

  await assert.rejects(
    adapter.fetchMetrics("sessionid=leaky-secret", {
      fetchImpl: async () => new Response("请输入验证码完成人机验证", { status: 200 }),
    }),
    (error: unknown) => {
      assert.ok(error instanceof HumanActionRequiredError);
      assert.equal(error.kind, "captcha");
      assert.ok(!error.message.includes("leaky-secret"));
      return true;
    },
  );
});

// --- Task 8: multi-platform live draft transport ----------------------------

test("createLiveDraftTransport pushes drafts-only requests for every live platform", async () => {
  const calls: Array<{ url: string; init: RequestInit }> = [];
  const transport = createLiveDraftTransport({
    getSession: async (platform) => sessionFor(platform),
    fetchImpl: async (url, init) => {
      calls.push({ url: String(url), init: init ?? {} });
      return new Response(JSON.stringify({ remoteDraftId: "remote-draft-1", url: "https://d.example/1" }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    },
  });

  for (const platform of LIVE_DRAFT_PLATFORMS) {
    const result = await transport.pushToDraftBox({
      platform,
      draftId: `draft-${platform}`,
      title: "标题",
      markdown: "# 正文\n\n内容",
    });
    assert.equal(result.remoteDraftId, "remote-draft-1");
    assert.equal(result.url, "https://d.example/1");
  }

  assert.equal(calls.length, LIVE_DRAFT_PLATFORMS.length);
  for (const call of calls) {
    assert.equal(call.init.method, "POST");
    const body = JSON.parse(String(call.init.body)) as Record<string, unknown>;
    assert.equal(body.title, "标题");
    assert.equal(body.content, "# 正文\n\n内容");
    assert.equal("publish" in body, false);
    assert.equal("autoPublish" in body, false);
  }

  const xCall = calls[LIVE_DRAFT_PLATFORMS.indexOf("x")]!;
  const xHeaders = new Headers(xCall.init.headers);
  assert.equal(xHeaders.get("x-csrf-token"), "csrf-token");
  assert.equal(xHeaders.get("authorization"), "Bearer bearer-token");
  assert.equal(xCall.url, "https://verified.example/x/draft");
});

test("buildDraftRequest refuses X drafts without runtime tokens instead of guessing", () => {
  const { csrfToken: _csrf, bearerToken: _bearer, ...withoutTokens } = sessionFor("x");
  assert.throws(
    () => buildDraftRequest("x", { ...withoutTokens, platform: "x" }, {
      platform: "x",
      draftId: "d1",
      title: "标题",
      markdown: "# 正文",
    }),
    (error: unknown) => error instanceof DraftUnsupportedError,
  );
  assert.throws(
    () => buildDraftRequest("x", sessionFor("x", { bearerToken: undefined }), {
      platform: "x",
      draftId: "d1",
      title: "标题",
      markdown: "# 正文",
    }),
    (error: unknown) =>
      error instanceof DraftUnsupportedError && !error.message.includes("csrf-token"),
  );

  assert.equal("x" in LIVE_DRAFT_ENDPOINTS, false);
  const { draftEndpoint: _endpoint, ...withoutEndpoint } = sessionFor("x");
  assert.throws(
    () => buildDraftRequest("x", { ...withoutEndpoint, platform: "x" }, {
      platform: "x",
      draftId: "d1",
      title: "标题",
      markdown: "# 正文",
    }),
    (error: unknown) =>
      error instanceof DraftUnsupportedError &&
      error.reason === "missing verified draft endpoint" &&
      !error.message.includes("csrf-token"),
  );
});

test("createLiveDraftTransport rejects unknown platforms and maps HTTP/session failures", async () => {
  const transport = createLiveDraftTransport({
    getSession: async (platform) => sessionFor(platform),
    fetchImpl: async () => {
      throw new Error("must not fetch unsupported platforms");
    },
  });
  await assert.rejects(
    transport.pushToDraftBox({
      platform: "weibo" as never,
      draftId: "d1",
      title: "t",
      markdown: "m",
    }),
    (error: unknown) => error instanceof DraftUnsupportedError,
  );

  const expired = createLiveDraftTransport({
    getSession: async (platform) => sessionFor(platform),
    fetchImpl: async () => new Response("", { status: 403 }),
  });
  await assert.rejects(
    expired.pushToDraftBox({ platform: "douyin", draftId: "d1", title: "t", markdown: "m" }),
    (error: unknown) => {
      assert.ok(error instanceof SessionExpiredError);
      assert.ok(!error.message.includes("live-secret"));
      return true;
    },
  );

  const failing = createLiveDraftTransport({
    getSession: async (platform) => sessionFor(platform),
    fetchImpl: async () => new Response("server exploded", { status: 500 }),
  });
  await assert.rejects(
    failing.pushToDraftBox({ platform: "xiaohongshu", draftId: "d1", title: "t", markdown: "m" }),
    (error: unknown) => {
      assert.ok(error instanceof DraftUnsupportedError);
      assert.ok(!error.message.includes("server exploded"));
      return true;
    },
  );

  const notReady = createLiveDraftTransport({
    getSession: async () => {
      throw new SessionNotReadyError("douyin");
    },
    fetchImpl: async () => new Response("", { status: 200 }),
  });
  await assert.rejects(
    notReady.pushToDraftBox({ platform: "douyin", draftId: "d1", title: "t", markdown: "m" }),
    (error: unknown) => error instanceof SessionNotReadyError,
  );
});
