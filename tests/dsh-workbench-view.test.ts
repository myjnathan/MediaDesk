import assert from "node:assert/strict";
import test from "node:test";
import { DshWorkbenchViewAssembly, intersectWorkbenchBounds, type DshWorkbenchNativeHost, type DshWorkbenchProcessPort, type WorkbenchPresentation } from "../apps/desktop/src/main/dsh-workbench-view.ts";

const origin = "http://127.0.0.1:43210";
const secret = "view-once-secret-123456789";
class FakeSession {
  readonly webRequest = { onBeforeRequest: (listener: (details: { url: string }, callback: (response: { cancel: boolean }) => void) => void) => { this.request = listener; } };
  request: ((details: { url: string }, callback: (response: { cancel: boolean }) => void) => void) | null = null;
  permissionRequest: ((contents: unknown, permission: string, callback: (allowed: boolean) => void) => void) | null = null;
  permissionCheck: ((contents: unknown, permission: string, origin: string) => boolean) | null = null;
  downloads = 0;
  downloadsPrevented = 0;
  setPermissionRequestHandler(handler: (contents: unknown, permission: string, callback: (allowed: boolean) => void) => void) { this.permissionRequest = handler; }
  setPermissionCheckHandler(handler: (contents: unknown, permission: string, origin: string) => boolean) { this.permissionCheck = handler; }
  on(event: string, listener: (event: { preventDefault(): void }) => void) { if (event === "will-download") { this.downloads += 1; listener({ preventDefault: () => { this.downloadsPrevented += 1; } }); } }
  allow(url: string): boolean {
    let result: { cancel: boolean } | null = null;
    this.request?.({ url }, response => { result = response; });
    assert.ok(result);
    return !(result as { cancel: boolean }).cancel;
  }
}
class FakeContents {
  url = "";
  windowOpenDenied = false;
  events = new Map<string, Array<(event: { preventDefault(): void }, ...args: unknown[]) => void>>();
  loads: string[] = [];
  outcome: "resolve" | "reject" | "hang" = "resolve";
  setWindowOpenHandler(handler: () => { action: string }) { this.windowOpenDenied = handler().action === "deny"; }
  on(event: string, listener: (event: { preventDefault(): void }, ...args: unknown[]) => void) {
    this.events.set(event, [...(this.events.get(event) ?? []), listener]);
  }
  async loadURL(url: string) {
    this.loads.push(url);
    if (this.outcome === "hang") return new Promise<void>(() => undefined);
    if (this.outcome === "reject") throw Error(`private failure ${secret}`);
    this.url = `${origin}/`;
  }
  getURL() { return this.url; }
  emit(event: string, ...args: unknown[]) {
    for (const listener of this.events.get(event) ?? []) listener({ preventDefault: () => { this.prevented += 1; } }, ...args);
  }
  prevented = 0;
}
class FakeView {
  webContents = new FakeContents();
  bounds: { x: number; y: number; width: number; height: number } | null = null;
  visible = false;
  setBounds(bounds: { x: number; y: number; width: number; height: number }) { this.bounds = bounds; }
  setVisible(visible: boolean) { this.visible = visible; }
}
function hostFactory() {
  const sessions: FakeSession[] = [], views: FakeView[] = [], partitions: string[] = [], destroyed: FakeView[] = [];
  const host: DshWorkbenchNativeHost = {
    createSession: (partition, options) => { partitions.push(`${partition}:${String(options.cache)}`); const s = new FakeSession(); sessions.push(s); return s as never; },
    createView: (partition) => { partitions.push(partition); const v = new FakeView(); views.push(v); return v as never; },
    destroyView: view => { destroyed.push(view as FakeView); },
  };
  return { host, sessions, views, partitions, destroyed };
}
function controllerFactory(outcomes: Array<"ok" | "reject" | "nonretryable" | "hang">) {
  let starts = 0, stops = 0;
  const snapshots: WorkbenchPresentation[] = [];
  const controller: DshWorkbenchProcessPort = {
    start: async () => {
      const outcome = outcomes[Math.min(starts, outcomes.length - 1)];
      starts += 1;
      if (outcome === "reject") return { ok: false, error: { code: "START_TIMEOUT", message: "启动超时", retryable: true }, view: { state: "failed", pid: null, origin: null, version: "0.3.0-rc.4", startedAt: null, lastError: null } };
      if (outcome === "nonretryable") return { ok: false, error: { code: "PATH_MISMATCH", message: "入口不在固定目录", retryable: false }, view: { state: "failed", pid: null, origin: null, version: "0.3.0-rc.4", startedAt: null, lastError: null } };
      return { ok: true, view: { state: "ready", pid: 99, origin, version: "0.3.0-rc.4", startedAt: "2026-12-24T09:00:00.000Z", lastError: null } };
    },
    takeEntryUrl: () => `${origin}/?token=${secret}`,
    stop: async () => { stops += 1; return { ok: true, shutdown: { exited: true, forced: false, groupGone: true, code: 0 } }; },
  };
  return { controller, snapshots, counts: () => ({ starts, stops }) };
}

test("装配创建独立非持久分区，安装请求/导航/权限/弹窗/下载栅栏并安全显示", async () => {
  const env = hostFactory();
  const c = controllerFactory(["ok"]);
  const assembly = new DshWorkbenchViewAssembly({ controller: c.controller, host: env.host, onPresentation: snapshot => c.snapshots.push(snapshot) });
  assembly.setBounds({ x: 10, y: 20, width: 2000, height: 1000 }, { width: 1000, height: 600 });
  const started = await assembly.start();
  assert.equal(started.phase, "ready");
  assert.equal(env.sessions.length, 1);
  assert.equal(env.views.length, 1);
  assert.match(env.partitions[0] ?? "", /^md-workbench-[a-f0-9-]{36}:false$/);
  assert.equal(env.partitions[1], env.partitions[0]?.split(":")[0]);
  assert.equal(env.views[0]?.webContents.loads.length, 1);
  assert.equal(env.views[0]?.webContents.loads[0]?.includes(secret), true, "only the actual navigation uses the entry URL");
  assert.equal(JSON.stringify(c.snapshots).includes(secret), false);
  assert.equal(JSON.stringify(started).includes(secret), false);
  const session = env.sessions[0]!;
  assert.equal(session.allow(`${origin}/assets/app.js`), true);
  assert.equal(session.allow("ws://127.0.0.1:43210/ws"), true);
  assert.equal(session.allow("http://127.0.0.1:43211/"), false);
  assert.equal(session.allow("https://example.test/"), false);
  assert.equal(session.allow("file:///etc/passwd"), false);
  let allowed: boolean | null = null;
  session.permissionRequest?.(null, "media", value => { allowed = value; });
  assert.equal(allowed, false);
  assert.equal(session.permissionCheck?.(null, "media", origin), false);
  assert.equal(env.views[0]?.webContents.windowOpenDenied, true);
  assert.equal(session.downloads, 1);
  assert.equal(session.downloadsPrevented, 1);
  const contents = env.views[0]!.webContents;
  contents.emit("will-navigate", "https://example.test/");
  assert.equal(contents.prevented, 1);
  contents.emit("will-navigate", `${origin}/settings`);
  contents.emit("will-redirect", "http://127.0.0.1:43211/");
  assert.equal(contents.prevented, 2);
  assert.deepEqual(env.views[0]?.bounds, { x: 10, y: 20, width: 990, height: 580 });
  assert.equal(env.views[0]?.visible, true);
  assembly.setVisible(false);
  assert.equal(env.views[0]?.visible, false);
  assert.equal(c.snapshots.at(-1)?.visible, false);
  assembly.setVisible(true);
  assert.equal(env.views[0]?.visible, true);
  const closed = await assembly.dispose();
  assert.equal(closed.phase, "idle");
  assert.equal(env.destroyed.length, 1);
  assert.equal(c.counts().stops, 1);
});

test("加载超时/失败/最终地址泄漏都显示可重试错误并清理，显式 retry 重建；不自动重启", async () => {
  for (const mode of ["reject", "hang", "wrong-origin", "token-leak"] as const) {
    const env = hostFactory();
    const c = controllerFactory(["ok"]);
    const assembly = new DshWorkbenchViewAssembly({ controller: c.controller, host: env.host, loadTimeoutMs: 20, onPresentation: snapshot => c.snapshots.push(snapshot) });
    const original = env.host.createView.bind(env.host);
    let created = 0;
    env.host.createView = partition => {
      const view = original(partition);
      created += 1;
      const fake = env.views.at(-1)!;
      if (created === 1 && view === fake) {
        if (mode === "reject" || mode === "hang") fake.webContents.outcome = mode;
        if (mode === "wrong-origin" || mode === "token-leak") {
          const load = fake.webContents.loadURL.bind(fake.webContents);
          fake.webContents.loadURL = async url => {
            await load(url);
            fake.webContents.url = mode === "wrong-origin" ? "https://evil.example/" : `${origin}/?token=${secret}`;
          };
        }
      }
      return view;
    };
    const failed = await assembly.start();
    assert.equal(failed.phase, "error", mode);
    assert.equal(failed.canRetry, true, mode);
    assert.deepEqual(failed, { phase: "error", message: mode === "wrong-origin" || mode === "token-leak" ? "官方工作台加载后的地址未通过同源或凭据检查，已停止显示。" : "官方工作台页面加载失败，可显式重试。", canRetry: true, visible: false }, mode);
    assert.equal(JSON.stringify(c.snapshots).includes(secret), false, mode);
    assert.equal(env.destroyed.length, 1, mode);
    assert.equal(c.counts().starts, 1, mode);
    assert.equal(c.counts().stops, 1, mode);
    assert.equal((await assembly.retry()).phase, "ready", `${mode} retry rebuilds once`);
    assert.equal(c.counts().starts, 2, mode);
  }
});

test("控制器启动失败按 retryable 展示，非重试错误不允许 retry；bounds交集丢弃非法区域", async () => {
  const env = hostFactory();
  const retryable = controllerFactory(["reject", "ok"]);
  const first = new DshWorkbenchViewAssembly({ controller: retryable.controller, host: env.host });
  const error = await first.start();
  assert.deepEqual(error, { phase: "error", message: "启动超时", canRetry: true, visible: false });
  assert.equal(env.views.length, 0);
  assert.equal((await first.retry()).phase, "ready");
  assert.equal(retryable.counts().starts, 2);
  await first.dispose();
  const denied = controllerFactory(["nonretryable"]);
  const second = new DshWorkbenchViewAssembly({ controller: denied.controller, host: env.host });
  const blocked = await second.start();
  assert.equal(blocked.canRetry, false);
  assert.equal((await second.retry()).phase, "error");
  assert.equal(denied.counts().starts, 1);
  assert.equal(intersectWorkbenchBounds({ x: -5, y: -2, width: 50, height: 20 }, { width: 100, height: 100 })?.x, 0);
  assert.equal(intersectWorkbenchBounds({ x: 110, y: 0, width: 10, height: 10 }, { width: 100, height: 100 }), null);
  assert.equal(intersectWorkbenchBounds({ x: Number.NaN, y: 0, width: 10, height: 10 }, { width: 100, height: 100 }), null);
});

test("就绪后渲染进程退出变为可重试错误并清理，旧视图迟到事件不影响新装配", async () => {
  const env = hostFactory();
  const c = controllerFactory(["ok"]);
  const assembly = new DshWorkbenchViewAssembly({ controller: c.controller, host: env.host });
  assembly.setBounds({ x: 0, y: 0, width: 900, height: 600 }, { width: 1000, height: 700 });
  assert.equal((await assembly.start()).phase, "ready");
  const oldContents = env.views[0]!.webContents;
  oldContents.emit("render-process-gone");
  await new Promise<void>(resolve => setImmediate(resolve));
  const failed = assembly.presentation();
  assert.equal(failed.phase, "error");
  assert.equal(failed.canRetry, true);
  assert.equal(failed.visible, false);
  assert.equal(failed.message, "官方工作台渲染进程退出，可显式重试。");
  assert.equal(env.destroyed.length, 1);
  assert.equal(c.counts().stops, 1);
  assert.equal((await assembly.retry()).phase, "ready");
  assert.equal(env.views.length, 2);
  oldContents.emit("render-process-gone");
  await new Promise<void>(resolve => setImmediate(resolve));
  assert.equal(assembly.presentation().phase, "ready", "stale view events cannot tear down the replacement");
  const closed = await assembly.dispose();
  assert.equal(closed.phase, "idle");
  assert.equal(env.destroyed.length, 2);
  assert.equal(c.counts().stops, 2);
});
