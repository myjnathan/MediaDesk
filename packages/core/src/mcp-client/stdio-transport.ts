import { spawn, type ChildProcess } from "node:child_process";
import type { Writable } from "node:stream";
import { McpClientError, redactSecrets } from "./errors.ts";
import { buildChildEnv, isRecord, redactionSecretsFor } from "./transport-helpers.ts";
import type {
  McpTransport,
  McpTransportOptions,
  PendingRequest,
  TransportSecret,
} from "./transport-contracts.ts";
import type { McpServerConfig } from "./types.ts";

const MAX_STDERR_CHARS = 2048;

export class StdioMcpTransport implements McpTransport {
  readonly #serverId: string;
  readonly #redactionSecrets: string[];
  readonly #timeoutMs: number;
  readonly #child: ChildProcess;
  readonly #stdin: Writable;
  readonly #pending = new Map<number, PendingRequest>();
  #buffer = "";
  #stderr = "";
  #closed = false;
  #nextId = 1;

  constructor(config: McpServerConfig, secret: TransportSecret, options: McpTransportOptions) {
    this.#serverId = config.id;
    this.#redactionSecrets = redactionSecretsFor(secret.token, config.env);
    this.#timeoutMs = options.requestTimeoutMs;

    const env = buildChildEnv({
      platform: process.platform,
      parentEnv: process.env,
      configEnv: config.env,
      tokenEnv: config.tokenEnv,
      token: secret.token,
    });

    let child: ChildProcess;
    try {
      child = spawn(config.command ?? "", config.args ?? [], { env, stdio: "pipe" });
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      throw new McpClientError(
        "spawn_failed",
        this.#redact(`server ${config.id} could not start: ${detail}`),
      );
    }
    if (!child.stdin || !child.stdout) {
      child.kill();
      throw new McpClientError(
        "spawn_failed",
        this.#redact(`server ${config.id} could not start`),
      );
    }
    this.#child = child;
    this.#stdin = child.stdin;

    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk: string | Buffer) => {
      this.#onData(typeof chunk === "string" ? chunk : chunk.toString("utf8"));
    });
    if (child.stderr) {
      child.stderr.setEncoding("utf8");
      child.stderr.on("data", (chunk: string | Buffer) => {
        const text = typeof chunk === "string" ? chunk : chunk.toString("utf8");
        if (this.#stderr.length < MAX_STDERR_CHARS) {
          this.#stderr += text.slice(0, MAX_STDERR_CHARS - this.#stderr.length);
        }
      });
    }
    child.stdin.on("error", () => this.#failAll("stdin_closed"));
    child.on("error", (error: Error) => this.#failAll("spawn_failed", error.message));
    child.on("close", () => this.#failAll("process_exited", this.#stderr));
  }

  request(method: string, params: Record<string, unknown> = {}): Promise<unknown> {
    if (this.#closed) {
      return Promise.reject(
        new McpClientError(
          "closed",
          this.#redact(`server ${this.#serverId} transport is closed`),
        ),
      );
    }

    const id = this.#nextId++;
    return new Promise<unknown>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.#pending.delete(id);
        reject(
          new McpClientError(
            "timeout",
            this.#redact(`server ${this.#serverId} ${method} timed out`),
          ),
        );
      }, this.#timeoutMs);

      this.#pending.set(id, { resolve, reject, timer });
      try {
        this.#stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`);
      } catch {
        clearTimeout(timer);
        this.#pending.delete(id);
        reject(
          new McpClientError(
            "write_failed",
            this.#redact(`server ${this.#serverId} stdin is closed`),
          ),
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
          this.#redact(`server ${this.#serverId} rpc failed: ${raw}`),
        ),
      );
      return;
    }
    pending.resolve(message.result);
  }

  #redact(text: string): string {
    return redactSecrets(text, this.#redactionSecrets);
  }

  #failAll(code: string, detail = ""): void {
    if (this.#pending.size === 0) return;
    const trimmed = detail.trim();
    const suffix = trimmed.length > 0 ? `: ${trimmed}` : "";
    const message = this.#redact(
      `server ${this.#serverId} transport ${code}${suffix}`,
    );
    for (const [id, pending] of this.#pending) {
      clearTimeout(pending.timer);
      this.#pending.delete(id);
      pending.reject(new McpClientError(code, message));
    }
  }
}
