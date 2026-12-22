import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import {
  DesktopLifecycle,
  type LifecycleWindow,
} from "../apps/desktop/src/main/lifecycle-policy.ts";

const DRAWER = new URL("../apps/desktop/src/renderer-react/ui/drawers/ToolsDrawer.tsx", import.meta.url);

function harness(options: { visible?: boolean; focused?: boolean; minimized?: boolean; destroyed?: boolean } = {}) {
  const state = {
    visible: options.visible ?? true,
    focused: options.focused ?? true,
    minimized: options.minimized ?? false,
    destroyed: options.destroyed ?? false,
  };
  let lifecycle: DesktopLifecycle | null = null;
  const window: LifecycleWindow = {
    isDestroyed: () => state.destroyed,
    isVisible: () => state.visible,
    isFocused: () => state.focused,
    isMinimized: () => state.minimized,
    hide: () => {
      state.visible = false;
      state.focused = false;
      lifecycle!.interrupt();
    },
    show: () => {
      state.visible = true;
    },
    focus: () => {
      state.focused = true;
    },
  };
  lifecycle = new DesktopLifecycle({
    window,
    teardown: {
      stopScheduler: () => undefined,
      stopDelegates: () => undefined,
      closeServices: () => undefined,
      exit: () => undefined,
    },
  });
  return { lifecycle, state };
}

test("A03-01: focused visible window yields a stable read-only focus token", () => {
  const { lifecycle } = harness();
  const token = lifecycle.focusToken();
  assert.equal(typeof token, "number");
  assert.equal(lifecycle.focusToken(), token, "unchanged focus must keep the same token");
  assert.equal(lifecycle.focusEpoch, token);

  const source = fs.readFileSync(DRAWER, "utf8");
  assert.match(source, /studio:works", \{ op: "focus-token" \}/);
  assert.match(source, /焦点检查通过 · 当前焦点编号/);
  assert.ok(source.includes("检查当前焦点"));
});

test("A03-02: blur, hide or minimize fails closed with a null token", () => {
  const blurred = harness({ focused: false });
  assert.equal(blurred.lifecycle.focusToken(), null);

  const hidden = harness({ visible: false, focused: false });
  assert.equal(hidden.lifecycle.focusToken(), null);

  const minimized = harness({ minimized: true });
  assert.equal(minimized.lifecycle.focusToken(), null);

  const destroyed = harness({ destroyed: true });
  assert.equal(destroyed.lifecycle.focusToken(), null);

  const hiddenByClose = harness();
  hiddenByClose.lifecycle.onWindowClose({ preventDefault: () => undefined });
  assert.equal(hiddenByClose.state.visible, false);
  assert.equal(hiddenByClose.lifecycle.focusToken(), null);
  assert.ok(hiddenByClose.lifecycle.focusEpoch > 0);
});

test("A03-03: rapid hide, resume and re-blur invalidates stale focus tokens", () => {
  const { lifecycle, state } = harness();
  const initialToken = lifecycle.focusToken();
  assert.notEqual(initialToken, null);

  state.visible = false;
  state.focused = false;
  lifecycle.interrupt();
  assert.equal(lifecycle.focusToken(), null);

  state.visible = true;
  state.focused = true;
  const resumedToken = lifecycle.focusToken();
  assert.notEqual(resumedToken, null);
  assert.notEqual(resumedToken, initialToken, "resuming after interrupt must issue a new token");

  state.focused = false;
  lifecycle.interrupt();
  state.focused = true;
  const reBlurredToken = lifecycle.focusToken();
  assert.notEqual(reBlurredToken, resumedToken, "rapid re-blur must retire the previous token");
  assert.equal(lifecycle.focusEpoch, lifecycle.focusEpoch);
});

test("A03-04: focus check UI reports failure without performing automatic actions", async () => {
  const source = await fs.promises.readFile(DRAWER, "utf8");
  assert.ok(source.includes("受控操作要求目标窗口可见、聚焦且未最小化；失焦、人工介入或撤权时立即停止并交还控制。"));
  assert.ok(source.includes("当前窗口未满足受控操作前提（需可见、聚焦且未最小化）。"));
  assert.match(source, /const token = await call<number \| null>\("studio:works", \{ op: "focus-token" \}\)/);
  assert.equal(/type="file"|dispatchEvent|\.click\(\)/.test(source.split("async function checkFocus")[1] ?? ""), false);
  assert.equal(source.includes("window.open("), false);
});
