import assert from "node:assert/strict";
import test from "node:test";
import {
  SessionCaptureManager,
  createElectronSessionCapture,
  type SessionProvider,
  type SessionWindow,
  type SessionWindowOptions,
} from "../apps/desktop/src/main/session-capture.ts";
import {
  HumanActionRequiredError,
  SessionNotReadyError,
} from "../apps/desktop/src/adapters/session-protocol.ts";

interface FakeWindow extends SessionWindow {
  calls: { show: number; focus: number; click: number; input: number; dispatch: number };
  destroyed: boolean;
  setText(value: string): void;
}

function makeWindow(): FakeWindow {
  const listeners = new Map<string, () => void>();
  let text = "";
  let url = "";
  const window: FakeWindow = {
    calls: { show: 0, focus: 0, click: 0, input: 0, dispatch: 0 },
    destroyed: false,
    async loadURL(target) {
      url = target;
    },
    show() {
      window.calls.show += 1;
    },
    focus() {
      window.calls.focus += 1;
    },
    close() {
      window.destroyed = true;
      listeners.get("closed")?.();
    },
    isDestroyed: () => window.destroyed,
    currentUrl: () => url,
    pageTitle: () => "",
    async readPageText() {
      return text;
    },
    on(event, listener) {
      listeners.set(event, listener);
    },
    setText(value) {
      text = value;
    },
  };
  return window;
}

function makeProvider(
  cookies: Array<{ name: string; value: string; domain: string }>,
  userAgent = "TestAgent/1.0",
): SessionProvider {
  return {
    async getCookies() {
      return cookies;
    },
    async getUserAgent() {
      return userAgent;
    },
  };
}

function manager(window: FakeWindow, provider: SessionProvider = makeProvider([])) {
  return new SessionCaptureManager({
    createWindow: (_options: SessionWindowOptions) => window,
    provider,
    now: () => new Date("2026-12-06T00:00:00.000Z"),
  });
}

test("start opens, shows and focuses the window, then awaits the user idempotently", async () => {
  const window = makeWindow();
  const capture = manager(window);
  const view = await capture.start("douyin");
  assert.equal(view.state, "awaiting_user");
  assert.equal(view.partition, "persist:mediadesk-douyin");
  assert.equal(window.calls.show, 1);
  assert.equal(window.calls.focus, 1);
  assert.equal(await capture.start("douyin"), view);
  assert.equal(window.calls.show, 1);
});

test("captcha text pauses to human_action_required without any input dispatch", async () => {
  const window = makeWindow();
  window.setText("请输入验证码完成人机验证");
  const capture = manager(window);
  await capture.start("x");
  const view = await capture.refresh("x");
  assert.equal(view.state, "human_action_required");
  assert.equal(view.challenge?.kind, "captcha");
  assert.equal(window.calls.click + window.calls.input + window.calls.dispatch, 0);
  await assert.rejects(capture.getContext("x"), (error) => error instanceof HumanActionRequiredError);
});

test("every session platform re-shows and focuses the window on a human challenge", async () => {
  for (const platform of ["x", "douyin", "xiaohongshu", "wechat-mp"] as const) {
    const window = makeWindow();
    window.setText("请输入验证码完成人机验证");
    const capture = manager(window);
    await capture.start(platform);
    assert.equal(window.calls.show, 1);
    assert.equal(window.calls.focus, 1);

    const view = await capture.refresh(platform);
    assert.equal(view.state, "human_action_required");
    assert.equal(view.challenge?.kind, "captcha");
    assert.equal(window.calls.show, 2);
    assert.equal(window.calls.focus, 2);
    assert.equal(window.calls.click + window.calls.input + window.calls.dispatch, 0);
    await assert.rejects(
      capture.getContext(platform),
      (error) => error instanceof HumanActionRequiredError,
    );
  }
});

test("start with force refocuses the open login window instead of no-oping", async () => {
  const window = makeWindow();
  const capture = manager(window);
  const first = await capture.start("douyin");
  assert.equal(window.calls.show, 1);
  assert.equal(window.calls.focus, 1);

  assert.equal(await capture.start("douyin"), first);
  assert.equal(window.calls.show, 1);

  const forced = await capture.start("douyin", { force: true });
  assert.equal(forced.state, "awaiting_user");
  assert.equal(window.calls.show, 2);
  assert.equal(window.calls.focus, 2);
});

test("cookies without a challenge authenticate and yield a session context", async () => {
  const window = makeWindow();
  const cookies = [{ name: "sessionid", value: "s1", domain: ".douyin.com" }];
  const capture = manager(window, makeProvider(cookies, "UA-1"));
  await capture.start("douyin");
  const view = await capture.refresh("douyin");
  assert.equal(view.state, "authenticated");
  const context = await capture.getContext("douyin");
  assert.equal(context.cookieHeader, "sessionid=s1");
  assert.equal(context.userAgent, "UA-1");
  assert.equal(context.partition, "persist:mediadesk-douyin");
});

test("getContext without an authenticated session throws SessionNotReadyError", async () => {
  const capture = manager(makeWindow());
  await assert.rejects(capture.getContext("x"), (error) => error instanceof SessionNotReadyError);
});

test("close destroys the window and marks the session closed", async () => {
  const window = makeWindow();
  const capture = manager(window);
  await capture.start("douyin");
  await capture.close("douyin");
  assert.equal(window.destroyed, true);
  assert.equal(capture.status("douyin").state, "closed");
});

test("createElectronSessionCapture returns null without a usable electron module", () => {
  assert.equal(createElectronSessionCapture(undefined), null);
  assert.equal(createElectronSessionCapture({ session: {} }), null);
});
