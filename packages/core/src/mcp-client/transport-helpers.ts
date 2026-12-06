import { McpClientError, redactSecrets } from "./errors.ts";

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function isAbortError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    (error as { name?: string }).name === "AbortError"
  );
}

export function rpcResult(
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

export function sseLine(block: string, prefix: string): string | undefined {
  for (const raw of block.split("\n")) {
    const line = raw.endsWith("\r") ? raw.slice(0, -1) : raw;
    if (line.startsWith(prefix)) return line.slice(prefix.length).replace(/^ /, "");
  }
  return undefined;
}

export function sseData(block: string): string {
  const lines: string[] = [];
  for (const raw of block.split("\n")) {
    const line = raw.endsWith("\r") ? raw.slice(0, -1) : raw;
    if (line.startsWith("data:")) lines.push(line.slice(5).replace(/^ /, ""));
  }
  return lines.join("\n");
}

export function isEventStream(response: Response): boolean {
  return (response.headers.get("content-type") ?? "").includes("text/event-stream");
}
