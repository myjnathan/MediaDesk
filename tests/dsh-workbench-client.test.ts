import assert from "node:assert/strict";
import test from "node:test";
import { DshWorkbenchClient, isWorkbenchPresentation, type WorkbenchBridge } from "../apps/desktop/src/renderer-react/domain/dsh-workbench-client.ts";

function bridgeFixture() {
  const calls: Array<{ channel: string; payload: unknown }> = [];
  const listeners = new Map<string, (payload: unknown) => void>();
  let unsubscribed = 0;
  const idle = { phase: "idle", message: "", canRetry: false, visible: false };
  const bridge: WorkbenchBridge = {
    on: (channel, listener) => { listeners.set(channel, listener); return () => { listeners.delete(channel); unsubscribed += 1; }; },
    invoke: async (channel, payload) => {
      calls.push({ channel, payload });
      const op = (payload as { op?: string }).op;
      if (op === "state" || op === "dispose") return { ok: true, data: idle };
      if (op === "layout") return { ok: true, data: { accepted: true, presentation: idle } };
      return { ok: true, data: { phase: "error", message: "可显式重试", canRetry: true, visible: false } };
    },
  };
  return { bridge, calls, listeners, idle, unsubscribed: () => unsubscribed };
}

test("工作台客户端只校验脱敏presentation并订阅白名单事件，拒绝含origin/token或畸形状态", () => {
  assert.equal(isWorkbenchPresentation({ phase: "idle", message: "", canRetry: false, visible: false }), true);
  for (const value of [null, { phase: "idle", message: "", canRetry: false, visible: false, origin: "http://127.0.0.1" },
    { phase: "idle", message: "", canRetry: false, visible: false, token: "secret" }, { phase: "unknown", message: "", canRetry: false, visible: false },
    { phase: "error", message: 7, canRetry: true, visible: false }, { phase: "error", message: "x".repeat(513), canRetry: true, visible: false }]) {
    assert.equal(isWorkbenchPresentation(value), false);
  }
});

test("客户端连接取state、只传有限bounds、显式start/retry、dispose取消订阅且迟到推送忽略", async () => {
  const f = bridgeFixture();
  const client = new DshWorkbenchClient(f.bridge);
  const seen: unknown[] = [];
  const unsubscribe = client.subscribe(value => seen.push(value));
  assert.equal(client.presentation().phase, "idle");
  assert.equal(f.calls.length, 0, "subscribe never invokes host");
  await client.connect();
  assert.deepEqual(f.calls[0], { channel: "dsh:workbench", payload: { op: "state" } });
  assert.equal(f.listeners.has("dsh-workbench:presentation"), true);
  f.listeners.get("dsh-workbench:presentation")?.({ phase: "error", message: "漏出origin", canRetry: true, visible: false, origin: "http://127.0.0.1" });
  assert.equal(client.presentation().phase, "idle", "malformed host event ignored");
  f.listeners.get("dsh-workbench:presentation")?.({ phase: "ready", message: "", canRetry: false, visible: true });
  assert.equal(client.presentation().visible, true);
  assert.equal(await client.layout({ x: 1, y: 2, width: 300, height: 200 }), true);
  assert.deepEqual(f.calls.at(-1), { channel: "dsh:workbench", payload: { op: "layout", bounds: { x: 1, y: 2, width: 300, height: 200 } } });
  const before = f.calls.length;
  assert.equal(await client.layout({ x: 0, y: 0, width: Number.NaN, height: 10 }), false);
  assert.equal(await client.layout({ x: 0, y: 0, width: 0, height: 10 }), false);
  assert.equal(f.calls.length, before, "invalid local bounds never reach IPC");
  await client.start();
  assert.deepEqual(f.calls.at(-1)?.payload, { op: "start" });
  await client.retry();
  assert.deepEqual(f.calls.at(-1)?.payload, { op: "retry" });
  assert.equal(client.presentation().canRetry, true);
  await client.dispose();
  assert.deepEqual(f.calls.at(-1)?.payload, { op: "dispose" });
  assert.equal(f.listeners.has("dsh-workbench:presentation"), false);
  assert.equal(f.unsubscribed(), 1);
  f.listeners.get("dsh-workbench:presentation")?.({ phase: "ready", message: "", canRetry: false, visible: true });
  assert.equal(client.presentation().phase, "idle", "late host event cannot revive a disposed client");
  await client.dispose();
  assert.equal(f.unsubscribed(), 1);
  unsubscribe();
  assert.ok(seen.length >= 3);
});
