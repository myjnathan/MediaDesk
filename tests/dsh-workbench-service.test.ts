import assert from "node:assert/strict";
import test from "node:test";
import { DshWorkbenchRuntime } from "../apps/desktop/src/main/dsh-workbench-service.ts";
import type { WorkbenchPresentation } from "../apps/desktop/src/shared/dsh-workbench.ts";
import type { DshWorkbenchNativeHost, DshWorkbenchProcessPort, WorkbenchViewPort } from "../apps/desktop/src/main/dsh-workbench-view.ts";

function fakes() {
  let starts = 0, stops = 0;
  const calls: string[] = [], published: WorkbenchPresentation[] = [];
  const state = { phase: "idle" as "idle" | "loading" | "ready" | "error", message: "", canRetry: false, visible: false };
  const contents = {
    loads: [] as string[],
    handlers: new Map<string, Array<(event: unknown, ...args: unknown[]) => void>>(),
    setWindowOpenHandler() {}, on(event: string, cb: (event: unknown, ...args: unknown[]) => void) { this.handlers.set(event, [...(this.handlers.get(event) ?? []), cb]); },
    loadURL: async (url: string) => { contents.loads.push(url); state.phase = "ready"; },
    getURL: () => "http://127.0.0.1:43210/",
  };
  const view: WorkbenchViewPort = {
    webContents: contents as never,
    setBounds(bounds) { calls.push(`bounds:${JSON.stringify(bounds)}`); }, setVisible(visible) { calls.push(`visible:${String(visible)}`); },
  };
  let session: { webRequest: { onBeforeRequest(fn: unknown): void } } | null = null;
  const host: DshWorkbenchNativeHost = {
    createSession() { session = { webRequest: { onBeforeRequest() {} } }; const s = session; return new Proxy(s, { get(_t, key) {
      if (key === "webRequest") return { onBeforeRequest() {} };
      if (key === "on") return () => undefined;
      return () => undefined;
    } }) as never; },
    createView: () => view, destroyView: slotted => { calls.push(slotted === view ? "destroy" : "unknown"); },
  };
  const controller: DshWorkbenchProcessPort = {
    start: async () => {
      starts += 1; calls.push(`starts:${starts}`);
      if (starts === 1) {
        state.phase = "loading";
        return { ok: false, error: { code: "START_TIMEOUT", message: "启动超时", retryable: true }, view: { state: "failed", pid: null, origin: null, version: "0.3.0-rc.4", startedAt: null, lastError: null } };
      }
      const viewResult = { state: "ready" as const, pid: 77, origin: "http://127.0.0.1:43210", version: "0.3.0-rc.4", startedAt: "2026-12-24T10:00:00.000Z", lastError: null };
      return { ok: true, view: viewResult };
    },
    takeEntryUrl: () => "http://127.0.0.1:43210/?token=runtime-private-token-123456",
    stop: async () => { stops += 1; calls.push("stop"); return { ok: true, shutdown: { exited: true, forced: false, groupGone: true, code: 0 } }; },
  };
  return { host, controller, calls, published, state, get counts() { return { starts, stops }; }, session };
}

test("惰性运行时在首个显式start前不创建controller/host/进程；启动失败保持可重试且不自动重启", async () => {
  const f = fakes();
  let created = 0, hostCreated = 0;
  const runtime = new DshWorkbenchRuntime({
    createController: () => { created += 1; return f.controller; },
    host: { createSession: (...args) => { hostCreated += 1; return f.host.createSession(...args); }, createView: partition => f.host.createView(partition), destroyView: view => f.host.destroyView(view) },
    publish: p => filled(p),
  });
  function filled(p: WorkbenchPresentation) { f.published.push(p); }
  assert.deepEqual(runtime.presentation(), { phase: "idle", message: "", canRetry: false, visible: false });
  assert.equal(created, 0);
  assert.equal(hostCreated, 0);
  assert.deepEqual(await runtime.retry(), runtime.presentation(), "retry before an error does not start");
  const failed = await runtime.start();
  assert.equal(failed.phase, "error");
  assert.equal(failed.canRetry, true);
  assert.equal(failed.message, "启动超时");
  assert.equal(created, 1);
  assert.equal(hostCreated, 0, "controller failure never creates session/view");
  assert.equal(runtime.presentation().phase, "error");
  assert.equal(JSON.stringify(f.published).includes("runtime-private-token"), false);
  await runtime.dispose();
});

test("就绪运行时应用启动前暂存bounds/显隐、显式重试复用装配、报告脱敏，dispose隐藏销毁并停止一次", async () => {
  const f = fakes();
  let created = 0;
  const runtime = new DshWorkbenchRuntime({ createController: () => { created += 1; return f.controller; }, host: f.host, publish: p => f.published.push(p) });
  runtime.setBounds({ x: 0, y: 0, width: 900, height: 600 }, { width: 1000, height: 700 });
  runtime.setVisible(false);
  runtime.setVisible(true);
  assert.equal(created, 0);
  const failed = await runtime.start();
  assert.equal(failed.phase, "error");
  assert.equal(f.calls.some(call => call.startsWith("visible:") || call.startsWith("bounds:")), false, "no view exists while controller startup fails");
  const retried = await runtime.retry();
  assert.equal(retried.phase, "ready");
  assert.equal(created, 1, "one assembly/controller across explicit retry");
  assert.equal(f.counts.starts, 2);
  assert.equal(f.calls.includes("visible:true"), true, "pending visibility restored when the view becomes ready");
  assert.equal(f.calls.includes("bounds:{\"x\":0,\"y\":0,\"width\":900,\"height\":600}"), true);
  assert.equal(JSON.stringify(f.published).includes("runtime-private-token"), false);
  assert.equal("origin" in retried, false);
  const closed = await runtime.dispose();
  assert.equal(closed.phase, "idle");
  assert.equal(f.counts.stops, 1);
  assert.equal(f.calls.includes("destroy"), true);
  assert.equal(f.calls.at(-1), "stop");
  await runtime.dispose();
  assert.equal(f.counts.stops, 1, "second dispose is idempotent at assembly level");
  const restarted = await runtime.start();
  assert.equal(restarted.phase, "ready", "a disposed assembly is replaced on the next explicit start");
  assert.equal(created, 2, "restart constructs a fresh assembly/controller factory result");
  assert.equal(f.counts.starts, 3);
  await runtime.dispose();
  assert.equal(f.counts.stops, 2);
});
