import { execFileSync, spawn, type ChildProcess, type SpawnOptions } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { prepareDshWorkbenchExtension } from "./dsh-workbench-extension.ts";
import {
  PINNED_DSH_RUNTIME, validatePinnedDshRuntime,
  type DshRuntimePaths, type RuntimeValidationCode,
} from "./dsh-workbench-runtime.ts";

type WorkbenchFailureCode = RuntimeValidationCode
  | "ALREADY_RUNNING" | "SPAWN_FAILED" | "START_TIMEOUT" | "PROCESS_EXITED"
  | "UNEXPECTED_ENTRY" | "NOT_READY" | "HEALTH_UNREACHABLE" | "HEALTH_FAILED" | "STOP_INCOMPLETE" | "EXTENSION_SETUP_FAILED";

export interface WorkbenchError {
  readonly code: WorkbenchFailureCode;
  readonly message: string;
  readonly retryable: boolean;
}

export interface WorkbenchView {
  readonly state: "stopped" | "starting" | "ready" | "stopping" | "failed";
  readonly pid: number | null;
  readonly origin: string | null;
  readonly version: string;
  readonly startedAt: string | null;
  readonly lastError: WorkbenchError | null;
}

export interface WorkbenchShutdown {
  readonly exited: boolean;
  readonly forced: boolean;
  readonly groupGone: boolean;
  readonly code: number | null;
}

type StartResult = { readonly ok: true; readonly view: WorkbenchView } | { readonly ok: false; readonly error: WorkbenchError; readonly view: WorkbenchView };
type HealthResult = { readonly ok: true; readonly status: number } | { readonly ok: false; readonly error: WorkbenchError };
export interface StopResult {
  readonly ok: boolean;
  readonly shutdown: WorkbenchShutdown;
  readonly error?: WorkbenchError;
}

type SpawnImpl = (command: string, args: readonly string[], options: SpawnOptions) => ChildProcess;
type KillImpl = (pid: number, signal: "SIGTERM" | "SIGKILL") => void;
type AliveImpl = (pid: number) => boolean;
type FetchImpl = (input: string, init?: RequestInit) => Promise<Response>;

export interface DshWorkbenchControllerOptions {
  readonly resourcesRoot: string;
  readonly paths: DshRuntimePaths;
  readonly dataParent?: string;
  readonly startupTimeoutMs?: number;
  readonly stopTimeoutMs?: number;
  readonly healthTimeoutMs?: number;
  readonly extensionSource?: string;
  readonly spawn?: SpawnImpl;
  readonly killGroup?: KillImpl;
  readonly groupAlive?: AliveImpl;
  readonly fetch?: FetchImpl;
  readonly now?: () => Date;
}

class WorkbenchFailure extends Error {
  readonly code: WorkbenchFailureCode;
  readonly retryable: boolean;
  constructor(code: WorkbenchFailureCode, message: string, retryable: boolean) {
    super(message);
    this.code = code;
    this.retryable = retryable;
  }
}

const activeResources = new Set<string>();
const delay = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));
const ANSI_COLOR = new RegExp(`${String.fromCharCode(27)}\\[[0-?]*[ -/]*[@-~]`, "g");

function defaultKillGroup(pid: number, signal: "SIGTERM" | "SIGKILL"): void {
  try { process.kill(process.platform === "win32" ? pid : -pid, signal); }
  catch (error) { if ((error as NodeJS.ErrnoException).code !== "ESRCH") { /* wait/group probe reports the outcome */ } }
}

const PS_PATH = ["/bin/ps", "/usr/bin/ps"].find(candidate => existsSync(candidate)) ?? "ps";

export function defaultGroupAlive(pid: number): boolean {
  if (process.platform === "win32") {
    try { process.kill(pid, 0); return true; } catch { return false; }
  }
  try {
    const table = execFileSync(PS_PATH, ["-axo", "pid=,pgid=,stat="], { encoding: "utf8", timeout: 2_000 });
    return table.split("\n").some(line => {
      const match = /^\s*(\d+)\s+(\d+)\s+(\S+)/.exec(line);
      return match !== null && Number(match[2]) === pid && !match[3].startsWith("Z");
    });
  } catch { return true; }
}

function frozenError(code: WorkbenchFailureCode, message: string, retryable: boolean): WorkbenchError {
  return Object.freeze({ code, message, retryable });
}

function safeMessage(error: unknown): string {
  if (error instanceof WorkbenchFailure) return error.message;
  return "官方工作台进程启动失败；未自动重启或回退到旧 Harness。";
}

/**
 * Owns exactly one official DSH Web process. It has no Electron or renderer
 * dependency: session/view assembly remains a separate main-process slice.
 * Startup credentials never enter views, errors or serialized reports.
 */
export class DshWorkbenchController {
  readonly #resourcesRoot: string;
  readonly #resourcesKey: string;
  readonly #paths: DshRuntimePaths;
  readonly #dataParent: string;
  readonly #startupTimeoutMs: number;
  readonly #stopTimeoutMs: number;
  readonly #healthTimeoutMs: number;
  readonly #extensionSource: string | undefined;
  readonly #spawn: SpawnImpl;
  readonly #killGroup: KillImpl;
  readonly #groupAlive: AliveImpl;
  readonly #fetch: FetchImpl;
  readonly #now: () => Date;
  #state: WorkbenchView["state"] = "stopped";
  #child: ChildProcess | null = null;
  #temp: string | null = null;
  #origin: string | null = null;
  #entryUrl: string | null = null;
  #startedAt: string | null = null;
  #lastError: WorkbenchError | null = null;
  #exited = false;
  #exitCode: number | null = null;

  constructor(options: DshWorkbenchControllerOptions) {
    this.#resourcesRoot = path.resolve(options.resourcesRoot);
    this.#resourcesKey = this.#resourcesRoot;
    this.#paths = options.paths;
    this.#dataParent = options.dataParent ?? os.tmpdir();
    this.#startupTimeoutMs = options.startupTimeoutMs ?? 20_000;
    this.#stopTimeoutMs = options.stopTimeoutMs ?? 5_000;
    this.#healthTimeoutMs = options.healthTimeoutMs ?? 2_500;
    this.#extensionSource = options.extensionSource;
    this.#spawn = options.spawn ?? ((command, args, spawnOptions) => spawn(command, [...args], spawnOptions));
    this.#killGroup = options.killGroup ?? defaultKillGroup;
    this.#groupAlive = options.groupAlive ?? defaultGroupAlive;
    this.#fetch = options.fetch ?? fetch;
    this.#now = options.now ?? (() => new Date());
  }

  view(): WorkbenchView {
    const pid = typeof this.#child?.pid === "number" ? this.#child.pid : null;
    return Object.freeze({ state: this.#state, pid, origin: this.#state === "ready" ? this.#origin : null,
      version: PINNED_DSH_RUNTIME.dshVersion, startedAt: this.#startedAt, lastError: this.#lastError });
  }

  /** Hands the entry to the trusted main-process navigation once; never serialize it. */
  takeEntryUrl(): string | null {
    const value = this.#state === "ready" ? this.#entryUrl : null;
    this.#entryUrl = null;
    return value;
  }

  async start(): Promise<StartResult> {
    if (this.#state === "starting" || this.#state === "ready" || this.#state === "stopping" || activeResources.has(this.#resourcesKey)) {
      const error = this.#record("ALREADY_RUNNING", "该工作台已在运行；同一时间只允许一个官方进程。", false);
      return Object.freeze({ ok: false, error, view: this.view() });
    }
    const validation = validatePinnedDshRuntime(this.#resourcesRoot, this.#paths);
    if (!validation.ok) {
      const error = this.#record(validation.code, validation.message, false);
      return Object.freeze({ ok: false, error, view: this.view() });
    }
    activeResources.add(this.#resourcesKey);
    this.#state = "starting";
    this.#lastError = null;
    this.#origin = null;
    this.#entryUrl = null;
    this.#startedAt = null;
    this.#exited = false;
    this.#exitCode = null;
    try {
      this.#temp = await mkdtemp(path.join(this.#dataParent, "md-workbench-"));
      const env = this.#cleanEnvironment(this.#temp);
      let extensionArgs: string[] = [];
      if (this.#extensionSource) {
        try {
          const prepared = await prepareDshWorkbenchExtension({ nodePath: this.#paths.nodePath, entryPath: this.#paths.entryPath,
            extensionSource: this.#extensionSource, env, cwd: this.#temp, timeoutMs: Math.min(this.#startupTimeoutMs, 10_000) });
          extensionArgs = ["--patch", prepared.patchPath];
        } catch { throw new WorkbenchFailure("EXTENSION_SETUP_FAILED", "官方工作台只读扩展初始化失败；未启动该进程，可显式重试。", true); }
      }
      const child = this.#spawn(this.#paths.nodePath, [this.#paths.entryPath, "--profile", "web", ...extensionArgs, "--no-open", "--host", "127.0.0.1", "--port", "0"],
        { cwd: this.#temp, env, detached: process.platform !== "win32", shell: false, stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
      this.#child = child;
      child.once("exit", (code: number | null) => {
        this.#exited = true;
        this.#exitCode = code;
        if (this.#state === "ready") {
          this.#entryUrl = null;
          this.#state = "failed";
          this.#lastError = frozenError("PROCESS_EXITED", `官方工作台进程意外退出（${code === null ? "信号" : code}）；未自动重启。`, true);
        }
      });
      const origin = await this.#waitForEntry(child);
      this.#origin = origin;
      this.#startedAt = this.#now().toISOString();
      this.#state = "ready";
      return Object.freeze({ ok: true, view: this.view() });
    } catch (error) {
      const code = error instanceof WorkbenchFailure ? error.code : "SPAWN_FAILED";
      const retryable = error instanceof WorkbenchFailure ? error.retryable : true;
      this.#lastError = frozenError(code, safeMessage(error), retryable);
      await this.#terminate();
      await this.#discardTemp();
      activeResources.delete(this.#resourcesKey);
      this.#state = "failed";
      return Object.freeze({ ok: false, error: this.#lastError, view: this.view() });
    }
  }

  async checkHealth(): Promise<HealthResult> {
    if (this.#state !== "ready" || !this.#origin || this.#exited) {
      return Object.freeze({ ok: false, error: frozenError("NOT_READY", "官方工作台尚未就绪。", true) });
    }
    try {
      const response = await this.#fetch(`${this.#origin}/`, { method: "GET", redirect: "manual", signal: AbortSignal.timeout(this.#healthTimeoutMs) });
      await response.body?.cancel().catch(() => undefined);
      if (response.status >= 500) return Object.freeze({ ok: false, error: frozenError("HEALTH_FAILED", "官方工作台健康检查返回服务端错误。", true) });
      return Object.freeze({ ok: true, status: response.status });
    } catch {
      return Object.freeze({ ok: false, error: frozenError("HEALTH_UNREACHABLE", "无法连接本机官方工作台。", true) });
    }
  }

  async stop(): Promise<StopResult> {
    if (this.#state === "stopped") return Object.freeze({ ok: true, shutdown: Object.freeze({ exited: true, forced: false, groupGone: true, code: 0 }) });
    this.#state = "stopping";
    this.#entryUrl = null;
    const shutdown = await this.#terminate();
    await this.#discardTemp();
    activeResources.delete(this.#resourcesKey);
    this.#child = null;
    this.#origin = null;
    this.#startedAt = null;
    this.#state = "stopped";
    this.#lastError = null;
    const ok = shutdown.exited && shutdown.groupGone;
    return Object.freeze({ ok, shutdown, ...(ok ? {} : { error: frozenError("STOP_INCOMPLETE", "官方工作台进程组尚未完全退出，请稍后重试清理。", true) }) });
  }

  #record(code: WorkbenchFailureCode, message: string, retryable: boolean): WorkbenchError {
    this.#lastError = frozenError(code, message, retryable);
    return this.#lastError;
  }

  #cleanEnvironment(temp: string): NodeJS.ProcessEnv {
    const env: NodeJS.ProcessEnv = { ...process.env };
    for (const key of Object.keys(env)) {
      if (/^(DSH_|MEDIADESK_|DEEPSEEK_|OPENAI_|ANTHROPIC_|GEMINI_|GOOGLE_)/.test(key)) delete env[key];
    }
    Object.assign(env, {
      HOME: path.join(temp, "home"), XDG_CONFIG_HOME: path.join(temp, "home/.config"),
      XDG_DATA_HOME: path.join(temp, "home/.local/share"), DSH_HOME: path.join(temp, "dsh-home"),
      DO_NOT_TRACK: "1", OPENSPEC_TELEMETRY: "0",
    });
    return env;
  }

  #waitForEntry(child: ChildProcess): Promise<string> {
    return new Promise((resolve, reject) => {
      let settled = false;
      let buffered = "";
      const finish = (fn: () => void) => { if (settled) return; settled = true; clearTimeout(timer); fn(); };
      const fail = (failure: WorkbenchFailure) => finish(() => reject(failure));
      const timer = setTimeout(() => fail(new WorkbenchFailure("START_TIMEOUT", "官方工作台启动超时；已停止本次启动，可显式重试。", true)), this.#startupTimeoutMs);
      const feed = (chunk: Buffer | string) => {
        if (settled) return;
        buffered = (buffered + chunk.toString()).slice(-32_768);
        const plain = buffered.replace(ANSI_COLOR, "");
        const match = /http:\/\/127\.0\.0\.1:\d+\/[^\s]*/.exec(plain);
        if (!match) return;
        try {
          const url = new URL(match[0]);
          const values = [...url.searchParams.values(), ...url.pathname.split("/")].filter(value => value.length >= 16);
          if (url.protocol !== "http:" || url.hostname !== "127.0.0.1" || url.port === "" || url.username !== "" || url.password !== "" || values.length === 0) throw Error();
          this.#entryUrl = match[0];
          finish(() => resolve(url.origin));
        } catch { fail(new WorkbenchFailure("UNEXPECTED_ENTRY", "官方工作台入口格式异常；已拒绝本次启动。", false)); }
      };
      child.stdout?.on("data", feed);
      child.stderr?.on("data", feed);
      child.once("error", () => fail(new WorkbenchFailure("SPAWN_FAILED", "无法启动官方工作台进程；请检查固定运行时与执行权限。", true)));
      child.once("exit", code => fail(new WorkbenchFailure("PROCESS_EXITED", `官方工作台在就绪前退出（${code === null ? "信号" : code}）；未自动重启。`, true)));
    });
  }

  async #terminate(): Promise<WorkbenchShutdown> {
    const child = this.#child;
    const pid = child?.pid;
    if (!child || typeof pid !== "number") return Object.freeze({ exited: true, forced: false, groupGone: true, code: this.#exitCode });
    let forced = false;
    if (!this.#exited || this.#groupAlive(pid)) this.#killGroup(pid, "SIGTERM");
    const settled = () => this.#exited && !this.#groupAlive(pid);
    const deadline = Date.now() + this.#stopTimeoutMs;
    while (!settled() && Date.now() < deadline) await delay(20);
    if (!settled()) {
      forced = true;
      this.#killGroup(pid, "SIGKILL");
      const forcedDeadline = Date.now() + Math.max(this.#stopTimeoutMs, 100);
      while (!settled() && Date.now() < forcedDeadline) await delay(20);
    }
    return Object.freeze({ exited: this.#exited, forced, groupGone: !this.#groupAlive(pid), code: this.#exitCode });
  }

  async #discardTemp(): Promise<void> {
    const temp = this.#temp;
    this.#temp = null;
    if (temp) await rm(temp, { recursive: true, force: true }).catch(() => undefined);
  }
}
