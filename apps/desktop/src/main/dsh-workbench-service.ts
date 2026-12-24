import type { WorkbenchPresentation } from "../shared/dsh-workbench.ts";
import { DshWorkbenchViewAssembly } from "./dsh-workbench-view.ts";
import type { DshWorkbenchNativeHost, DshWorkbenchProcessPort, WorkbenchRect, WorkbenchSize } from "./dsh-workbench-view.ts";
import type { DshWorkbenchControlPort } from "./handlers-dsh-workbench.ts";

export interface DshWorkbenchRuntimeOptions {
  readonly createController: () => DshWorkbenchProcessPort;
  readonly host: DshWorkbenchNativeHost;
  readonly publish: (presentation: WorkbenchPresentation) => void;
  readonly loadTimeoutMs?: number;
}

const IDLE: WorkbenchPresentation = Object.freeze({
  phase: "idle", message: "", canRetry: false, visible: false,
});

/**
 * Lazily owns one workbench assembly for the live main window. No credentials,
 * process or temporary directory exist until an explicit start/retry call.
 */
export class DshWorkbenchRuntime implements DshWorkbenchControlPort {
  readonly #options: DshWorkbenchRuntimeOptions;
  #assembly: DshWorkbenchViewAssembly | null = null;
  #pendingBounds: { readonly region: WorkbenchRect; readonly viewport: WorkbenchSize } | null = null;
  #pendingVisible: boolean | null = null;
  #creating = false;
  #queue: Promise<void> = Promise.resolve();

  constructor(options: DshWorkbenchRuntimeOptions) { this.#options = options; }

  presentation(): WorkbenchPresentation {
    return this.#assembly?.presentation() ?? IDLE;
  }

  async start(): Promise<WorkbenchPresentation> {
    return this.#enqueue(async () => this.#startNow());
  }

  async #startNow(): Promise<WorkbenchPresentation> {
    const assembly = this.#ensure();
    return assembly ? assembly.start() : this.#creatingFailure();
  }

  async retry(): Promise<WorkbenchPresentation> {
    return this.#enqueue(async () => this.#assembly ? this.#assembly.retry() : this.presentation());
  }

  setBounds(region: WorkbenchRect, viewport: WorkbenchSize): boolean {
    this.#pendingBounds = { region: { ...region }, viewport: { ...viewport } };
    return this.#assembly?.setBounds(region, viewport) ?? false;
  }

  setVisible(visible: boolean): void {
    this.#pendingVisible = visible;
    this.#assembly?.setVisible(visible);
  }

  async dispose(): Promise<WorkbenchPresentation> {
    return this.#enqueue(async () => {
      const assembly = this.#assembly;
      if (assembly) {
        const presentation = await assembly.dispose();
        this.#assembly = null;
        return presentation;
      }
      this.#pendingBounds = null;
      this.#pendingVisible = null;
      return IDLE;
    });
  }

  #enqueue<T>(operation: () => Promise<T>): Promise<T> {
    const pending = this.#queue.then(operation, operation);
    this.#queue = pending.then(() => undefined, () => undefined);
    return pending;
  }

  #ensure(): DshWorkbenchViewAssembly | null {
    if (this.#assembly || this.#creating) return this.#assembly;
    this.#creating = true;
    try {
      const assembly = new DshWorkbenchViewAssembly({
        controller: this.#options.createController(), host: this.#options.host,
        ...(this.#options.loadTimeoutMs === undefined ? {} : { loadTimeoutMs: this.#options.loadTimeoutMs }),
        onPresentation: presentation => { try { this.#options.publish(presentation); } catch { /* renderer loss cannot break cleanup */ } },
      });
      this.#assembly = assembly;
      if (this.#pendingVisible !== null) assembly.setVisible(this.#pendingVisible);
      if (this.#pendingBounds) assembly.setBounds(this.#pendingBounds.region, this.#pendingBounds.viewport);
      this.#pendingVisible = null;
      this.#pendingBounds = null;
      return assembly;
    } catch {
      this.#pendingBounds = null;
      this.#pendingVisible = null;
      return null;
    } finally { this.#creating = false; }
  }

  async #creatingFailure(): Promise<WorkbenchPresentation> {
    await this.#options.publish(Object.freeze({ phase: "error", message: "无法初始化官方工作台装配；未启动进程，请检查固定运行时。", canRetry: false, visible: false }));
    return this.presentation();
  }
}
