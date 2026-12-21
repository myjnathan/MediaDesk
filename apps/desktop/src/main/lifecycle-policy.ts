export interface LifecycleWindow {
  isDestroyed(): boolean;
  isVisible(): boolean;
  isFocused(): boolean;
  isMinimized(): boolean;
  hide(): void;
  show(): void;
  focus(): void;
}

export interface LifecycleTeardown {
  stopScheduler(): void;
  stopDelegates(): void | Promise<void>;
  closeServices(): void | Promise<void>;
  exit(): void;
}

export interface DesktopLifecycleOptions {
  e2e?: boolean;
  window: LifecycleWindow;
  teardown: LifecycleTeardown;
  saveBounds?: () => void;
  onError?: (message: string, error: unknown) => void;
}

export type CloseOutcome = "hidden" | "closing";

/**
 * Window-close vs full-quit state machine.
 * - Normal desktop runs hide the window on close so background work survives.
 * - E2E runs and explicit quits close normally and tear down once.
 */
export class DesktopLifecycle {
  readonly #e2e: boolean;
  readonly #window: LifecycleWindow;
  readonly #teardown: LifecycleTeardown;
  readonly #saveBounds: () => void;
  readonly #onError: (message: string, error: unknown) => void;
  #quitting = false;
  #focusEpoch = 0;
  #schedulerStopped = false;
  #teardownPromise: Promise<void> | null = null;
  #teardownComplete = false;

  constructor(options: DesktopLifecycleOptions) {
    this.#e2e = options.e2e === true;
    this.#window = options.window;
    this.#teardown = options.teardown;
    this.#saveBounds = options.saveBounds ?? (() => undefined);
    this.#onError =
      options.onError ??
      ((message, error) => {
        console.warn(message, error instanceof Error ? error.message : "unknown");
      });
  }

  get e2e(): boolean {
    return this.#e2e;
  }

  get quitting(): boolean {
    return this.#quitting;
  }

  get focusEpoch(): number {
    return this.#focusEpoch;
  }

  get teardownComplete(): boolean {
    return this.#teardownComplete;
  }

  get tearingDown(): boolean {
    return this.#teardownPromise !== null;
  }

  onBeforeQuit(): void {
    this.#quitting = true;
  }

  onTrayQuit(): void {
    this.#quitting = true;
  }

  /** Returns true when the window is live and has been restored. */
  onTrayRestore(): boolean {
    return this.activate();
  }

  onActivate(): boolean {
    return this.activate();
  }

  activate(): boolean {
    if (this.#window.isDestroyed()) return false;
    this.#window.show();
    this.#window.focus();
    return true;
  }

  onWindowClose(event: { preventDefault(): void }): CloseOutcome {
    this.#saveBounds();
    if (!this.#e2e && !this.#quitting) {
      event.preventDefault();
      this.#window.hide();
      return "hidden";
    }
    this.#stopScheduler();
    return "closing";
  }

  onWindowClosed(): Promise<void> {
    return this.#runTeardown();
  }

  interrupt(): number {
    this.#focusEpoch += 1;
    return this.#focusEpoch;
  }

  focusToken(): number | null {
    const win = this.#window;
    if (win.isDestroyed() || !win.isVisible() || !win.isFocused() || win.isMinimized()) {
      return null;
    }
    return this.#focusEpoch;
  }

  #stopScheduler(): void {
    if (this.#schedulerStopped) return;
    this.#schedulerStopped = true;
    this.#teardown.stopScheduler();
  }

  #runTeardown(): Promise<void> {
    if (this.#teardownPromise) return this.#teardownPromise;
    this.#teardownPromise = (async () => {
      this.#stopScheduler();
      try {
        await this.#teardown.stopDelegates();
      } catch (error) {
        this.#onError("Background delegates failed to stop:", error);
      }
      try {
        await this.#teardown.closeServices();
      } catch (error) {
        this.#onError("Desktop services failed to close:", error);
      }
      this.#teardownComplete = true;
      this.#teardown.exit();
    })();
    return this.#teardownPromise;
  }
}
