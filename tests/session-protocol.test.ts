import assert from "node:assert/strict";
import test from "node:test";
import {
  SESSION_COOKIE_DOMAINS,
  detectChallenge,
  extractSessionTokens,
  isSessionCookie,
  renderCookieHeader,
  sessionPartition,
} from "../apps/desktop/src/adapters/session-protocol.ts";
import type { PlatformId } from "../apps/desktop/src/adapters/platforms.ts";

const PLATFORMS: PlatformId[] = [
  "douyin",
  "xiaohongshu",
  "wechat-mp",
  "wechat-channels",
  "woshipm",
  "sspai",
  "uisdc",
  "x",
];

test("sessionPartition yields persist:mediadesk-<id> for all platforms", () => {
  for (const id of PLATFORMS) {
    assert.equal(sessionPartition(id), `persist:mediadesk-${id}`);
    assert.ok(!sessionPartition(id).includes("creatorhub"));
  }
});

test("cookie allowlist accepts every creator platform domain", () => {
  assert.deepEqual([...SESSION_COOKIE_DOMAINS], [
    ".x.com",
    ".douyin.com",
    ".xiaohongshu.com",
    ".qq.com",
    ".weixin.qq.com",
    ".sspai.com",
    ".woshipm.com",
    ".uisdc.com",
  ]);
  assert.equal(isSessionCookie({ domain: ".x.com" }), true);
  assert.equal(isSessionCookie({ domain: "api.douyin.com" }), true);
  assert.equal(isSessionCookie({ domain: ".example.com" }), false);
  assert.equal(isSessionCookie(null), false);
  assert.equal(isSessionCookie({ domain: 42 }), false);
});

test("renderCookieHeader sorts cookies by name", () => {
  assert.equal(
    renderCookieHeader([
      { name: "b", value: "2" },
      { name: "a", value: "1" },
    ]),
    "a=1; b=2",
  );
});

test("detectChallenge classifies four platform challenges with fixed evidence", () => {
  const bodies = {
    captcha: "请输入验证码",
    slide: "请拖动滑块验证",
    sms: "请输入短信验证码",
    identity: "请完成身份验证",
  };
  for (const kind of ["captcha", "slide", "sms", "identity"] as const) {
    const signal = detectChallenge({ platform: "douyin", url: "", title: "", bodyText: bodies[kind] });
    assert.equal(signal?.kind, kind);
    assert.equal(signal?.reason, "human_verification");
    assert.ok(signal && !signal.evidence.includes("验证"));
  }
  const qr = detectChallenge({ platform: "douyin", url: "", title: "", bodyText: "请扫码登录" });
  assert.deepEqual(qr && { kind: qr.kind, reason: qr.reason }, {
    kind: "qr_scan",
    reason: "login_required",
  });
  assert.equal(detectChallenge({ platform: "x", url: "", title: "", bodyText: "普通页面" }), null);
});

test("detectChallenge honours captcha > slide > sms > identity > qr_scan priority", () => {
  const signal = detectChallenge({
    platform: "x",
    url: "",
    title: "",
    bodyText: "验证码 滑块 短信验证 身份验证 扫码登录",
  });
  assert.equal(signal?.kind, "captcha");
});

test("extractSessionTokens reads X csrf and WeChat url token without guessing a bearer", () => {
  const x = extractSessionTokens("x", {
    cookies: [
      { name: "ct0", value: "csrf-1" },
      { name: "auth_token", value: "bear-1" },
    ],
  });
  assert.deepEqual(x, { csrfToken: "csrf-1" });
  const wechat = extractSessionTokens("wechat-mp", {
    cookies: [],
    url: "https://mp.weixin.qq.com/x?token=url-token",
  });
  assert.equal(wechat.urlToken, "url-token");
  assert.deepEqual(extractSessionTokens("douyin", { cookies: [] }), {});
  assert.deepEqual(extractSessionTokens("x", { cookies: [] }), {});
});
