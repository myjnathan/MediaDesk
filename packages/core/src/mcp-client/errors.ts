export class McpClientError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(`McpClientError: ${code}: ${message}`);
    this.name = "McpClientError";
    this.code = code;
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
