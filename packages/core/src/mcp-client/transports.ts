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

function sseLine(block: string, prefix: string): string | undefined {
  for (const raw of block.split("\n")) {
    const line = raw.endsWith("\r") ? raw.slice(0, -1) : raw;
    if (line.startsWith(prefix)) return line.slice(prefix.length).replace(/^ /, "");
  }
  return undefined;
}

function sseData(block: string): string {
  const lines: string[] = [];
  for (const raw of block.split("\n")) {
    const line = raw.endsWith("\r") ? raw.slice(0, -1) : raw;
    if (line.startsWith("data:")) lines.push(line.slice(5).replace(/^ /, ""));
  }
  return lines.join("\n");
}

function isEventStream(response: Response): boolean {
  return (response.headers.get("content-type") ?? "").includes("text/event-stream");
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

    try {
      const response = await this.#fetch(this.#url, {
        method: "POST",
        headers: this.#headers,
        body: JSON.stringify({ jsonrpc: "2.0", id, method, params }),
        signal: controller.signal,
      });

      if (!response.ok) {
        throw new McpClientError(
          "http_error",
          `server ${this.#serverId} returned HTTP ${response.status}`,
          response.status,
        );
      }

      if (isEventStream(response)) {
        return await this.#readSse(response, id, method);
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
    } catch (error) {
      if (error instanceof McpClientError) throw error;
      const timedOut = isAbortError(error);
      throw new McpClientError(
        timedOut ? "timeout" : "http_error",
        redactSecrets(
          `server ${this.#serverId} ${timedOut ? "request timed out" : "network request failed"}`,
          [this.#token],
        ),
      );
    } finally {
      clearTimeout(timer);
    }
  }

  async #readSse(response: Response, id: number, method: string): Promise<unknown> {
    if (!response.body) {
      throw new McpClientError(
        "invalid_response",
        `server ${this.#serverId} returned an empty event stream`,
      );
    }
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let separator = buffer.indexOf("\n\n");
        while (separator >= 0) {
          const block = buffer.slice(0, separator);
          buffer = buffer.slice(separator + 2);
          const data = sseData(block);
          if (data.length > 0) {
            let message: unknown;
            try {
              message = JSON.parse(data);
            } catch {
              message = undefined;
            }
            if (isRecord(message) && message.id === id) {
              return rpcResult(message, method, this.#serverId, this.#token);
            }
          }
          separator = buffer.indexOf("\n\n");
        }
      }
    } finally {
      await reader.cancel().catch(() => undefined);
    }
    throw new McpClientError(
      "invalid_response",
      `server ${this.#serverId} closed the event stream without a response`,
    );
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

export class SseMcpTransport implements McpTransport {
  readonly #serverId: string;
  readonly #url: string;
  readonly #token: string | null;
  readonly #headers: Record<string, string>;
  readonly #fetch: typeof fetch;
  readonly #timeoutMs: number;
  readonly #pending = new Map<number, PendingRequest>();
  readonly #abort = new AbortController();
  readonly #endpointPromise: Promise<void>;
  #settle!: { resolve: () => void; reject: (error: Error) => void };
  #endpoint: string | null = null;
  #endpointTimer: NodeJS.Timeout | undefined;
  #buffer = "";
  #closed = false;
  #nextId = 1;

  constructor(config: McpServerConfig, secret: TransportSecret, options: McpTransportOptions) {
    this.#serverId = config.id;
    this.#url = config.url ?? "";
    this.#token = secret.token;
    this.#fetch = options.fetchImpl;
    this.#timeoutMs = options.requestTimeoutMs;
    this.#headers = { Accept: "text/event-stream", ...(config.headers ?? {}) };
    if (secret.token) {
      this.#headers.Authorization = `Bearer ${secret.token}`;
    }
    this.#endpointPromise = new Promise<void>((resolve, reject) => {
      this.#settle = { resolve, reject };
    });
    this.#endpointPromise.catch(() => undefined);
    void this.#open();
  }

  async #open(): Promise<void> {
    this.#endpointTimer = setTimeout(() => {
      this.#settle.reject(
        new McpClientError("timeout", `server ${this.#serverId} timed out opening the event stream`),
      );
      this.#abort.abort();
    }, this.#timeoutMs);

    try {
      const response = await this.#fetch(this.#url, {
        method: "GET",
        headers: this.#headers,
        signal: this.#abort.signal,
      });
      if (!response.ok) {
        throw new McpClientError(
          "http_error",
          `server ${this.#serverId} returned HTTP ${response.status}`,
          response.status,
        );
      }
      if (!response.body) {
        throw new McpClientError(
          "invalid_response",
          `server ${this.#serverId} returned an empty event stream`,
        );
      }
      void this.#read(response.body);
    } catch (error) {
      clearTimeout(this.#endpointTimer);
      if (error instanceof McpClientError && error.status !== undefined) {
        this.#settle.reject(error);
        return;
      }
      const timedOut = isAbortError(error);
      this.#settle.reject(
        new McpClientError(
          timedOut ? "timeout" : "http_error",
          redactSecrets(`server ${this.#serverId} failed to open the event stream`, [this.#token]),
        ),
      );
    }
  }

  async #read(body: ReadableStream<Uint8Array>): Promise<void> {
    const reader = body.getReader();
    const decoder = new TextDecoder();
    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        this.#buffer += decoder.decode(value, { stream: true });
        this.#drain();
      }
    } catch (error) {
      if (!this.#closed) {
        const timedOut = isAbortError(error);
        this.#settle.reject(
          new McpClientError(
            timedOut ? "timeout" : "http_error",
            `server ${this.#serverId} event stream failed`,
          ),
        );
      }
    } finally {
      if (!this.#closed) this.#failAll("closed");
    }
  }

  #drain(): void {
    let separator = this.#buffer.indexOf("\n\n");
    while (separator >= 0) {
      const block = this.#buffer.slice(0, separator);
      this.#buffer = this.#buffer.slice(separator + 2);
      this.#handleEvent(block);
      separator = this.#buffer.indexOf("\n\n");
    }
  }

  #handleEvent(block: string): void {
    const event = sseLine(block, "event:") ?? "message";
    const data = sseData(block);
    if (event === "endpoint") {
      if (!this.#endpoint && data.length > 0) {
        this.#endpoint = new URL(data, this.#url).toString();
        clearTimeout(this.#endpointTimer);
        this.#settle.resolve();
      }
      return;
    }
    if (data.length === 0) return;
    let message: unknown;
    try {
      message = JSON.parse(data);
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

  async request(method: string, params: Record<string, unknown> = {}): Promise<unknown> {
    if (this.#closed) {
      throw new McpClientError("closed", `server ${this.#serverId} transport is closed`);
    }
    await this.#endpointPromise;
    const endpoint = this.#endpoint;
    if (!endpoint) {
      throw new McpClientError(
        "invalid_response",
        `server ${this.#serverId} did not provide a message endpoint`,
      );
    }

    const id = this.#nextId++;
    return new Promise<unknown>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.#pending.delete(id);
        reject(new McpClientError("timeout", `server ${this.#serverId} ${method} timed out`));
      }, this.#timeoutMs);
      this.#pending.set(id, { resolve, reject, timer });

      this.#fetch(endpoint, {
        method: "POST",
        headers: { ...this.#headers, "Content-Type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id, method, params }),
        signal: this.#abort.signal,
      })
        .then((response) => {
          if (response.ok) return;
          const pending = this.#pending.get(id);
          if (!pending) return;
          this.#pending.delete(id);
          clearTimeout(pending.timer);
          pending.reject(
            new McpClientError(
              "http_error",
              `server ${this.#serverId} returned HTTP ${response.status}`,
              response.status,
            ),
          );
        })
        .catch((error: unknown) => {
          const pending = this.#pending.get(id);
          if (!pending) return;
          this.#pending.delete(id);
          clearTimeout(pending.timer);
          const timedOut = isAbortError(error);
          pending.reject(
            new McpClientError(
              timedOut ? "timeout" : "http_error",
              redactSecrets(`server ${this.#serverId} message post failed`, [this.#token]),
            ),
          );
        });
    });
  }

  notify(method: string, params: Record<string, unknown> = {}): void {
    if (this.#closed || !this.#endpoint) return;
    void this.#fetch(this.#endpoint, {
      method: "POST",
      headers: { ...this.#headers, "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", method, params }),
      signal: this.#abort.signal,
    }).catch(() => undefined);
  }

  close(): void {
    if (this.#closed) return;
    this.#closed = true;
    clearTimeout(this.#endpointTimer);
    this.#abort.abort();
    this.#settle.reject(new McpClientError("closed", `server ${this.#serverId} transport closed`));
    this.#failAll("closed");
  }

  #failAll(code: string): void {
    for (const [id, pending] of this.#pending) {
      clearTimeout(pending.timer);
      this.#pending.delete(id);
      pending.reject(new McpClientError(code, `server ${this.#serverId} transport ${code}`));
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
  if (config.transport === "sse") {
    return new SseMcpTransport(config, secret, options);
  }
  return new HttpMcpTransport(config, secret, options);
}
