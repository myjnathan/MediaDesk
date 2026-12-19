// Crash-resilient isolation bridge for the Pi agent worker. When a
// utilityProcess spawner is available the agent runs out-of-process; otherwise
// it falls back transparently to an in-process executor. Main-process Vault and
// SQLite state are never touched by the worker, and a crashed worker rejects
// every in-flight promise instead of hanging the app.

export interface UtilityProcessLike {
  readonly pid?: number;
  postMessage(message: unknown, transfer?: unknown[]): void;
  on(event: "message" | "exit", listener: (...args: unknown[]) => void): void;
  kill(): boolean;
}

export interface UtilityProcessSpawner {
  fork(
    modulePath: string,
    args?: string[],
    options?: { serviceName?: string; env?: NodeJS.ProcessEnv },
  ): UtilityProcessLike;
}

export interface IsolatedWorkerRequest {
  id: string;
  method: string;
  payload?: unknown;
}

export interface IsolatedWorkerResponse {
  id: string;
  ok: boolean;
  result?: unknown;
  error?: { code: string; message: string };
}

export interface AgentWorkerBridgeOptions {
  spawner?: UtilityProcessSpawner | null;
  entryPath?: string;
  requestTimeoutMs?: number;
  maxRestarts?: number;
  fallbackExecutor?: (method: string, payload?: unknown) => Promise<unknown>;
}

const DEFAULT_TIMEOUT_MS = 30_000;
const DEFAULT_MAX_RESTARTS = 3;

class AgentWorkerError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(`${code}: ${message}`);
    this.name = "AgentWorkerError";
    this.code = code;
  }
}

interface PendingRequest {
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}
export class AgentWorkerBridge {
  readonly mode: "utility-process" | "in-process-fallback";
  readonly #spawner: UtilityProcessSpawner | null;
  readonly #entryPath: string | undefined;
  readonly #timeoutMs: number;
  readonly #maxRestarts: number;
  readonly #fallback: AgentWorkerBridgeOptions["fallbackExecutor"];
  readonly #pending = new Map<string, PendingRequest>();
  #child: UtilityProcessLike | null = null;
  #restartCount = 0;
  #nextId = 0;
  #disposed = false;

  constructor(options: AgentWorkerBridgeOptions = {}) {
    this.#spawner = options.spawner ?? null;
    this.#entryPath = options.entryPath;
    this.#timeoutMs = options.requestTimeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.#maxRestarts = Math.max(0, Math.floor(options.maxRestarts ?? DEFAULT_MAX_RESTARTS));
    this.#fallback = options.fallbackExecutor;
    this.mode = this.#spawner && this.#entryPath ? "utility-process" : "in-process-fallback";
  }

  get restartCount(): number {
    return this.#restartCount;
  }

  get isRunning(): boolean {
    return this.#child !== null;
  }

  async request<T = unknown>(method: string, payload?: unknown): Promise<T> {
    if (this.mode === "in-process-fallback") {
      if (!this.#fallback) {
        throw new AgentWorkerError("WORKER_UNAVAILABLE", "no fallback executor configured");
      }
      return (await this.#fallback(method, payload)) as T;
    }
    if (this.#disposed) {
      throw new AgentWorkerError("WORKER_DISPOSED", "agent worker bridge has been disposed");
    }
    const child = this.#ensureChild();
    const id = `req_${++this.#nextId}`;
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.#pending.delete(id);
        reject(new AgentWorkerError("WORKER_TIMEOUT", `request timed out after ${this.#timeoutMs}ms`));
      }, this.#timeoutMs);
      this.#pending.set(id, { resolve: (value) => resolve(value as T), reject, timer });
      try {
        child.postMessage({ id, method, payload } satisfies IsolatedWorkerRequest);
      } catch (error) {
        clearTimeout(timer);
        this.#pending.delete(id);
        reject(error instanceof Error ? error : new AgentWorkerError("WORKER_POST_FAILED", String(error)));
      }
    });
  }

  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    const child = this.#child;
    this.#child = null;
    if (child) {
      try {
        child.kill();
      } catch (error) {
        console.warn("Agent worker process could not be killed.", error);
      }
    }
    for (const entry of this.#pending.values()) {
      clearTimeout(entry.timer);
      entry.reject(new AgentWorkerError("WORKER_DISPOSED", "agent worker bridge has been disposed"));
    }
    this.#pending.clear();
  }

  #ensureChild(): UtilityProcessLike {
    if (this.#child) return this.#child;
    if (this.#restartCount > this.#maxRestarts) {
      throw new AgentWorkerError("WORKER_RESTART_EXHAUSTED", "agent worker restart limit exceeded");
    }
    const spawner = this.#spawner as UtilityProcessSpawner;
    const entryPath = this.#entryPath as string;
    const child = spawner.fork(entryPath, [], { serviceName: "mediadesk-agent-worker" });
    this.#child = child;
    child.on("message", (message: unknown) => this.#handleMessage(message));
    child.on("exit", (code: unknown) => this.#handleExit(typeof code === "number" ? code : 1));
    return child;
  }

  #handleMessage(message: unknown): void {
    if (!message || typeof message !== "object") return;
    const response = message as IsolatedWorkerResponse;
    if (typeof response.id !== "string") return;
    const entry = this.#pending.get(response.id);
    if (!entry) return;
    this.#pending.delete(response.id);
    clearTimeout(entry.timer);
    if (response.ok === true) return entry.resolve(response.result);
    const code = response.error?.code ?? "WORKER_ERROR";
    entry.reject(new AgentWorkerError(code, response.error?.message ?? "agent worker request failed"));
  }

  #handleExit(code: number): void {
    if (this.#disposed) return;
    this.#child = null;
    if (code !== 0) this.#restartCount += 1;
    const pending = [...this.#pending.values()];
    this.#pending.clear();
    for (const entry of pending) {
      clearTimeout(entry.timer);
      entry.reject(new AgentWorkerError("WORKER_CRASHED", `agent worker exited with code ${code}`));
    }
  }
}
