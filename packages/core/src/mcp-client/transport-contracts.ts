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

export interface PendingRequest {
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
  timer: NodeJS.Timeout;
}
