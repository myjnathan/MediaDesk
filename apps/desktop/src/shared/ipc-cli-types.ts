import type { CliResult } from "../../../../packages/core/src/cli/types.ts";

export interface CliExecRequest {
  command: string;
}

export type CliExecResponse = CliResult;

export function formatCliExecOutput(result: CliExecResponse): string {
  if (!result.ok) {
    return `[${result.error?.code ?? "ERROR"}] ${result.error?.message ?? "命令执行失败"}`;
  }
  if (result.command === "help" && typeof result.message === "string") {
    return result.message;
  }
  const lines: string[] = [];
  if (result.message) lines.push(result.message);
  if (result.data !== undefined) lines.push(JSON.stringify(result.data, null, 2));
  return lines.join("\n");
}
