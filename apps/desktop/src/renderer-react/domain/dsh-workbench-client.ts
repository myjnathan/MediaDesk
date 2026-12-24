import type { WorkbenchPresentation } from "../../shared/dsh-workbench.ts";

export interface WorkbenchBridge {
  invoke(channel: string, payload?: unknown): Promise<unknown>;
  on?(channel: string, listener: (payload: unknown) => void): () => void;
}
export interface WorkbenchBounds { readonly x: number; readonly y: number; readonly width: number; readonly height: number }

const IDLE: WorkbenchPresentation = Object.freeze({ phase: "idle", message: "", canRetry: false, visible: false });
const CHANNEL = "dsh:workbench";
const EVENT = "dsh-workbench:presentation";
const PHASES = new Set(["idle", "loading", "ready", "error"]);
export function isWorkbenchPresentation(value: unknown): value is WorkbenchPresentation {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const candidate = value as Record<string, unknown>;
  if (Object.keys(candidate).some(key => !["phase", "message", "canRetry", "visible"].includes(key))) return false;
  return typeof candidate.phase === "string" && PHASES.has(candidate.phase) && typeof candidate.message === "string"
    && candidate.message.length <= 512 && typeof candidate.canRetry === "boolean" && typeof candidate.visible === "boolean";
}
function resultData(raw: unknown): unknown {
  if (!raw || typeof raw !== "object") throw Error("工作台连接未返回有效结果。");
  const result = raw as { ok?: unknown; data?: unknown; error?: { message?: unknown; code?: unknown } };
  if (result.ok === true) return result.data;
  const message = typeof result.error?.message === "string" && result.error.message ? result.error.message : "工作台操作未完成。";
  throw Error(message);
}
function presentationData(raw: unknown): WorkbenchPresentation {
  const data = resultData(raw);
  if (!isWorkbenchPresentation(data)) throw Error("工作台状态格式无效，已忽略。");
  return data;
}
function validBounds(bounds: WorkbenchBounds): boolean {
  return [bounds.x, bounds.y, bounds.width, bounds.height].every(Number.isFinite) && bounds.width > 0 && bounds.height > 0;
}

/** Renderer adapter: narrow IPC only; the main process owns process, origin, token and viewport. */
export class DshWorkbenchClient {
  readonly #bridge: WorkbenchBridge | undefined;
  readonly #listeners = new Set<(presentation: WorkbenchPresentation) => void>();
  #presentation = IDLE;
  #unsubscribe: (() => void) | null = null;
  #closed = false;
  #epoch = 0;
  constructor(bridge: WorkbenchBridge | undefined) { this.#bridge = bridge; }

  presentation(): WorkbenchPresentation { return this.#presentation; }
  subscribe(listener: (presentation: WorkbenchPresentation) => void): () => void {
    this.#listeners.add(listener);
    listener(this.#presentation);
    return () => { this.#listeners.delete(listener); };
  }
  async connect(): Promise<WorkbenchPresentation> {
    if (this.#closed) return this.#presentation;
    const epoch = ++this.#epoch;
    if (!this.#unsubscribe && this.#bridge?.on) {
      this.#unsubscribe = this.#bridge.on(EVENT, payload => {
        if (!this.#closed && isWorkbenchPresentation(payload)) this.#update(payload);
      });
    }
    if (!this.#bridge) return this.#presentation;
    const next = presentationData(await this.#bridge.invoke(CHANNEL, { op: "state" }));
    if (!this.#closed && epoch === this.#epoch) this.#update(next);
    return this.#presentation;
  }
  async start(): Promise<WorkbenchPresentation> { return this.#perform("start"); }
  async retry(): Promise<WorkbenchPresentation> { return this.#perform("retry"); }
  async setVisible(visible: boolean): Promise<WorkbenchPresentation> {
    return this.#perform("visible", { visible });
  }
  async layout(bounds: WorkbenchBounds): Promise<boolean> {
    if (!validBounds(bounds)) return false;
    const data = resultData(await this.#invoke({ op: "layout", bounds: { x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height } }));
    if (!data || typeof data !== "object") throw Error("工作台布局结果格式无效。");
    const response = data as { accepted?: unknown; presentation?: unknown };
    if (!isWorkbenchPresentation(response.presentation) || typeof response.accepted !== "boolean") throw Error("工作台布局结果格式无效。");
    this.#update(response.presentation);
    return response.accepted;
  }
  async dispose(): Promise<WorkbenchPresentation> {
    if (this.#closed) return this.#presentation;
    let next = IDLE;
    try {
      if (this.#bridge) next = presentationData(await this.#bridge.invoke(CHANNEL, { op: "dispose" }));
    } finally { this.#disconnect(); }
    this.#presentation = next;
    return next;
  }
  #disconnect(): void {
    this.#closed = true;
    this.#epoch += 1;
    this.#unsubscribe?.();
    this.#unsubscribe = null;
    this.#listeners.clear();
  }
  async #invoke(payload: Record<string, unknown>): Promise<unknown> {
    if (this.#closed || !this.#bridge) throw Error("工作台连接不可用。");
    return this.#bridge.invoke(CHANNEL, payload);
  }
  async #perform(op: "start" | "retry" | "visible", extra?: Record<string, unknown>): Promise<WorkbenchPresentation> {
    const next = presentationData(await this.#invoke({ op, ...extra }));
    if (!this.#closed) this.#update(next);
    return this.#presentation;
  }
  #update(next: WorkbenchPresentation): void {
    this.#presentation = Object.freeze({ phase: next.phase, message: next.message, canRetry: next.canRetry, visible: next.visible });
    for (const listener of this.#listeners) listener(this.#presentation);
  }
}
