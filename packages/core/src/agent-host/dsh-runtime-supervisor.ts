import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { createInterface } from "node:readline";

export type DshRuntimeState = "idle" | "starting" | "ready" | "closing" | "exited" | "failed";

export interface DshInitializeParams {
  readonly cwd: string;
  readonly provider: string;
  readonly model: string;
  readonly maxTokens?: number;
  readonly approvalRequests?: boolean;
}

export interface DshRuntimeExit {
  readonly code: number | null;
  readonly signal: NodeJS.Signals | null;
  readonly graceful: boolean;
}

export interface DshRuntimeLaunchOptions {
  readonly nodePath: string;
  readonly entryPath: string;
  readonly runtimeHome: string;
  readonly cwd: string;
  readonly initialize: DshInitializeParams;
  readonly profile?: string;
  readonly patchFiles?: readonly string[];
  readonly explicitEnv?: Readonly<Record<string, string>>;
  readonly baseEnv?: NodeJS.ProcessEnv;
  readonly requestTimeoutMs?: number;
  readonly shutdownTimeoutMs?: number;
  readonly onNotification?: (method: string, params: unknown) => void;
  readonly onServerRequest?: (method: string, params: unknown) => Promise<unknown>;
}

class DshRuntimeError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = "DshRuntimeError";
    this.code = code;
  }
}

interface PendingRequest {
  readonly resolve: (value: unknown) => void;
  readonly reject: (reason: Error) => void;
  readonly timer: NodeJS.Timeout;
}

const DEFAULT_REQUEST_TIMEOUT_MS = 30_000;
const DEFAULT_SHUTDOWN_TIMEOUT_MS = 5_000;
const MAX_CAPTURE_LINES = 8;
const PROTECTED_ENV_KEYS = new Set(["HOME", "DSH_HOME", "XDG_CONFIG_HOME", "XDG_CACHE_HOME", "XDG_DATA_HOME", "XDG_STATE_HOME"]);
const PROVIDER_PREFIX = /^(?:DEEPSEEK|OPENAI|ANTHROPIC|GEMINI|GOOGLE|OPENROUTER|AZURE|QWEN|MOONSHOT|DASHSCOPE|XAI|GROQ|MISTRAL|COHERE|PERPLEXITY|TOGETHER|FIREWORKS|MINIMAX|SILICONFLOW|VOLCENGINE|ARK|BAILIAN|HUGGINGFACE)_/i;
const SENSITIVE_KEY = /^(?:NODE_OPTIONS|ELECTRON_RUN_AS_NODE)$|(?:^|_)(?:API_KEY|ACCESS_KEY|SECRET|TOKEN|PASSWORD|CREDENTIAL|CREDENTIALS)(?:_|$)/i;
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

/** Build a child-only environment. Inherited provider secrets never cross the process boundary. */
export function buildDshRuntimeEnvironment(options: {
  readonly runtimeHome: string;
  readonly baseEnv?: NodeJS.ProcessEnv;
  readonly explicitEnv?: Readonly<Record<string, string>>;
}): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(options.baseEnv ?? process.env)) {
    if (value === undefined || SENSITIVE_KEY.test(key) || PROVIDER_PREFIX.test(key)) continue;
    env[key] = value;
  }
  for (const [key, value] of Object.entries(options.explicitEnv ?? {})) {
    if (!PROTECTED_ENV_KEYS.has(key.toUpperCase())) env[key] = value;
  }
  const home = options.runtimeHome;
  Object.assign(env, {
    HOME: home,
    DSH_HOME: home,
    XDG_CONFIG_HOME: path.join(home, ".config"),
    XDG_CACHE_HOME: path.join(home, ".cache"),
    XDG_DATA_HOME: path.join(home, ".local", "share"),
    XDG_STATE_HOME: path.join(home, ".local", "state"),
    NO_COLOR: "1",
    DSH_TELEMETRY_MODE: "DISABLED",
    DSH_TELEMETRY_DISABLED: "1",
  });
  return env;
}

/**
 * Supervises one official DSH SDK stdio process. It transports frames and owns
 * process lifecycle only; the official runtime owns agents, tools and sessions.
 */
export class DshRuntimeSupervisor {
  readonly #options: DshRuntimeLaunchOptions;
  readonly #pending = new Map<number, PendingRequest>();
  readonly #waiters = new Set<(info: { code: number | null; signal: NodeJS.Signals | null }) => void>();
  readonly #stderrTail: string[] = [];
  #child: ChildProcessWithoutNullStreams | null = null;
  #state: DshRuntimeState = "idle";
  #nextId = 1;
  #exitInfo: { code: number | null; signal: NodeJS.Signals | null } | null = null;
  #shutdownPromise: Promise<DshRuntimeExit> | null = null;
  #protocolErrors = 0;
  #callbackFailures = 0;

  constructor(options: DshRuntimeLaunchOptions) {
    this.#options = options;
  }

  get state(): DshRuntimeState { return this.#state; }
  get protocolErrorCount(): number { return this.#protocolErrors; }
  get callbackFailureCount(): number { return this.#callbackFailures; }
  get stderrTail(): readonly string[] { return [...this.#stderrTail]; }

  async start(): Promise<unknown> {
    if (this.#state !== "idle") throw new DshRuntimeError("DSH_RUNTIME_ALREADY_STARTED", "runtime supervisor can only start once");
    const options = this.#options;
    mkdirSync(options.runtimeHome, { recursive: true, mode: 0o700 });
    mkdirSync(options.cwd, { recursive: true });
    const env = buildDshRuntimeEnvironment({ runtimeHome: options.runtimeHome, baseEnv: options.baseEnv, explicitEnv: options.explicitEnv });
    env.PATH = [path.dirname(options.nodePath), env.PATH].filter(Boolean).join(path.delimiter);
    const args = [options.entryPath, "--profile", options.profile ?? "sdk"];
    for (const patch of options.patchFiles ?? []) args.push("--patch", patch);
    this.#state = "starting";
    let child: ChildProcessWithoutNullStreams;
    try {
      child = spawn(options.nodePath, args, { cwd: options.cwd, env, stdio: ["pipe", "pipe", "pipe"], shell: false, windowsHide: true });
    } catch (error) {
      this.#state = "failed";
      throw new DshRuntimeError("DSH_RUNTIME_SPAWN_FAILED", error instanceof Error ? error.message : "runtime spawn failed");
    }
    this.#child = child;
    child.once("exit", (code, signal) => { this.#onExit(code, signal); });
    child.once("error", (error) => { this.#onProcessError(error); });
    createInterface({ input: child.stdout, crlfDelay: Infinity }).on("line", (line) => { this.#onLine(line); });
    createInterface({ input: child.stderr, crlfDelay: Infinity }).on("line", (line) => {
      const safe = line.trim().slice(0, 400);
      if (!safe) return;
      this.#stderrTail.push(safe);
      if (this.#stderrTail.length > MAX_CAPTURE_LINES) this.#stderrTail.shift();
    });
    try {
      const initialized = await this.#rpc<unknown>("initialize", options.initialize, options.requestTimeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS);
      this.#state = "ready";
      return initialized;
    } catch (error) {
      if (!this.#exitInfo) {
        this.#state = "closing";
        child.kill("SIGTERM");
        if (!await this.#exitedWithin(250)) child.kill("SIGKILL");
        await this.#exitedWithin(250);
      }
      this.#state = "exited";
      throw error;
    }
  }

  async request<T = unknown>(method: string, params?: unknown, timeoutMs = this.#options.requestTimeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS): Promise<T> {
    if (this.#state !== "ready") throw new DshRuntimeError("DSH_RUNTIME_NOT_READY", `runtime is ${this.#state}`);
    return this.#rpc<T>(method, params, timeoutMs);
  }

  /** Graceful official shutdown first; bounded process termination is only a fallback. */
  shutdown(timeoutMs = this.#options.shutdownTimeoutMs ?? DEFAULT_SHUTDOWN_TIMEOUT_MS): Promise<DshRuntimeExit> {
    if (this.#shutdownPromise) return this.#shutdownPromise;
    this.#shutdownPromise = this.#performShutdown(timeoutMs);
    return this.#shutdownPromise;
  }

  async #performShutdown(timeoutMs: number): Promise<DshRuntimeExit> {
    if (this.#state === "idle") {
      this.#state = "exited";
      return { code: 0, signal: null, graceful: true };
    }
    if (this.#exitInfo) return this.#settledExit(this.#exitInfo);
    const child = this.#child;
    if (!child) {
      this.#state = "failed";
      return { code: null, signal: null, graceful: false };
    }
    const bounded = Number.isFinite(timeoutMs) && timeoutMs > 0 ? timeoutMs : DEFAULT_SHUTDOWN_TIMEOUT_MS;
    const deadline = Date.now() + bounded;
    this.#state = "closing";
    let acknowledged = false;
    try {
      await this.#rpc("shutdown", undefined, bounded);
      acknowledged = true;
    } catch (error) {
      if (!(error instanceof DshRuntimeError) || !["DSH_REQUEST_TIMEOUT", "DSH_RUNTIME_EXITED"].includes(error.code)) throw error;
    }
    if (!this.#exitInfo && !await this.#exitedWithin(Math.max(0, deadline - Date.now()))) {
      child.kill("SIGTERM");
      if (!await this.#exitedWithin(Math.min(500, Math.max(50, bounded)))) child.kill("SIGKILL");
      await this.#exitedWithin(1_000);
    }
    const info = this.#exitInfo ?? { code: child.exitCode, signal: child.signalCode };
    this.#state = "exited";
    return { ...info, graceful: acknowledged && info.code === 0 };
  }

  #settledExit(info: { code: number | null; signal: NodeJS.Signals | null }): DshRuntimeExit {
    return { ...info, graceful: false };
  }

  #rpc<T>(method: string, params: unknown, timeoutMs: number): Promise<T> {
    const child = this.#child;
    if (!child || this.#exitInfo || !child.stdin.writable) {
      return Promise.reject(new DshRuntimeError("DSH_RUNTIME_NOT_READY", "runtime stdin is unavailable"));
    }
    const id = this.#nextId++;
    return new Promise<T>((resolve, reject) => {
      const bounded = Number.isFinite(timeoutMs) && timeoutMs > 0 ? timeoutMs : DEFAULT_REQUEST_TIMEOUT_MS;
      const timer = setTimeout(() => {
        if (!this.#pending.delete(id)) return;
        reject(new DshRuntimeError("DSH_REQUEST_TIMEOUT", `runtime request ${id} timed out`));
      }, bounded);
      this.#pending.set(id, { resolve: (value) => resolve(value as T), reject, timer });
      try {
        child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, ...(params === undefined ? {} : { params }) }) + "\n");
      } catch (error) {
        clearTimeout(timer);
        this.#pending.delete(id);
        reject(new DshRuntimeError("DSH_RUNTIME_WRITE_FAILED", error instanceof Error ? error.message : "runtime write failed"));
      }
    });
  }

  #onLine(line: string): void {
    if (!line.trim()) return;
    let parsed: unknown;
    try { parsed = JSON.parse(line); } catch { this.#protocolErrors += 1; return; }
    if (!isRecord(parsed)) { this.#protocolErrors += 1; return; }
    const id = parsed.id;
    const method = parsed.method;
    if ((typeof id === "number" || typeof id === "string") && typeof method !== "string") {
      if (typeof id !== "number") return;
      const pending = this.#pending.get(id);
      if (!pending) return;
      clearTimeout(pending.timer);
      this.#pending.delete(id);
      if (isRecord(parsed.error)) pending.reject(new DshRuntimeError("DSH_RPC_ERROR", String(parsed.error.message ?? "runtime request failed").slice(0, 500)));
      else pending.resolve(parsed.result);
      return;
    }
    if (typeof method !== "string") { this.#protocolErrors += 1; return; }
    if (id !== undefined) { void this.#answerServerRequest(id, method, parsed.params); return; }
    if (!this.#options.onNotification) return;
    try { this.#options.onNotification(method, parsed.params); } catch { this.#callbackFailures += 1; }
  }

  async #answerServerRequest(id: unknown, method: string, params: unknown): Promise<void> {
    if (typeof id !== "number" && typeof id !== "string") return;
    const send = (frame: Record<string, unknown>) => {
      const child = this.#child;
      if (child && !this.#exitInfo && child.stdin.writable) child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, ...frame }) + "\n");
    };
    try {
      if (this.#options.onServerRequest) send({ result: await this.#options.onServerRequest(method, params) });
      else if (method === "approval/request") send({ result: { outcome: "rejected" } });
      else if (method === "user-question/ask") send({ result: { cancelled: true } });
      else send({ error: { code: -32601, message: "host does not implement this request" } });
    } catch {
      this.#callbackFailures += 1;
      if (method === "approval/request") send({ result: { outcome: "rejected" } });
      else if (method === "user-question/ask") send({ result: { cancelled: true } });
      else send({ error: { code: -32000, message: "host request handler failed" } });
    }
  }

  #onExit(code: number | null, signal: NodeJS.Signals | null): void {
    if (this.#exitInfo) return;
    this.#exitInfo = { code, signal };
    this.#state = this.#state === "failed" ? "failed" : "exited";
    this.#rejectPending("DSH_RUNTIME_EXITED", "runtime process exited before replying");
    const info = this.#exitInfo;
    for (const waiter of this.#waiters) waiter(info);
    this.#waiters.clear();
  }

  #onProcessError(error: Error): void {
    if (this.#exitInfo) return;
    this.#exitInfo = { code: null, signal: null };
    this.#state = "failed";
    this.#rejectPending("DSH_RUNTIME_SPAWN_FAILED", error.message);
    for (const waiter of this.#waiters) waiter(this.#exitInfo);
    this.#waiters.clear();
  }

  #rejectPending(code: string, message: string): void {
    for (const pending of this.#pending.values()) {
      clearTimeout(pending.timer);
      pending.reject(new DshRuntimeError(code, message));
    }
    this.#pending.clear();
  }

  #exitedWithin(milliseconds: number): Promise<boolean> {
    if (this.#exitInfo) return Promise.resolve(true);
    if (milliseconds <= 0) return Promise.resolve(false);
    return new Promise<boolean>((resolve) => {
      const done = (exited: boolean) => {
        clearTimeout(timer);
        this.#waiters.delete(waiter);
        resolve(exited);
      };
      const waiter = (info: { code: number | null; signal: NodeJS.Signals | null }) => { void info; done(true); };
      const timer = setTimeout(() => { done(false); }, milliseconds);
      this.#waiters.add(waiter);
    });
  }
}
