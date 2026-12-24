import assert from "node:assert/strict";
import test from "node:test";
import { createElectronWorkbenchNativeHost } from "../apps/desktop/src/main/dsh-workbench-electron-host.ts";

class NativeContents {
  destroyed = false;
  closes = 0;
  isDestroyed() { return this.destroyed; }
  close() { this.closes += 1; this.destroyed = true; }
}
class NativeView {
  static created: NativeView[] = [];
  static fail = false;
  webContents = new NativeContents();
  readonly options: { webPreferences: Record<string, unknown> };
  bounds: { x: number; y: number; width: number; height: number } | null = null;
  visible = true;
  constructor(options: { webPreferences: Record<string, unknown> }) {
    this.options = options;
    if (NativeView.fail) throw Error("native view fixture failure");
    NativeView.created.push(this);
  }
  setBounds(bounds: { x: number; y: number; width: number; height: number }) { this.bounds = bounds; }
  setVisible(visible: boolean) { this.visible = visible; }
}
function fixture() {
  NativeView.created = [];
  NativeView.fail = false;
  const calls: string[] = [];
  const added: NativeView[] = [];
  const removed: NativeView[] = [];
  const sessions: Array<{ partition: string; options?: { cache?: boolean } }> = [];
  const sessionObject = { marker: "fake-session" };
  const runtime = {
    session: { fromPartition(partition: string, options?: { cache?: boolean }) { sessions.push({ partition, options }); return sessionObject; } },
    WebContentsView: NativeView,
  };
  const window = { contentView: {
    addChildView(view: NativeView) { calls.push("add"); added.push(view); },
    removeChildView(view: NativeView) { calls.push("remove"); removed.push(view); },
  } };
  return { runtime, window, calls, added, removed, sessions, sessionObject };
}

test("Electron适配器固定安全webPreferences、使用非持久session并委托显隐与bounds", () => {
  const f = fixture();
  const host = createElectronWorkbenchNativeHost(f.window, f.runtime);
  const session = host.createSession("md-workbench-fixture", { cache: false });
  assert.equal(session, f.sessionObject);
  assert.deepEqual(f.sessions, [{ partition: "md-workbench-fixture", options: { cache: false } }]);
  const view = host.createView("md-workbench-fixture");
  const native = f.added[0]!;
  assert.deepEqual(native.options, { webPreferences: {
    partition: "md-workbench-fixture", sandbox: true, contextIsolation: true, nodeIntegration: false, webSecurity: true,
  } });
  assert.equal(native.visible, false, "new native view starts hidden");
  assert.equal(view.webContents, native.webContents);
  view.setBounds({ x: 1, y: 2, width: 300, height: 200 });
  assert.deepEqual(native.bounds, { x: 1, y: 2, width: 300, height: 200 });
  view.setVisible(true);
  assert.equal(native.visible, true);
});

test("销毁只处理自己创建的view：先隐藏移除再关闭一次，重复或未知view无副作用", () => {
  const f = fixture();
  const host = createElectronWorkbenchNativeHost(f.window, f.runtime);
  const view = host.createView("p1");
  const native = f.added[0]!;
  host.destroyView(view);
  assert.equal(native.visible, false);
  assert.deepEqual(f.calls, ["add", "remove"]);
  assert.deepEqual(f.removed, [native]);
  assert.equal(native.webContents.closes, 1);
  host.destroyView(view);
  host.destroyView({} as never);
  assert.equal(f.removed.length, 1);
  assert.equal(native.webContents.closes, 1);
  const alreadyClosed = host.createView("p2");
  const second = f.added[1]!;
  second.webContents.isDestroyed = () => true;
  host.destroyView(alreadyClosed);
  assert.equal(f.removed.length, 2);
  assert.equal(second.webContents.closes, 0);
});
