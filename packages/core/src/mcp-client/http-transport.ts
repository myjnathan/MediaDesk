import { McpClientError, redactSecrets } from "./errors.ts";
import { isAbortError, isEventStream, isRecord, rpcResult, sseData } from "./transport-helpers.ts";
import type { McpTransport, McpTransportOptions, TransportSecret } from "./transport-contracts.ts";
import type { McpServerConfig } from "./types.ts";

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
