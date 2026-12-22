import assert from "node:assert/strict";
import test from "node:test";
import {
  PageContextError,
  SessionCaptureManager,
  createElectronSessionCapture,
  type SessionProvider,
  type SessionWindow,
  type SessionWindowOptions,
} from "../apps/desktop/src/main/session-capture.ts";
import {
  HumanActionRequiredError,
  SessionNotReadyError,
} from "../apps/desktop/src/main/session-types.ts";

interface FakeWindow extends SessionWindow {
  calls: { show: number; focus: number; click: number; input: number; dispatch: number };
  destroyed: boolean;
  evaluated: string[];
  setText(value: string): void;
  setEvaluateResult(value: unknown): void;
  setEvaluateError(error: Error): void;
  hangEvaluate(): void;
}

function makeWindow(): FakeWindow {
  const listeners = new Map<string, () => void>();
  let text = "";
  let url = "";
  let evaluateResult: unknown = undefined;
  let evaluateError: Error | null = null;
  let hang = false;
  const window: FakeWindow = {
    calls: { show: 0, focus: 0, click: 0, input: 0, dispatch: 0 },
    destroyed: false,
    evaluated: [],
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
    async evaluate(script) {
      window.evaluated.push(script);
      if (hang) return new Promise<unknown>(() => undefined);
      if (evaluateError) throw evaluateError;
      return evaluateResult;
    },
    on(event, listener) {
      listeners.set(event, listener);
    },
    setText(value) {
      text = value;
    },
    setEvaluateResult(value) {
      evaluateResult = value;
    },
    setEvaluateError(error) {
      evaluateError = error;
    },
    hangEvaluate() {
      hang = true;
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
  const view = await capture.start("xiaohongshu");
  assert.equal(view.state, "awaiting_user");
  assert.equal(view.partition, "persist:mediadesk-xiaohongshu");
  assert.equal(window.calls.show, 1);
  assert.equal(window.calls.focus, 1);
  assert.equal(await capture.start("xiaohongshu"), view);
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
  for (const platform of ["x", "xiaohongshu"] as const) {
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
  const first = await capture.start("xiaohongshu");
  assert.equal(window.calls.show, 1);
  assert.equal(window.calls.focus, 1);

  assert.equal(await capture.start("xiaohongshu"), first);
  assert.equal(window.calls.show, 1);

  const forced = await capture.start("xiaohongshu", { force: true });
  assert.equal(forced.state, "awaiting_user");
  assert.equal(window.calls.show, 2);
  assert.equal(window.calls.focus, 2);
});

test("cookies without a challenge authenticate and yield a session context", async () => {
  const window = makeWindow();
  const cookies = [{ name: "sessionid", value: "s1", domain: ".xiaohongshu.com" }];
  const capture = manager(window, makeProvider(cookies, "UA-1"));
  await capture.start("xiaohongshu");
  const view = await capture.refresh("xiaohongshu");
  assert.equal(view.state, "authenticated");
  const context = await capture.getContext("xiaohongshu");
  assert.equal(context.cookieHeader, "sessionid=s1");
  assert.equal(context.userAgent, "UA-1");
  assert.equal(context.partition, "persist:mediadesk-xiaohongshu");
});

test("getContext without an authenticated session throws SessionNotReadyError", async () => {
  const capture = manager(makeWindow());
  await assert.rejects(capture.getContext("x"), (error) => error instanceof SessionNotReadyError);
});

test("close destroys the window and marks the session closed", async () => {
  const window = makeWindow();
  const capture = manager(window);
  await capture.start("xiaohongshu");
  await capture.close("xiaohongshu");
  assert.equal(window.destroyed, true);
  assert.equal(capture.status("xiaohongshu").state, "closed");
});

test("createElectronSessionCapture returns null without a usable electron module", () => {
  assert.equal(createElectronSessionCapture(undefined), null);
  assert.equal(createElectronSessionCapture({ session: {} }), null);
});

const AUTH_COOKIES = [{ name: "sessionid", value: "s1", domain: ".xiaohongshu.com" }];

function queueManager(windows: FakeWindow[]): {
  capture: SessionCaptureManager;
  created: SessionWindowOptions[];
} {
  const created: SessionWindowOptions[] = [];
  let index = 0;
  const capture = new SessionCaptureManager({
    createWindow: (options) => {
      created.push(options);
      return windows[Math.min(index++, windows.length - 1)]!;
    },
    provider: makeProvider(AUTH_COOKIES),
    now: () => new Date("2026-12-06T00:00:00.000Z"),
  });
  return { capture, created };
}

test("evaluateInPage runs same-origin scripts and rejects other origins", async () => {
  const window = makeWindow();
  window.setEvaluateResult({ ok: 42 });
  const capture = manager(window, makeProvider(AUTH_COOKIES));
  await capture.start("xiaohongshu");
  await capture.refresh("xiaohongshu");

  const result = await capture.evaluateInPage(
    "xiaohongshu",
    "https://creator.xiaohongshu.com/creator-micro/overview",
    "SCRIPT",
    { timeoutMs: 1000 },
  );
  assert.deepEqual(result, { ok: 42 });
  assert.deepEqual(window.evaluated, ["SCRIPT"]);

  await assert.rejects(
    capture.evaluateInPage("xiaohongshu", "https://evil.example/steal", "BAD"),
    (error: unknown) => error instanceof PageContextError && error.code === "origin_not_allowed",
  );
  assert.deepEqual(window.evaluated, ["SCRIPT"]);
});

test("evaluateInPage requires an authenticated session", async () => {
  const capture = manager(makeWindow());
  await assert.rejects(
    capture.evaluateInPage("xiaohongshu", "https://creator.xiaohongshu.com/x", "SCRIPT"),
    SessionNotReadyError,
  );
});

test("evaluateInPage pauses on a challenge without executing the script", async () => {
  const window = makeWindow();
  const capture = manager(window, makeProvider(AUTH_COOKIES));
  await capture.start("xiaohongshu");
  await capture.refresh("xiaohongshu");
  const showBefore = window.calls.show;
  const focusBefore = window.calls.focus;

  window.setText("请输入验证码完成人机验证");
  await assert.rejects(
    capture.evaluateInPage("xiaohongshu", "https://creator.xiaohongshu.com/x", "SCRIPT"),
    (error: unknown) => error instanceof HumanActionRequiredError,
  );
  assert.equal(window.calls.show, showBefore + 1);
  assert.equal(window.calls.focus, focusBefore + 1);
  assert.deepEqual(window.evaluated, []);
});

test("evaluateInPage maps timeouts and script errors", async () => {
  const hanging = makeWindow();
  const timeoutCapture = manager(hanging, makeProvider(AUTH_COOKIES));
  await timeoutCapture.start("xiaohongshu");
  await timeoutCapture.refresh("xiaohongshu");
  hanging.hangEvaluate();
  await assert.rejects(
    timeoutCapture.evaluateInPage("xiaohongshu", "https://creator.xiaohongshu.com/x", "SCRIPT", {
      timeoutMs: 5,
    }),
    (error: unknown) => error instanceof PageContextError && error.code === "timeout",
  );

  const failing = makeWindow();
  failing.setEvaluateError(new Error("script exploded"));
  const failingCapture = manager(failing, makeProvider(AUTH_COOKIES));
  await failingCapture.start("xiaohongshu");
  await failingCapture.refresh("xiaohongshu");
  await assert.rejects(
    failingCapture.evaluateInPage("xiaohongshu", "https://creator.xiaohongshu.com/x", "SCRIPT"),
    (error: unknown) => error instanceof PageContextError && error.code === "script_failed",
  );
});

test("evaluateInPage opens a hidden window and closes it unless keepOpen is set", async () => {
  const login = makeWindow();
  const hiddenOne = makeWindow();
  hiddenOne.setEvaluateResult("one");
  const hiddenTwo = makeWindow();
  hiddenTwo.setEvaluateResult("two");
  const { capture, created } = queueManager([login, hiddenOne, hiddenTwo]);
  await capture.start("xiaohongshu");
  await capture.refresh("xiaohongshu");

  login.destroyed = true;
  assert.equal(
    await capture.evaluateInPage("xiaohongshu", "https://creator.xiaohongshu.com/a", "A"),
    "one",
  );
  assert.equal(created.length, 2);
  assert.equal(created[1]!.show, false);
  assert.equal(hiddenOne.destroyed, true);

  assert.equal(
    await capture.evaluateInPage("xiaohongshu", "https://creator.xiaohongshu.com/b", "B", {
      keepOpen: true,
    }),
    "two",
  );
  assert.equal(created.length, 3);
  assert.equal(created[2]!.show, false);
  assert.equal(hiddenTwo.destroyed, false);
});
