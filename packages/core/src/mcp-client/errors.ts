export class McpClientError extends Error {
  readonly code: string;
  readonly detail: string;
  readonly status: number | undefined;

  constructor(code: string, message: string, status?: number) {
    super(`McpClientError: ${code}: ${message}`);
    this.name = "McpClientError";
    this.code = code;
    this.detail = message;
    this.status = status;
  }
}

export function redactSecrets(
  text: string,
  secrets: Array<string | null | undefined>,
): string {
  let result = text;
  for (const secret of secrets) {
    if (typeof secret === "string" && secret.length >= 4) {
      result = result.split(secret).join("[redacted]");
    }
  }
  return result;
}
