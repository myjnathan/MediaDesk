import { spawn, type ChildProcess } from "node:child_process";
import type { Writable } from "node:stream";
import { McpClientError, redactSecrets } from "./errors.ts";
import type { McpServerConfig } from "./types.ts";

export interface McpTransport {
  request(method: string, params?: Record<string, unknown>): Promise<unknown>;
  notify(method: string, params?: Record<string, unknown>): void;
  close(): void;
}

export interface McpTransportOptions {
  fetchImpl: typeof fetch;
  requestTimeoutMs: number;
}

export interface TransportSecret {
  token: string | null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isAbortError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    (error as { name?: string }).name === "AbortError"
  );
}

function rpcResult(
  payload: unknown,
  method: string,
  serverId: string,
  token: string | null,
): unknown {
  if (!isRecord(payload)) {
    throw new McpClientError("invalid_response", `server ${serverId} returned an invalid response`);
  }
  if (isRecord(payload.error)) {
    const raw =
      typeof payload.error.message === "string"
        ? payload.error.message
        : `code ${String(payload.error.code)}`;
    throw new McpClientError(
      "rpc_error",
      redactSecrets(`server ${serverId} ${method} failed: ${raw}`, [token]),
    );
  }
  return payload.result;
}

export class HttpMcpTransport implements McpTransport {
  readonly #serverId: string;
  readonly #url: string;
  readonly #headers: Record<string, string>;
  readonly #token: string | null;
  readonly #fetch: typeof fetch;
  readonly #timeoutMs: number;
  #nextId = 1;

  constructor(config: McpServerConfig, secret: TransportSecret, options: McpTransportOptions) {
    this.#serverId = config.id;
    this.#url = config.url ?? "";
    this.#token = secret.token;
    this.#fetch = options.fetchImpl;
    this.#timeoutMs = options.requestTimeoutMs;
    this.#headers = {
      Accept: "application/json",
      "Content-Type": "application/json",
      ...(config.headers ?? {}),
    };
    if (secret.token) {
      this.#headers.Authorization = `Bearer ${secret.token}`;
    }
  }

  async request(method: string, params: Record<string, unknown> = {}): Promise<unknown> {
    const id = this.#nextId++;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.#timeoutMs);

    let response: Response;
    try {
      response = await this.#fetch(this.#url, {
        method: "POST",
        headers: this.#headers,
        body: JSON.stringify({ jsonrpc: "2.0", id, method, params }),
        signal: controller.signal,
      });
    } catch (error) {
      const reason = isAbortError(error) ? "request timed out" : "network request failed";
      throw new McpClientError(
        "http_error",
        redactSecrets(`server ${this.#serverId} ${reason}`, [this.#token]),
      );
    } finally {
      clearTimeout(timer);
    }

    if (!response.ok) {
      throw new McpClientError(
        "http_error",
        `server ${this.#serverId} returned HTTP ${response.status}`,
      );
    }

    let payload: unknown;
    try {
      payload = await response.json();
    } catch {
      throw new McpClientError(
        "invalid_response",
        `server ${this.#serverId} returned invalid JSON`,
      );
    }
    return rpcResult(payload, method, this.#serverId, this.#token);
  }

  notify(): void {
    // JSON-RPC notifications are not required for stateless HTTP MCP calls.
  }

  close(): void {
    // Each HTTP request owns its own connection; nothing to release.
  }
}

interface PendingRequest {
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
  timer: NodeJS.Timeout;
}

export class StdioMcpTransport implements McpTransport {
  readonly #serverId: string;
  readonly #token: string | null;
  readonly #timeoutMs: number;
  readonly #child: ChildProcess;
  readonly #stdin: Writable;
  readonly #pending = new Map<number, PendingRequest>();
  #buffer = "";
  #closed = false;
  #nextId = 1;

  constructor(config: McpServerConfig, secret: TransportSecret, options: McpTransportOptions) {
    this.#serverId = config.id;
    this.#token = secret.token;
    this.#timeoutMs = options.requestTimeoutMs;

    const env: NodeJS.ProcessEnv = { ...process.env, ...(config.env ?? {}) };
    if (secret.token) {
      env[config.tokenEnv ?? "MCP_TOKEN"] = secret.token;
    }

    const child = spawn(config.command ?? "", config.args ?? [], { env, stdio: "pipe" });
    if (!child.stdin || !child.stdout) {
      child.kill();
      throw new McpClientError("spawn_failed", `server ${config.id} could not start`);
    }
    this.#child = child;
    this.#stdin = child.stdin;

    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk: string | Buffer) => {
      this.#onData(typeof chunk === "string" ? chunk : chunk.toString("utf8"));
    });
    if (child.stderr) {
      child.stderr.on("data", () => undefined);
    }
    child.stdin.on("error", () => this.#failAll("stdin_closed"));
    child.on("error", () => this.#failAll("spawn_failed"));
    child.on("exit", () => this.#failAll("process_exited"));
  }

  request(method: string, params: Record<string, unknown> = {}): Promise<unknown> {
    if (this.#closed) {
      return Promise.reject(
        new McpClientError("closed", `server ${this.#serverId} transport is closed`),
      );
    }

    const id = this.#nextId++;
    return new Promise<unknown>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.#pending.delete(id);
        reject(
          new McpClientError("timeout", `server ${this.#serverId} ${method} timed out`),
        );
      }, this.#timeoutMs);

      this.#pending.set(id, { resolve, reject, timer });
      try {
        this.#stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`);
      } catch {
        clearTimeout(timer);
        this.#pending.delete(id);
        reject(
          new McpClientError("write_failed", `server ${this.#serverId} stdin is closed`),
        );
      }
    });
  }

  notify(method: string, params: Record<string, unknown> = {}): void {
    if (this.#closed) return;
    try {
      this.#stdin.write(`${JSON.stringify({ jsonrpc: "2.0", method, params })}\n`);
    } catch {
      this.#failAll("write_failed");
    }
  }

  close(): void {
    if (this.#closed) return;
    this.#closed = true;
    this.#failAll("closed");
    this.#buffer = "";
    if (!this.#stdin.destroyed) {
      this.#stdin.end();
    }
    if (this.#child.exitCode === null && !this.#child.killed) {
      this.#child.kill("SIGTERM");
    }
  }

  #onData(text: string): void {
    this.#buffer += text;
    let newline = this.#buffer.indexOf("\n");
    while (newline >= 0) {
      const line = this.#buffer.slice(0, newline).trim();
      this.#buffer = this.#buffer.slice(newline + 1);
      if (line.length > 0) this.#handleLine(line);
      newline = this.#buffer.indexOf("\n");
    }
  }

  #handleLine(line: string): void {
    let message: unknown;
    try {
      message = JSON.parse(line);
    } catch {
      return;
    }
    if (!isRecord(message) || typeof message.id !== "number") return;
    const pending = this.#pending.get(message.id);
    if (!pending) return;
    this.#pending.delete(message.id);
    clearTimeout(pending.timer);

    if (isRecord(message.error)) {
      const raw =
        typeof message.error.message === "string"
          ? message.error.message
          : `code ${String(message.error.code)}`;
      pending.reject(
        new McpClientError(
          "rpc_error",
          redactSecrets(`server ${this.#serverId} rpc failed: ${raw}`, [this.#token]),
        ),
      );
      return;
    }
    pending.resolve(message.result);
  }

  #failAll(code: string): void {
    if (this.#pending.size === 0) return;
    for (const [id, pending] of this.#pending) {
      clearTimeout(pending.timer);
      this.#pending.delete(id);
      pending.reject(
        new McpClientError(code, `server ${this.#serverId} transport ${code}`),
      );
    }
  }
}

export function createMcpTransport(
  config: McpServerConfig,
  secret: TransportSecret,
  options: McpTransportOptions,
): McpTransport {
  if (config.transport === "stdio") {
    return new StdioMcpTransport(config, secret, options);
  }
  return new HttpMcpTransport(config, secret, options);
}
