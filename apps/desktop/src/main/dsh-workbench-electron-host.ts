import type {
  DshWorkbenchNativeHost, WorkbenchRect, WorkbenchSessionPort, WorkbenchViewPort,
} from "./dsh-workbench-view.ts";

interface NativeView {
  readonly webContents: unknown;
  setBounds(bounds: WorkbenchRect): void;
  setVisible(visible: boolean): void;
}
interface WorkbenchWindow {
  readonly contentView: {
    addChildView(view: never): void;
    removeChildView(view: never): void;
  };
}
interface ElectronHostRuntime<TView extends NativeView> {
  readonly session: { fromPartition(partition: string, options?: { cache?: boolean }): unknown };
  readonly WebContentsView: new (options: { webPreferences: {
    partition: string; sandbox: true; contextIsolation: true; nodeIntegration: false; webSecurity: true;
  } }) => TView;
}
interface ClosableContents { isDestroyed(): boolean; close(): void }

/**
 * Adapts real Electron objects to the pure view-assembly ports. The caller
 * supplies the Electron runtime and owning BrowserWindow; no renderer input
 * selects the partition, options or window.
 */
export function createElectronWorkbenchNativeHost<TView extends NativeView>(
  window: WorkbenchWindow, runtime: ElectronHostRuntime<TView>,
): DshWorkbenchNativeHost {
  const owned = new WeakMap<WorkbenchViewPort, TView>();
  return {
    createSession(partition, options) {
      return runtime.session.fromPartition(partition, { cache: options.cache }) as WorkbenchSessionPort;
    },
    createView(partition) {
      const native = new runtime.WebContentsView({ webPreferences: {
        partition, sandbox: true, contextIsolation: true, nodeIntegration: false, webSecurity: true,
      } });
      window.contentView.addChildView(native as never);
      native.setVisible(false);
      const port: WorkbenchViewPort = {
        webContents: native.webContents as WorkbenchViewPort["webContents"],
        setBounds: bounds => native.setBounds(bounds),
        setVisible: visible => native.setVisible(visible),
      };
      owned.set(port, native);
      return port;
    },
    destroyView(view) {
      const native = owned.get(view);
      if (!native) return;
      owned.delete(view);
      native.setVisible(false);
      window.contentView.removeChildView(native as never);
      const contents = native.webContents as ClosableContents;
      if (!contents.isDestroyed()) contents.close();
    },
  };
}
