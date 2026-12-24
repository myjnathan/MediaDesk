import assert from "node:assert/strict";
import test from "node:test";
import { createDshWorkbenchHandlers, type DshWorkbenchControlPort } from "../apps/desktop/src/main/handlers-dsh-workbench.ts";
import { isBridgeEventChannel } from "../apps/desktop/src/shared/bridge-events.ts";
import type { WorkbenchPresentation } from "../apps/desktop/src/shared/dsh-workbench.ts";
import { isIpcChannel } from "../apps/desktop/src/shared/ipc-channels.ts";

test("工作台IPC只注册窄通道和事件，无service时不可启动/重试且状态回报不可用", async () => {
  assert.equal(isIpcChannel("dsh:workbench"), true);
  assert.equal(isIpcChannel("dsh:workbench:rpc"), false);
  assert.equal(isBridgeEventChannel("dsh-workbench:presentation"), true);
  assert.equal(isBridgeEventChannel("dsh-workbench:credentials"), false);
  const handler = createDshWorkbenchHandlers(null, { viewport: () => ({ width: 1280, height: 800 }) })["dsh:workbench"];
  assert.ok(handler);
  for (const payload of [{ op: "state" }, { op: "start" }, { op: "retry" }, { op: "layout", bounds: { x: 0, y: 0, width: 1, height: 1 } }]) {
    const result = await handler?.(payload);
    assert.equal(result?.ok, false);
    if (result && !result.ok) assert.equal(result.error.code, "DSH_UNAVAILABLE");
  }
});

test("工作台IPC仅转发固定操作，viewport来自主进程，bounds非法或扩展字段拒绝，重试只能显式调用", async () => {
  let viewportCalls = 0, starts = 0, retries = 0, disposes = 0;
  const calls: string[] = [];
  let state: WorkbenchPresentation = { phase: "idle", message: "", canRetry: false, visible: false };
  const published: WorkbenchPresentation[] = [];
  const service: DshWorkbenchControlPort = {
    presentation: () => state,
    start: async () => { starts += 1; state = { phase: "loading", message: "正在加载官方创作工作台…", canRetry: false, visible: false }; return state; },
    retry: async () => { retries += 1; state = { phase: "error", message: "可显式重试", canRetry: true, visible: false }; return state; },
    setBounds: (region, viewport) => { calls.push(`bounds:${JSON.stringify(region)}:${JSON.stringify(viewport)}`); state = { ...state, visible: true }; return true; },
    setVisible: visible => { calls.push(`visible:${String(visible)}`); state = { ...state, visible: visible && state.visible }; },
    dispose: async () => { disposes += 1; state = { phase: "idle", message: "", canRetry: false, visible: false }; return state; },
  };
  const handler = createDshWorkbenchHandlers(service, { viewport: () => { viewportCalls += 1; return { width: 1280, height: 800 }; }, publish: value => published.push(value) })["dsh:workbench"]!;
  assert.deepEqual(await handler({ op: "state" }), { ok: true, data: state });
  assert.deepEqual(await handler({ op: "start" }), { ok: true, data: state });
  assert.equal(starts, 1);
  assert.equal(retries, 0, "controller failures do not auto-retry through IPC");
  const bounds = { x: 12, y: 34, width: 500, height: 300 };
  assert.deepEqual(await handler({ op: "layout", bounds }), { ok: true, data: { presentation: state, accepted: true } });
  assert.equal(viewportCalls, 1);
  assert.equal(calls.at(-1), `bounds:${JSON.stringify(bounds)}:{"width":1280,"height":800}`);
  assert.deepEqual(await handler({ op: "visible", visible: false }), { ok: true, data: state });
  assert.equal(calls.at(-1), "visible:false");
  assert.deepEqual(await handler({ op: "retry" }), { ok: true, data: state });
  assert.equal(retries, 1);
  assert.deepEqual(await handler({ op: "dispose" }), { ok: true, data: state });
  assert.equal(disposes, 1);
  assert.equal(published.length, 5, "only state-changing operations publish the redacted presentation");
  assert.equal(JSON.stringify(published).includes("token"), false);
  for (const invalid of [
    null, { op: "rpc" }, { op: "state", extra: true }, { op: "retry", extra: true }, { op: "start", origin: "https://evil.test" },
    { op: "visible", visible: "false" }, { op: "visible", visible: true, extra: 1 },
    { op: "layout", bounds: { x: 0, y: 0, width: "1", height: 1 } },
    { op: "layout", bounds: { x: 0, y: 0, width: Number.POSITIVE_INFINITY, height: 1 } },
    { op: "layout", bounds: { x: 0, y: 0, width: 1, height: 1, url: "file:///etc/passwd" } },
    { op: "layout", bounds: { x: 0, y: 0, width: 1, height: 1 }, viewport: { width: 99999, height: 99999 } },
  ]) {
    const result = await handler(invalid);
    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.error.code, "INVALID_PAYLOAD");
  }
  assert.equal(starts, 1);
  assert.equal(retries, 1);
});

test("工作台service异常映射通用可读错误，不泄漏内部异常或凭据", async () => {
  const secret = "ipc-private-token-123456";
  const service: DshWorkbenchControlPort = {
    presentation: () => ({ phase: "error", message: "可显式重试", canRetry: true, visible: false }),
    start: async () => { throw Error(`failed ${secret}`); }, retry: async () => { throw Error(secret); },
    setBounds: () => false, setVisible: () => undefined, dispose: async () => { throw Error(secret); },
  };
  const handler = createDshWorkbenchHandlers(service, { viewport: () => ({ width: 800, height: 600 }) })["dsh:workbench"]!;
  for (const payload of [{ op: "start" }, { op: "retry" }, { op: "dispose" }]) {
    const result = await handler(payload);
    assert.equal(result.ok, false);
    if (!result.ok) {
      assert.equal(result.error.code, "INTERNAL_ERROR");
      assert.equal(result.error.message.includes(secret), false);
      assert.equal(result.error.message.includes("failed"), false);
    }
  }
});
