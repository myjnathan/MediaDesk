import assert from "node:assert/strict";
import test from "node:test";
import {
  MediaUploadAssetError,
  MediaUploadUnavailableError,
  createSessionMediaUploader,
  buildMediaUploadRequest,
  parseMediaUploadResponse,
  MEDIA_UPLOAD_ENDPOINTS,
} from "../apps/desktop/src/adapters/media-upload.ts";
import type { SessionContext } from "../apps/desktop/src/adapters/session-protocol.ts";
import {
  HumanActionRequiredError,
  SessionExpiredError,
  SessionNotReadyError,
} from "../apps/desktop/src/adapters/session-protocol.ts";
import type { MediaUploader } from "../packages/core/src/studio/media-rewrite.ts";
import { rewriteMarkdownMedia } from "../packages/core/src/studio/media-rewrite.ts";
import { buildCompliantTweet, buildComposerUrl, X_TWEET_LIMIT } from "../packages/core/src/studio/tweet.ts";

const WECHAT_SESSION: SessionContext = {
  platform: "wechat-mp",
  partition: "persist:mediadesk-wechat-mp",
  cookieHeader: "sessionid=super-secret-cookie",
  userAgent: "MediaDeskTest/1.0",
  urlToken: "url-token-value",
  capturedAt: "2026-12-06T00:00:00.000Z",
};

const XHS_SESSION: SessionContext = {
  platform: "xiaohongshu",
  partition: "persist:mediadesk-xiaohongshu",
  cookieHeader: "web_session=super-secret-cookie",
  userAgent: "MediaDeskTest/1.0",
  capturedAt: "2026-12-06T00:00:00.000Z",
};

const ASSET = {
  bytes: new Uint8Array([1, 2, 3, 4]),
  fileName: "cover.png",
  contentType: "image/png",
};

// --- Task 2: Markdown media rewrite -------------------------------------------

function uploaderReturning(url: string): MediaUploader {
  return {
    upload: async () => ({ url }),
  };
}

test("rewriteMarkdownMedia replaces src while preserving alt and title", async () => {
  const result = await rewriteMarkdownMedia({
    markdown: '# 标题\n\n![封面](local://a.png "配图")\n\n![第二张](./b.jpg)',
    platform: "wechat-mp",
    uploader: uploaderReturning("https://cdn.example.com/a.png"),
  });
  assert.equal(result.rewritten, 2);
  assert.deepEqual(result.warnings, []);
  assert.ok(result.markdown.includes('![封面](https://cdn.example.com/a.png "配图")'));
  assert.ok(result.markdown.includes("![第二张](https://cdn.example.com/a.png)"));
});

test("rewriteMarkdownMedia warns when no uploader is available and keeps the source", async () => {
  const result = await rewriteMarkdownMedia({
    markdown: "![图](local://a.png)",
    platform: "xiaohongshu",
  });
  assert.equal(result.rewritten, 0);
  assert.ok(result.markdown.includes("![图](local://a.png)"));
  assert.deepEqual(
    result.warnings.map((warning) => warning.code),
    ["MEDIA_SESSION_UNAVAILABLE"],
  );
  assert.equal(result.warnings[0]!.src, "local://a.png");
});

test("rewriteMarkdownMedia maps upload failures to WARN codes and never rejects", async () => {
  const cases: Array<{ error: unknown; code: string }> = [
    {
      error: new MediaUploadUnavailableError("wechat-mp", "session_expired"),
      code: "MEDIA_SESSION_UNAVAILABLE",
    },
    {
      error: new MediaUploadAssetError("wechat-mp"),
      code: "MEDIA_ASSET_MISSING",
    },
    {
      error: new Error("server exploded"),
      code: "MEDIA_UPLOAD_FAILED",
    },
  ];
  for (const entry of cases) {
    const result = await rewriteMarkdownMedia({
      markdown: "![图](local://a.png)",
      platform: "wechat-mp",
      uploader: {
        upload: async () => {
          throw entry.error;
        },
      },
    });
    assert.equal(result.rewritten, 0);
    assert.ok(result.markdown.includes("![图](local://a.png)"));
    assert.deepEqual(
      result.warnings.map((warning) => warning.code),
      [entry.code],
    );
  }
});

test("rewriteMarkdownMedia treats non-https or empty upload results as failures", async () => {
  for (const url of ["", "http://insecure.example/a.png", "ftp://example.com/a.png"]) {
    const result = await rewriteMarkdownMedia({
      markdown: "![图](local://a.png)",
      platform: "xiaohongshu",
      uploader: uploaderReturning(url),
    });
    assert.equal(result.rewritten, 0);
    assert.ok(result.markdown.includes("local://a.png"));
    assert.deepEqual(
      result.warnings.map((warning) => warning.code),
      ["MEDIA_UPLOAD_FAILED"],
    );
  }
});

test("rewriteMarkdownMedia records one warning per occurrence of a repeated image", async () => {
  const result = await rewriteMarkdownMedia({
    markdown: "![图](local://a.png)\n\n![图](local://a.png)",
    platform: "wechat-mp",
    uploader: {
      upload: async () => {
        throw new MediaUploadAssetError("wechat-mp");
      },
    },
  });
  assert.equal(result.warnings.length, 2);
  assert.deepEqual(
    result.warnings.map((warning) => warning.code),
    ["MEDIA_ASSET_MISSING", "MEDIA_ASSET_MISSING"],
  );
});

// --- Task 3: Session-backed media upload adapter ------------------------------

function headersOf(init: RequestInit): Record<string, string> {
  return init.headers as Record<string, string>;
}

test("MEDIA_UPLOAD_ENDPOINTS exposes the two session-backed platforms", () => {
  assert.equal(
    MEDIA_UPLOAD_ENDPOINTS["wechat-mp"],
    "https://mp.weixin.qq.com/cgi-bin/filetransfer?action=upload_material",
  );
  assert.equal(
    MEDIA_UPLOAD_ENDPOINTS.xiaohongshu,
    "https://creator.xiaohongshu.com/api/media/upload",
  );
});

test("buildMediaUploadRequest posts multipart data with session cookie, UA, filename and bytes", () => {
  const wechat = buildMediaUploadRequest("wechat-mp", WECHAT_SESSION, ASSET);
  assert.equal(wechat.init.method, "POST");
  assert.ok(wechat.url.includes("action=upload_material"));
  assert.ok(wechat.url.includes("token=url-token-value"));
  const wechatHeaders = headersOf(wechat.init);
  assert.equal(wechatHeaders.Cookie, "sessionid=super-secret-cookie");
  assert.equal(wechatHeaders["User-Agent"], "MediaDeskTest/1.0");
  assert.match(wechatHeaders["Content-Type"]!, /^multipart\/form-data; boundary=/);
  const body = new TextDecoder().decode(wechat.init.body as Uint8Array);
  assert.ok(body.includes('filename="cover.png"'));
  assert.ok(body.includes("Content-Type: image/png"));

  const xhs = buildMediaUploadRequest("xiaohongshu", XHS_SESSION, ASSET);
  assert.equal(xhs.url, MEDIA_UPLOAD_ENDPOINTS.xiaohongshu);
  assert.equal(headersOf(xhs.init).Cookie, "web_session=super-secret-cookie");
});

test("parseMediaUploadResponse reads every documented response shape", () => {
  assert.deepEqual(
    parseMediaUploadResponse("wechat-mp", { url: "https://cdn.example.com/a.png" }),
    { url: "https://cdn.example.com/a.png" },
  );
  assert.deepEqual(
    parseMediaUploadResponse("wechat-mp", { cdn_url: "https://cdn.example.com/b.png" }),
    { url: "https://cdn.example.com/b.png" },
  );
  assert.deepEqual(
    parseMediaUploadResponse("wechat-mp", { data: { url: "https://cdn.example.com/c.png" } }),
    { url: "https://cdn.example.com/c.png" },
  );
  assert.deepEqual(
    parseMediaUploadResponse("xiaohongshu", { data: { url: "https://cdn.example.com/d.png" } }),
    { url: "https://cdn.example.com/d.png" },
  );
  assert.deepEqual(
    parseMediaUploadResponse("xiaohongshu", { url: "https://cdn.example.com/e.png" }),
    { url: "https://cdn.example.com/e.png" },
  );
  assert.throws(() => parseMediaUploadResponse("wechat-mp", { url: "http://insecure/x.png" }));
  assert.throws(() => parseMediaUploadResponse("xiaohongshu", {}));
});

test("createSessionMediaUploader sends the request and parses the CDN URL", async () => {
  const calls: Array<{ url: string; init: RequestInit }> = [];
  const uploader = createSessionMediaUploader({
    getSession: async () => WECHAT_SESSION,
    readAsset: async () => ASSET,
    fetchImpl: async (url, init) => {
      calls.push({ url: String(url), init: init ?? {} });
      return new Response(JSON.stringify({ data: { url: "https://cdn.example.com/up.png" } }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    },
  });

  const result = await uploader.upload({ platform: "wechat-mp", src: "local://a.png", alt: "封面" });
  assert.deepEqual(result, { url: "https://cdn.example.com/up.png" });
  assert.equal(calls.length, 1);
  assert.equal(calls[0]!.init.method, "POST");
});

test("createSessionMediaUploader maps session and asset failures without leaking secrets", async () => {
  const sessions: Array<[Error, string]> = [
    [new SessionNotReadyError("wechat-mp"), "session_unavailable"],
    [new SessionExpiredError("wechat-mp"), "session_expired"],
    [new HumanActionRequiredError("wechat-mp", "captcha"), "human_action_required"],
  ];
  for (const [error, reason] of sessions) {
    const uploader = createSessionMediaUploader({
      getSession: async () => {
        throw error;
      },
      readAsset: async () => ASSET,
      fetchImpl: async () => {
        throw new Error("must not fetch");
      },
    });
    await assert.rejects(
      uploader.upload({ platform: "wechat-mp", src: "local://a.png", alt: "" }),
      (thrown: unknown) => {
        assert.ok(thrown instanceof MediaUploadUnavailableError);
        assert.equal(thrown.reason, reason);
        assert.ok(!thrown.message.includes("super-secret-cookie"));
        assert.ok(!thrown.message.includes("url-token-value"));
        return true;
      },
    );
  }

  const missing = createSessionMediaUploader({
    getSession: async () => WECHAT_SESSION,
    readAsset: async () => null,
    fetchImpl: async () => {
      throw new Error("must not fetch");
    },
  });
  await assert.rejects(
    missing.upload({ platform: "wechat-mp", src: "local://a.png", alt: "" }),
    (thrown: unknown) => thrown instanceof MediaUploadAssetError,
  );
});

test("createSessionMediaUploader maps 401/403 to expired and other statuses to a plain error", async () => {
  for (const status of [401, 403]) {
    const uploader = createSessionMediaUploader({
      getSession: async () => XHS_SESSION,
      readAsset: async () => ASSET,
      fetchImpl: async () => new Response("", { status }),
    });
    await assert.rejects(
      uploader.upload({ platform: "xiaohongshu", src: "local://a.png", alt: "" }),
      (thrown: unknown) =>
        thrown instanceof MediaUploadUnavailableError &&
        thrown.reason === "session_expired" &&
        !thrown.message.includes("super-secret-cookie"),
    );
  }

  const uploader = createSessionMediaUploader({
    getSession: async () => XHS_SESSION,
    readAsset: async () => ASSET,
    fetchImpl: async () => new Response("server exploded", { status: 500 }),
  });
  await assert.rejects(
    uploader.upload({ platform: "xiaohongshu", src: "local://a.png", alt: "" }),
    (thrown: unknown) =>
      thrown instanceof Error &&
      thrown.message === "http 500" &&
      !thrown.message.includes("super-secret-cookie"),
  );
});

test("createSessionMediaUploader reports timeouts as a plain timeout error", async () => {
  const uploader = createSessionMediaUploader({
    getSession: async () => WECHAT_SESSION,
    readAsset: async () => ASSET,
    timeoutMs: 10,
    fetchImpl: (_url, init) =>
      new Promise((_resolve, reject) => {
        const signal = init?.signal;
        signal?.addEventListener("abort", () => reject(new Error("aborted")));
      }),
  });
  await assert.rejects(
    uploader.upload({ platform: "wechat-mp", src: "local://a.png", alt: "" }),
    (thrown: unknown) => thrown instanceof Error && thrown.message === "timeout",
  );
});

// --- Task 4: X compliant tweet ------------------------------------------------

test("buildCompliantTweet strips links, collapses whitespace and records warnings", () => {
  const tweet = buildCompliantTweet({
    title: "标题",
    markdown: "看看这个 https://evil.example.com/page 还有内容",
  });
  assert.equal(tweet.text, "标题 看看这个 还有内容");
  assert.deepEqual(tweet.removedLinks, ["https://evil.example.com/page"]);
  assert.equal(tweet.truncated, false);
  assert.deepEqual(
    tweet.warnings.map((warning) => warning.code),
    ["LINK_STRIPPED"],
  );
});

test("buildCompliantTweet truncates over-limit text by code point and appends an ellipsis", () => {
  const long = "字".repeat(400);
  const tweet = buildCompliantTweet({ markdown: long });
  const points = [...tweet.text];
  assert.equal(points.length, X_TWEET_LIMIT);
  assert.ok(tweet.text.endsWith("…"));
  assert.equal(tweet.truncated, true);
  assert.deepEqual(
    tweet.warnings.map((warning) => warning.code),
    ["TWEET_TRUNCATED"],
  );
});

test("buildCompliantTweet flags empty content", () => {
  for (const markdown of ["", "   \n\n  ", "https://only-link.example.com"]) {
    const tweet = buildCompliantTweet({ markdown });
    assert.equal(tweet.text, "");
    assert.ok(tweet.warnings.some((warning) => warning.code === "TWEET_EMPTY"));
  }
});

test("buildComposerUrl encodes the text into the X intent page", () => {
  assert.equal(
    buildComposerUrl("你好 world&more"),
    "https://x.com/intent/tweet?text=%E4%BD%A0%E5%A5%BD%20world%26more",
  );
});
