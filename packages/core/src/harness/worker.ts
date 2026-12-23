import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { HarnessWorkerError } from "./types.ts";
import { resolveSandboxPolicy, type HarnessSandboxPolicy, type ResolvedSandboxPolicy } from "./sandbox-policy.ts";

export interface HarnessCapabilityContext {
  signal: AbortSignal;
}
export type HarnessCapabilityHandler = (input: unknown, context: HarnessCapabilityContext) => unknown | Promise<unknown>;
export type HarnessCapabilityHandlers = Readonly<Record<string, HarnessCapabilityHandler>>;

export interface RunHarnessWorkerOptions {
  policy: HarnessSandboxPolicy;
  workerEntry: string;
  action: string;
  input?: unknown;
  timeoutMs?: number;
  maxOutputBytes?: number;
  maxInputBytes?: number;
  signal?: AbortSignal;
  capabilities?: HarnessCapabilityHandlers;
  allowWorkspaceRead?: boolean;
}

interface WorkerRequest {
  version: 1;
  id: string;
  action: string;
  input: unknown;
}

function normalizeEntry(value: string): Promise<string> {
  if (typeof value !== "string" || !value || value.includes("\0") || /[*?,]/.test(value) || !path.isAbsolute(value)) {
    return Promise.reject(new HarnessWorkerError("WORKER_INVALID_ENTRY", "worker entry must be an absolute path", false));
  }
  return fs.realpath(value).then(async (real) => {
    if (!(await fs.stat(real)).isFile()) {
      throw new HarnessWorkerError("WORKER_INVALID_ENTRY", "worker entry must be a file", false);
    }
    if (/[*?,]/.test(real)) {
      throw new HarnessWorkerError("WORKER_INVALID_ENTRY", "worker entry contains a forbidden permission character", false);
    }
    return real;
  }).catch((error: unknown) => {
    if (error instanceof HarnessWorkerError) throw error;
    throw new HarnessWorkerError("WORKER_INVALID_ENTRY", "worker entry is missing or unreadable", false);
  });
}

function workerArgs(entry: string, policy: ResolvedSandboxPolicy, allowWorkspaceRead: boolean): string[] {
  const args = [
    "--permission",
    "--preserve-symlinks-main",
    `--allow-fs-read=${entry}`,
  ];
  if (allowWorkspaceRead) args.push(`--allow-fs-read=${policy.workspaceRoot}`);
  if (policy.mode === "workspace-write") {
    for (const root of [policy.workspaceRoot, ...policy.additionalWritableRoots]) {
      args.push(`--allow-fs-write=${root}`);
    }
  }
  args.push(entry);
  return args;
}

function isInside(root: string, target: string): boolean {
  const relative = path.relative(root, target);
  return relative === "" || (!relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative));
}

function workerEnv(policy: ResolvedSandboxPolicy, hostBridge: boolean): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {
    NODE_ENV: "production",
    LANG: "C.UTF-8",
    MEDIADESK_HARNESS_WORKSPACE: policy.workspaceRoot,
    MEDIADESK_HARNESS_SANDBOX_MODE: policy.mode,
  };
  if (hostBridge) env.MEDIADESK_HARNESS_HOST_BRIDGE = "1";
  if (process.versions.electron) env.ELECTRON_RUN_AS_NODE = "1";
  if (process.platform === "win32" && process.env.SystemRoot) env.SystemRoot = process.env.SystemRoot;
  return env;
}

function parseResponse(stdout: string, request: WorkerRequest): { ok: true; result: unknown } | { ok: false; error: HarnessWorkerError } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(stdout.trim());
  } catch {
    return { ok: false, error: new HarnessWorkerError("WORKER_INVALID_RESPONSE", "worker did not return one JSON object", true) };
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { ok: false, error: new HarnessWorkerError("WORKER_INVALID_RESPONSE", "worker response is not an object", true) };
  }
  const response = parsed as Record<string, unknown>;
  if (response.version !== 1) {
    return { ok: false, error: new HarnessWorkerError("WORKER_INVALID_RESPONSE", "worker protocol version mismatch", true) };
  }
  if (response.id !== request.id) {
    return { ok: false, error: new HarnessWorkerError("WORKER_ID_MISMATCH", "worker response id does not match request", true) };
  }
  if (response.ok === true) return { ok: true, result: response.result };
  if (response.ok === false && response.error && typeof response.error === "object" && !Array.isArray(response.error)) {
    const error = response.error as Record<string, unknown>;
    if (typeof error.code === "string" && error.code && typeof error.message === "string") {
      return {
        ok: false,
        error: new HarnessWorkerError(error.code, error.message, error.unknown !== false),
      };
    }
  }
  return { ok: false, error: new HarnessWorkerError("WORKER_INVALID_RESPONSE", "worker response protocol is invalid", true) };
}

export async function runHarnessWorker(options: RunHarnessWorkerOptions): Promise<unknown> {
  const policy = await resolveSandboxPolicy(options.policy, { requireCanonical: true });
  const entry = await normalizeEntry(options.workerEntry);
  if (policy.mode === "workspace-write" &&
    [policy.workspaceRoot, ...policy.additionalWritableRoots].some((root) => isInside(root, entry))) {
    throw new HarnessWorkerError("WORKER_INVALID_ENTRY", "worker entry cannot live inside a writable root", false);
  }
  if (typeof options.action !== "string" || !/^[a-z][a-z0-9.-]{0,63}$/.test(options.action)) {
    throw new HarnessWorkerError("WORKER_INVALID_ACTION", "invalid worker action", false);
  }
  const timeoutMs = options.timeoutMs ?? 30_000;
  const maxOutputBytes = options.maxOutputBytes ?? 1_048_576;
  const maxInputBytes = options.maxInputBytes ?? 65_536;
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0 || timeoutMs > 2_147_483_647) {
    throw new HarnessWorkerError("WORKER_INVALID_TIMEOUT", "worker timeout must be a finite positive number", false);
  }
  if (!Number.isFinite(maxOutputBytes) || maxOutputBytes <= 0 || !Number.isFinite(maxInputBytes) || maxInputBytes <= 0) {
    throw new HarnessWorkerError("WORKER_INVALID_LIMIT", "worker byte limits must be finite positive numbers", false);
  }
  if (options.signal?.aborted) throw new HarnessWorkerError("WORKER_ABORTED", "worker was aborted before start", false);
  const capabilities = new Map<string, HarnessCapabilityHandler>();
  for (const [name, handler] of Object.entries(options.capabilities ?? {})) {
    if (!/^[a-z][a-z0-9.-]{0,63}$/.test(name) || typeof handler !== "function") {
      throw new HarnessWorkerError("WORKER_INVALID_CAPABILITY", "worker capability registration is invalid", false);
    }
    capabilities.set(name, handler);
  }
  const hostBridge = capabilities.size > 0;

  const input = options.input === undefined ? null : options.input;
  let serializedInput: string | undefined;
  try {
    serializedInput = JSON.stringify(input);
  } catch {
    throw new HarnessWorkerError("WORKER_INVALID_INPUT", "worker input is not JSON serializable", false);
  }
  if (serializedInput === undefined || Buffer.byteLength(serializedInput, "utf8") > maxInputBytes) {
    throw new HarnessWorkerError("WORKER_INPUT_LIMIT", "worker input is invalid or exceeds the byte limit", false);
  }
  if (options.signal?.aborted) {
    throw new HarnessWorkerError("WORKER_ABORTED", "worker was aborted before start", false);
  }
  const allowWorkspaceRead = options.allowWorkspaceRead !== false;
  const request: WorkerRequest = { version: 1, id: randomUUID(), action: options.action, input };

  return new Promise<unknown>((resolvePromise, rejectPromise) => {
    let settled = false;
    let child: ReturnType<typeof spawn> | undefined;
    let timer: NodeJS.Timeout | undefined;
    const stdout: Buffer[] = [];
    const stderr: Buffer[] = [];
    let stdoutBytes = 0;
    let stderrBytes = 0;
    const capabilityController = new AbortController();
    const seenCapabilityRequests = new Set<string>();

    const cleanup = () => {
      if (timer) clearTimeout(timer);
      options.signal?.removeEventListener("abort", onAbort);
      capabilityController.abort(new HarnessWorkerError("WORKER_FINISHED", "worker lifecycle ended", true));
    };
    const terminate = () => {
      const pid = child?.pid;
      if (!pid) {
        child?.kill("SIGKILL");
        return;
      }
      if (process.platform !== "win32") {
        try {
          process.kill(-pid, "SIGKILL");
          return;
        } catch {
          // Fall through to direct child kill when the process group is already gone or not detached.
        }
      }
      try {
        child?.kill("SIGKILL");
      } catch {
        // The close event reports the final outcome; this is best-effort cleanup only.
      }
    };
    const finish = (failure?: HarnessWorkerError, result?: unknown) => {
      if (settled) return;
      settled = true;
      cleanup();
      if (failure) {
        terminate();
        rejectPromise(failure);
      } else {
        resolvePromise(result);
      }
    };
    const onAbort = () => finish(new HarnessWorkerError("WORKER_ABORTED", "worker was cancelled", true));
    options.signal?.addEventListener("abort", onAbort, { once: true });

    try {
      child = spawn(process.execPath, workerArgs(entry, policy, allowWorkspaceRead), {
        cwd: policy.workspaceRoot,
        env: workerEnv(policy, hostBridge),
        shell: false,
        windowsHide: true,
        detached: process.platform !== "win32",
        stdio: hostBridge ? ["pipe", "pipe", "pipe", "ipc"] : ["pipe", "pipe", "pipe"],
      });
    } catch {
      finish(new HarnessWorkerError("WORKER_SPAWN_FAILED", "worker process could not be started", false));
      return;
    }
    timer = setTimeout(() => finish(new HarnessWorkerError("WORKER_TIMEOUT", "worker exceeded its timeout", true)), timeoutMs);
    child.on("error", () => finish(new HarnessWorkerError("WORKER_SPAWN_FAILED", "worker process could not be started", false)));
    const replyCapability = (message: Record<string, unknown>) => {
      if (settled) return;
      if (!child?.connected) {
        finish(new HarnessWorkerError("WORKER_BRIDGE_CLOSED", "worker capability channel closed", true));
        return;
      }
      try {
        child.send(message);
      } catch {
        finish(new HarnessWorkerError("WORKER_BRIDGE_FAILED", "worker capability response could not be sent", true));
      }
    };
    const onCapability = (raw: unknown) => {
      if (settled) return;
      const message = raw && typeof raw === "object" && !Array.isArray(raw) ? raw as Record<string, unknown> : undefined;
      if (!message || message.kind !== "harness.capability.request" || message.version !== 1 ||
        message.id !== request.id || typeof message.requestId !== "string" || !message.requestId ||
        message.requestId.length > 128 || typeof message.capability !== "string" || seenCapabilityRequests.has(message.requestId)) {
        finish(new HarnessWorkerError("WORKER_INVALID_RESPONSE", "worker sent an invalid capability request", true));
        return;
      }
      seenCapabilityRequests.add(message.requestId);
      const response = (ok: true, result: unknown) => replyCapability({
        kind: "harness.capability.response", version: 1, id: request.id, requestId: message.requestId, ok, result,
      });
      const failure = (error: HarnessWorkerError) => replyCapability({
        kind: "harness.capability.response", version: 1, id: request.id, requestId: message.requestId, ok: false,
        error: { code: error.code, message: error.message.slice(0, 500), unknown: error.unknownOutcome },
      });
      const handler = capabilities.get(message.capability);
      if (!handler) {
        failure(new HarnessWorkerError("CAPABILITY_UNAVAILABLE", "worker requested an unsupported host capability", false));
        return;
      }
      let serializedInput: string | undefined;
      try {
        serializedInput = JSON.stringify(message.input === undefined ? null : message.input);
      } catch {
        serializedInput = undefined;
      }
      if (serializedInput === undefined || Buffer.byteLength(serializedInput, "utf8") > maxInputBytes) {
        failure(new HarnessWorkerError("CAPABILITY_INPUT_LIMIT", "host capability input is invalid or exceeds the byte limit", false));
        return;
      }
      void Promise.resolve().then(() => handler(JSON.parse(serializedInput!), { signal: capabilityController.signal })).then((result) => {
        if (settled) return;
        let serialized: string | undefined;
        try { serialized = JSON.stringify(result); } catch { serialized = undefined; }
        if (serialized === undefined || Buffer.byteLength(serialized, "utf8") > maxOutputBytes) {
          failure(new HarnessWorkerError("CAPABILITY_OUTPUT_LIMIT", "host capability result is invalid or exceeds the byte limit", true));
          return;
        }
        response(true, JSON.parse(serialized));
      }, (error: unknown) => {
        if (settled) return;
        failure(error instanceof HarnessWorkerError
          ? error
          : new HarnessWorkerError("CAPABILITY_FAILED", error instanceof Error ? error.message.slice(0, 500) : "host capability failed", true));
      });
    };
    if (hostBridge) child.on("message", onCapability);
    child.stdin?.on("error", () => undefined);
    child.stdout?.on("data", (chunk: Buffer) => {
      stdoutBytes += chunk.length;
      if (stdoutBytes > maxOutputBytes) {
        finish(new HarnessWorkerError("WORKER_OUTPUT_LIMIT", "worker output exceeded the byte limit", true));
        return;
      }
      stdout.push(chunk);
    });
    child.stderr?.on("data", (chunk: Buffer) => {
      stderrBytes += chunk.length;
      if (stderrBytes <= 16_384) stderr.push(chunk);
    });
    child.on("close", (code, signal) => {
      if (settled) return;
      if (code !== 0) {
        const detail = stderr.length ? `: ${Buffer.concat(stderr).toString("utf8").trim().slice(0, 500)}` : "";
        finish(new HarnessWorkerError("WORKER_EXIT_NONZERO", `worker exited with ${String(code ?? signal)}${detail}`, true));
        return;
      }
      const parsed = parseResponse(Buffer.concat(stdout).toString("utf8"), request);
      if (parsed.ok) finish(undefined, parsed.result);
      else finish(parsed.error);
    });
    child.stdin?.end(JSON.stringify(request) + "\n");
  });
}
