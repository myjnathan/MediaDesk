import { randomUUID } from "node:crypto";
import type { WorkbenchError, WorkbenchView } from "./dsh-workbench-controller.ts";

export interface WorkbenchRect { readonly x: number; readonly y: number; readonly width: number; readonly height: number }
export interface WorkbenchSize { readonly width: number; readonly height: number }
interface Preventable { preventDefault(): void }
export interface WorkbenchSessionPort {
  readonly webRequest: {
    onBeforeRequest(listener: (details: { readonly url: string }, callback: (response: { cancel: boolean }) => void) => void): void;
  };
  setPermissionRequestHandler(handler: (contents: unknown, permission: string, callback: (allowed: boolean) => void) => void): void;
  setPermissionCheckHandler(handler: (contents: unknown, permission: string, origin: string) => boolean): void;
  on(event: "will-download", listener: (event: Preventable) => void): unknown;
}
export interface WorkbenchWebContentsPort {
  setWindowOpenHandler(handler: () => { action: "deny" }): void;
  on(event: "will-navigate" | "will-redirect", listener: (event: Preventable, url: string) => void): unknown;
  on(event: "render-process-gone", listener: () => void): unknown;
  loadURL(url: string): Promise<void>;
  getURL(): string;
}
export interface WorkbenchViewPort {
  readonly webContents: WorkbenchWebContentsPort;
  setBounds(bounds: WorkbenchRect): void;
  setVisible(visible: boolean): void;
}
export interface DshWorkbenchNativeHost {
  createSession(partition: string, options: { readonly cache: false }): WorkbenchSessionPort;
  createView(partition: string): WorkbenchViewPort;
  destroyView(view: WorkbenchViewPort): void;
}
export interface DshWorkbenchProcessPort {
  start(): Promise<{ readonly ok: true; readonly view: WorkbenchView } | { readonly ok: false; readonly error: WorkbenchError; readonly view: WorkbenchView }>;
  takeEntryUrl(): string | null;
  stop(): Promise<{ readonly ok: boolean }>;
}
export interface WorkbenchPresentation {
  readonly phase: "idle" | "loading" | "ready" | "error";
  readonly message: string;
  readonly canRetry: boolean;
  readonly visible: boolean;
}
export interface DshWorkbenchViewAssemblyOptions {
  readonly controller: DshWorkbenchProcessPort;
  readonly host: DshWorkbenchNativeHost;
  readonly loadTimeoutMs?: number;
  readonly onPresentation?: (presentation: WorkbenchPresentation) => void;
}

const LOADING_MESSAGE = "正在加载官方创作工作台…";
const LOAD_ERROR = "官方工作台页面加载失败，可显式重试。";
const ORIGIN_ERROR = "官方工作台加载后的地址未通过同源或凭据检查，已停止显示。";

/** Intersects renderer-supplied bounds with the real host viewport; invalid input hides the view. */
export function intersectWorkbenchBounds(region: WorkbenchRect, viewport: WorkbenchSize): WorkbenchRect | null {
  const values = [region.x, region.y, region.width, region.height, viewport.width, viewport.height];
  if (!values.every(Number.isFinite) || region.width <= 0 || region.height <= 0 || viewport.width <= 0 || viewport.height <= 0) return null;
  const x = Math.max(0, Math.ceil(region.x));
  const y = Math.max(0, Math.ceil(region.y));
  const right = Math.min(Math.floor(viewport.width), Math.floor(region.x + region.width));
  const bottom = Math.min(Math.floor(viewport.height), Math.floor(region.y + region.height));
  if (right <= x || bottom <= y) return null;
  return Object.freeze({ x, y, width: right - x, height: bottom - y });
}

function isAllowedWorkbenchUrl(rawUrl: string, origin: string): boolean {
  try {
    const candidate = new URL(rawUrl);
    const allowed = new URL(origin);
    if (candidate.protocol === "http:" || candidate.protocol === "https:") return candidate.origin === allowed.origin;
    if (candidate.protocol === "ws:" || candidate.protocol === "wss:") {
      return `${candidate.protocol === "ws:" ? "http:" : "https:"}//${candidate.host}` === allowed.origin;
    }
    return false;
  } catch { return false; }
}

/** Main-process-owned WebContentsView assembly; credentials only exist transiently during first navigation. */
export class DshWorkbenchViewAssembly {
  readonly #controller: DshWorkbenchProcessPort;
  readonly #host: DshWorkbenchNativeHost;
  readonly #loadTimeoutMs: number;
  readonly #onPresentation: ((presentation: WorkbenchPresentation) => void) | undefined;
  #phase: WorkbenchPresentation["phase"] = "idle";
  #message = "";
  #canRetry = false;
  #desiredVisible = true;
  #bounds: WorkbenchRect | null = null;
  #view: WorkbenchViewPort | null = null;
  #disposed = false;
  #generation = 0;

  constructor(options: DshWorkbenchViewAssemblyOptions) {
    this.#controller = options.controller;
    this.#host = options.host;
    this.#loadTimeoutMs = options.loadTimeoutMs ?? 15_000;
    this.#onPresentation = options.onPresentation;
  }

  presentation(): WorkbenchPresentation {
    return Object.freeze({
      phase: this.#phase, message: this.#message, canRetry: this.#canRetry,
      visible: this.#phase === "ready" && this.#desiredVisible && this.#view !== null && this.#bounds !== null,
    });
  }

  async start(): Promise<WorkbenchPresentation> {
    if (this.#disposed || this.#phase === "loading" || this.#phase === "ready" || this.#phase === "error") return this.presentation();
    return this.#launch();
  }

  async retry(): Promise<WorkbenchPresentation> {
    if (this.#disposed || this.#phase !== "error" || !this.#canRetry) return this.presentation();
    return this.#launch();
  }

  /** Bounds come from renderer layout but are clamped against trusted viewport dimensions here. */
  setBounds(region: WorkbenchRect, viewport: WorkbenchSize): boolean {
    const next = intersectWorkbenchBounds(region, viewport);
    this.#bounds = next;
    const view = this.#view;
    if (view) {
      if (next) view.setBounds(next);
      view.setVisible(next !== null && this.#desiredVisible && this.#phase === "ready");
    }
    this.#emit();
    return next !== null;
  }

  /** Host modals call this first so native views never cover MediaDesk dialogs. */
  setVisible(visible: boolean): void {
    this.#desiredVisible = visible;
    const view = this.#view;
    if (view) view.setVisible(visible && this.#bounds !== null && this.#phase === "ready");
    this.#emit();
  }

  async dispose(): Promise<WorkbenchPresentation> {
    if (!this.#disposed) {
      this.#disposed = true;
      this.#generation += 1;
      await this.#destroyResources();
      this.#phase = "idle";
      this.#message = "";
      this.#canRetry = false;
      this.#emit();
    }
    return this.presentation();
  }

  async #launch(): Promise<WorkbenchPresentation> {
    const generation = ++this.#generation;
    this.#phase = "loading";
    this.#message = LOADING_MESSAGE;
    this.#canRetry = false;
    this.#emit();
    const started = await this.#controller.start();
    if (generation !== this.#generation || this.#disposed) {
      if (started.ok) await this.#controller.stop().catch(() => undefined);
      return this.presentation();
    }
    if (!started.ok) {
      this.#phase = "error";
      this.#message = started.error.message;
      this.#canRetry = started.error.retryable;
      this.#emit();
      return this.presentation();
    }
    const origin = started.view.origin;
    const entry = this.#controller.takeEntryUrl();
    if (!origin || !entry) {
      await this.#failLaunch(generation, ORIGIN_ERROR, true);
      return this.presentation();
    }
    try {
      const parsedOrigin = new URL(origin);
      if (parsedOrigin.protocol !== "http:" || parsedOrigin.hostname !== "127.0.0.1") throw Error();
      const entryUrl = new URL(entry);
      const secrets = [...entryUrl.searchParams.values(), ...entryUrl.pathname.split("/")].filter(value => value.length >= 16);
      const partition = `md-workbench-${randomUUID()}`;
      const session = this.#host.createSession(partition, { cache: false });
      const view = this.#host.createView(partition);
      this.#view = view;
      this.#installSessionGuards(session, parsedOrigin.origin);
      this.#installContentsGuards(view, parsedOrigin.origin);
      view.setVisible(false);
      view.webContents.on("render-process-gone", () => { void this.#rendererGone(view, generation); });
      await this.#withLoadTimeout(view.webContents.loadURL(entry));
      if (generation !== this.#generation || this.#disposed) return this.presentation();
      const finalUrl = new URL(view.webContents.getURL());
      if (finalUrl.origin !== parsedOrigin.origin || finalUrl.search !== "" || finalUrl.hash !== "" || secrets.some(value => finalUrl.href.includes(value))) {
        throw Error("origin");
      }
      this.#phase = "ready";
      this.#message = "";
      this.#canRetry = false;
      if (this.#bounds) view.setBounds(this.#bounds);
      view.setVisible(this.#desiredVisible && this.#bounds !== null);
      this.#emit();
      return this.presentation();
    } catch (error) {
      await this.#failLaunch(generation, error instanceof Error && error.message === "origin" ? ORIGIN_ERROR : LOAD_ERROR, true);
      return this.presentation();
    }
  }

  async #failLaunch(generation: number, message: string, canRetry: boolean): Promise<void> {
    if (generation !== this.#generation || this.#disposed) return;
    await this.#destroyResources();
    this.#phase = "error";
    this.#message = message;
    this.#canRetry = canRetry;
    this.#emit();
  }

  async #rendererGone(view: WorkbenchViewPort, generation: number): Promise<void> {
    if (view !== this.#view || generation !== this.#generation || this.#phase !== "ready") return;
    await this.#destroyResources();
    if (generation !== this.#generation) return;
    this.#phase = "error";
    this.#message = "官方工作台渲染进程退出，可显式重试。";
    this.#canRetry = true;
    this.#emit();
  }

  #installSessionGuards(session: WorkbenchSessionPort, origin: string): void {
    session.webRequest.onBeforeRequest((details, callback) => callback({ cancel: !isAllowedWorkbenchUrl(details.url, origin) }));
    session.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
    session.setPermissionCheckHandler(() => false);
    session.on("will-download", event => event.preventDefault());
  }

  #installContentsGuards(view: WorkbenchViewPort, origin: string): void {
    const guard = (event: Preventable, url: string) => { if (!isAllowedWorkbenchUrl(url, origin)) event.preventDefault(); };
    view.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    view.webContents.on("will-navigate", guard);
    view.webContents.on("will-redirect", guard);
  }

  async #withLoadTimeout(load: Promise<void>): Promise<void> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        load,
        new Promise<never>((_resolve, reject) => { timer = setTimeout(() => reject(Error("load-timeout")), this.#loadTimeoutMs); }),
      ]);
    } finally { if (timer) clearTimeout(timer); }
  }

  async #destroyResources(): Promise<void> {
    const view = this.#view;
    this.#view = null;
    if (view) {
      try { view.setVisible(false); this.#host.destroyView(view); } catch { /* process cleanup continues */ }
    }
    await this.#controller.stop().catch(() => undefined);
  }

  #emit(): void {
    if (!this.#onPresentation) return;
    try { this.#onPresentation(this.presentation()); } catch { /* presentation observer cannot break cleanup */ }
  }
}
