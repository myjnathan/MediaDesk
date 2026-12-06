import { McpClientError, redactSecrets } from "./errors.ts";
import { isAbortError, isRecord, sseData, sseLine } from "./transport-helpers.ts";
import type {
  McpTransport,
  McpTransportOptions,
  PendingRequest,
  TransportSecret,
} from "./transport-contracts.ts";
import type { McpServerConfig } from "./types.ts";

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
